import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { Router } from "express";
import {
  INVITABLE_ROLES,
  MEMBERSHIP_STATUSES,
  ROLES,
  type InvitableRole,
  type InvitationRecord,
  type InvitationStatus,
  type MembershipRecord,
  type MembershipStatus,
  type Role
} from "../../domain/types.js";
import { paginateItems, parsePaginationQuery } from "../../lib/pagination.js";
import {
  requireAuth,
  type AuthenticatedRequest
} from "../../middleware/auth.js";
import { AppError } from "../../middleware/errorHandler.js";
import { assertEffectiveDonorAccount } from "../../middleware/effectiveRole.js";
import {
  requireMembership,
  type RbacRequest
} from "../../middleware/rbac.js";
import type {
  CentreRepository,
  InvitationRepository,
  MembershipRepository,
  OrganisationRepository,
  ShelterRepository
} from "../../repositories/contracts.js";
import type {
  AccessTokenVerifier,
  CognitoProfileFetcher
} from "../auth/cognito.js";

const REQUIRED_COGNITO_USER_SCOPE = "aws.cognito.signin.user.admin";
const INVITATION_TTL_MS = 24 * 60 * 60 * 1000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function toMembershipSummary(record: MembershipRecord) {
  return {
    membershipId: record.membershipId,
    organisationId: record.organisationId,
    userId: record.userId,
    role: record.role,
    scopeType: record.scopeType,
    scopeId: record.scopeId,
    status: record.status,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt
  };
}

function hashInviteToken(rawToken: string, secret: string): string {
  return createHmac("sha256", secret).update(rawToken).digest("hex");
}

export function createMembershipsRouter(deps: {
  verifier: AccessTokenVerifier;
  profileFetcher: CognitoProfileFetcher;
  membershipRepo: MembershipRepository;
  organisationRepo: OrganisationRepository;
  invitationRepo: InvitationRepository;
  centreRepo: CentreRepository;
  shelterRepo: ShelterRepository;
  inviteHmacSecret?: string;
}): Router {
  const router = Router();

  function requireInviteSecret(): string {
    const secret = deps.inviteHmacSecret?.trim();
    if (!secret || secret.length < 16 || secret.startsWith("replace-with-")) {
      throw new AppError(
        500,
        "INTERNAL_ERROR",
        "Invitation HMAC configuration is missing."
      );
    }
    return secret;
  }

  // Own memberships across organisations
  router.get(
    "/me/memberships",
    requireAuth(deps.verifier),
    async (req, res, next) => {
      try {
        const auth = (req as AuthenticatedRequest).auth;
        if (!auth) {
          throw new AppError(
            401,
            "UNAUTHORIZED",
            "Authentication is required."
          );
        }

        const records = await deps.membershipRepo.listByUserId(auth.userId);
        const items = records
          .filter(
            (record) =>
              record.userId === auth.userId && record.status === "ACTIVE"
          )
          .sort((a, b) =>
            `${a.organisationId}#${a.role}#${a.scopeId}`.localeCompare(
              `${b.organisationId}#${b.role}#${b.scopeId}`
            )
          )
          .map(toMembershipSummary);
        const orgs=new Set(items.filter(m=>m.scopeType!=="PLATFORM").map(m=>m.organisationId));
        const suspended=new Set<string>();
        await Promise.all([...orgs].map(async id=>{
          if((await deps.organisationRepo.getById(id))?.status==="SUSPENDED")suspended.add(id);
        }));

        res.status(200).json({
          data: {
            items:items.map(m=>suspended.has(m.organisationId)?{...m,organisationSuspended:true}:m)
          }
        });
      } catch (error) {
        next(error);
      }
    }
  );

  // Scoped 24h invitation issuance (NGO_ADMIN only)
  router.post(
    "/memberships/invitations",
    requireAuth(deps.verifier),
    requireMembership({
      membershipRepo: deps.membershipRepo,
      organisationRepo: deps.organisationRepo,
      allowedRoles: ["NGO_ADMIN"]
    }),
    async (req, res, next) => {
      try {
        const rbacReq = req as RbacRequest;
        const auth = rbacReq.auth!;
        const orgId = rbacReq.orgContext!.organisation.organisationId;
        const secret = requireInviteSecret();

        const body = req.body as Record<string, unknown> | undefined;
        if (!body || typeof body !== "object" || Array.isArray(body)) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Request body must be a JSON object."
          );
        }

        if (body.role === "SUPER_ADMIN" || body.organisationId !== undefined) {
          throw new AppError(
            403,
            "FORBIDDEN",
            "Invitation cannot assign SUPER_ADMIN or cross-organisation scope."
          );
        }

        const emailRaw =
          typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
        if (!emailRaw || !EMAIL_PATTERN.test(emailRaw)) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "A valid target email address is required."
          );
        }

        if (
          typeof body.role !== "string" ||
          !(INVITABLE_ROLES as readonly string[]).includes(body.role)
        ) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "role must be NGO_ADMIN, CENTRE_MANAGER, SHELTER_MANAGER, or VOLUNTEER."
          );
        }
        const role = body.role as InvitableRole;

        const rawScopeId =
          typeof body.scopeId === "string" ? body.scopeId.trim() : "";
        let scopeType: "ORGANISATION" | "CENTRE" | "SHELTER";
        let scopeId: string;

        if (role === "NGO_ADMIN" || role === "VOLUNTEER") {
          if (rawScopeId && rawScopeId !== "ORGANISATION") {
            throw new AppError(
              400,
              "VALIDATION_ERROR",
              `${role} invitations require scopeId to be ORGANISATION.`
            );
          }
          scopeType = "ORGANISATION";
          scopeId = "ORGANISATION";
        } else if (role === "CENTRE_MANAGER") {
          if (!rawScopeId) {
            throw new AppError(
              400,
              "VALIDATION_ERROR",
              "scopeId (centreId) is required for CENTRE_MANAGER invitations."
            );
          }
          const centre = await deps.centreRepo.getById(orgId, rawScopeId);
          if (!centre || centre.organisationId !== orgId) {
            throw new AppError(
              400,
              "VALIDATION_ERROR",
              "Target collection centre does not belong to this organisation."
            );
          }
          scopeType = "CENTRE";
          scopeId = centre.centreId;
        } else {
          if (!rawScopeId) {
            throw new AppError(
              400,
              "VALIDATION_ERROR",
              "scopeId (shelterId) is required for SHELTER_MANAGER invitations."
            );
          }
          const shelter = await deps.shelterRepo.getById(orgId, rawScopeId);
          if (!shelter || shelter.organisationId !== orgId) {
            throw new AppError(
              400,
              "VALIDATION_ERROR",
              "Target shelter does not belong to this organisation."
            );
          }
          scopeType = "SHELTER";
          scopeId = shelter.shelterId;
        }

        const nowMs = Date.now();
        const nowIso = new Date(nowMs).toISOString();
        const expiresAt = new Date(nowMs + INVITATION_TTL_MS).toISOString();
        const inviteId = `inv_${randomUUID()}`;
        const inviteToken = randomBytes(32).toString("base64url");
        const tokenHash = hashInviteToken(inviteToken, secret);

        const invitation: InvitationRecord = {
          inviteId,
          organisationId: orgId,
          email: emailRaw,
          role,
          scopeType,
          scopeId,
          expiresAt,
          status: "INVITED",
          deliveryStatus: "PENDING_MANUAL_HANDOFF",
          invitedBy: auth.userId,
          createdAt: nowIso,
          updatedAt: nowIso
        };

        await deps.invitationRepo.createAtomic({
          invitation,
          tokenHash,
          auditEvent: {
            eventId: randomUUID(),
            orgScope: orgId,
            actorId: auth.userId,
            action: "INVITATION_CREATED",
            entityType: "INVITATION",
            entityId: inviteId,
            metadata: {
              role,
              scopeType,
              scopeId
            },
            requestId: rbacReq.requestId ?? "unknown",
            createdAt: nowIso
          }
        });

        // Token returned exclusively to issuing NGO Admin on creation; never persisted in plaintext or logged.
        res.status(201).json({
          data: {
            invitation,
            inviteToken
          }
        });
      } catch (error) {
        next(error);
      }
    }
  );

  // List organisation invitations (NGO_ADMIN only)
  router.get(
    "/memberships/invitations",
    requireAuth(deps.verifier),
    requireMembership({
      membershipRepo: deps.membershipRepo,
      organisationRepo: deps.organisationRepo,
      allowedRoles: ["NGO_ADMIN"]
    }),
    async (req, res, next) => {
      try {
        const rbacReq = req as RbacRequest;
        const orgId = rbacReq.orgContext!.organisation.organisationId;
        const pagination = parsePaginationQuery(req.query);
        const rawStatus =
          typeof req.query.status === "string"
            ? req.query.status.trim()
            : undefined;
        let statusFilter: InvitationStatus | undefined;
        if (rawStatus) {
          if (
            rawStatus !== "INVITED" &&
            rawStatus !== "ACCEPTED" &&
            rawStatus !== "REVOKED"
          ) {
            throw new AppError(
              400,
              "VALIDATION_ERROR",
              "Invalid invitation status filter."
            );
          }
          statusFilter = rawStatus;
        }

        const items = await deps.invitationRepo.listByOrganisation(
          orgId,
          statusFilter
        );
        res.status(200).json({ data: paginateItems(items, pagination) });
      } catch (error) {
        next(error);
      }
    }
  );

  // Accept invitation (Authenticated + Cognito GetUser verified email match)
  router.post(
    "/memberships/invitations/accept",
    requireAuth(deps.verifier),
    async (req, res, next) => {
      try {
        const auth = (req as AuthenticatedRequest).auth;
        if (!auth) {
          throw new AppError(401, "UNAUTHORIZED", "Authentication required.");
        }

        const secret = requireInviteSecret();

        if (!auth.scopes.includes(REQUIRED_COGNITO_USER_SCOPE)) {
          throw new AppError(
            403,
            "FORBIDDEN",
            "Access token is missing the required aws.cognito.signin.user.admin scope."
          );
        }

        const body = req.body as Record<string, unknown> | undefined;
        if (!body || typeof body !== "object" || Array.isArray(body)) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Request body must be a JSON object."
          );
        }

        if (
          body.role !== undefined ||
          body.organisationId !== undefined ||
          body.scopeId !== undefined ||
          body.userId !== undefined
        ) {
          throw new AppError(
            403,
            "FORBIDDEN",
            "Client cannot override invitation role, user, or organisation scope."
          );
        }

        const rawToken =
          typeof body.token === "string" ? body.token.trim() : "";
        if (rawToken.length < 16 || rawToken.length > 256) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Valid invitation token is required."
          );
        }

        const cognitoUser = await deps.profileFetcher.getUserByAccessToken(
          auth.accessToken
        );
        if (cognitoUser.sub !== auth.userId) {
          throw new AppError(
            401,
            "UNAUTHORIZED",
            "Verified Cognito profile does not match access token subject."
          );
        }
        if (!cognitoUser.emailVerified || !cognitoUser.email) {
          throw new AppError(
            403,
            "FORBIDDEN",
            "A verified Cognito email address is required to accept an invitation."
          );
        }

        const tokenHash = hashInviteToken(rawToken, secret);
        const invitation = await deps.invitationRepo.getByTokenHash(tokenHash);
        if (!invitation) {
          throw new AppError(404, "NOT_FOUND", "Invitation token is invalid.");
        }
        if (invitation.status !== "INVITED") {
          throw new AppError(
            409,
            "CONFLICT",
            "Invitation has already been accepted or revoked."
          );
        }
        if (Date.parse(invitation.expiresAt) <= Date.now()) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Invitation has expired."
          );
        }
        if (
          invitation.email.trim().toLowerCase() !==
          cognitoUser.email.trim().toLowerCase()
        ) {
          throw new AppError(
            403,
            "FORBIDDEN",
            "Verified account email does not match this invitation."
          );
        }

        await assertEffectiveDonorAccount(
          deps.membershipRepo,
          auth.userId,
          "accept a new role onboarding invitation"
        );

        const org = await deps.organisationRepo.getById(
          invitation.organisationId
        );
        if (!org || org.status !== "APPROVED") {
          throw new AppError(
            409,
            "CONFLICT",
            "Target organisation is not active."
          );
        }

        const nowIso = new Date().toISOString();
        const membership: MembershipRecord = {
          membershipId: `mem_${randomUUID()}`,
          organisationId: invitation.organisationId,
          userId: auth.userId,
          role: invitation.role,
          scopeType: invitation.scopeType,
          scopeId: invitation.scopeId,
          status: "ACTIVE",
          invitedBy: invitation.invitedBy,
          createdAt: nowIso,
          updatedAt: nowIso
        };

        const activated = await deps.invitationRepo.acceptAtomic({
          tokenHash,
          acceptorUserId: auth.userId,
          acceptorEmail: cognitoUser.email.trim().toLowerCase(),
          membership,
          auditEvent: {
            eventId: randomUUID(),
            orgScope: invitation.organisationId,
            actorId: auth.userId,
            action: "INVITATION_ACCEPTED",
            entityType: "MEMBERSHIP",
            entityId: membership.membershipId,
            metadata: {
              inviteId: invitation.inviteId,
              role: invitation.role,
              scopeId: invitation.scopeId
            },
            requestId: (req as AuthenticatedRequest).requestId ?? "unknown",
            createdAt: nowIso
          },
          nowIso
        });

        res.status(200).json({
          data: {
            membership: toMembershipSummary(activated)
          }
        });
      } catch (error) {
        next(error);
      }
    }
  );

  // List organisation memberships (NGO_ADMIN only)
  router.get(
    "/memberships",
    requireAuth(deps.verifier),
    requireMembership({
      membershipRepo: deps.membershipRepo,
      organisationRepo: deps.organisationRepo,
      allowedRoles: ["NGO_ADMIN"]
    }),
    async (req, res, next) => {
      try {
        const rbacReq = req as RbacRequest;
        const orgId = rbacReq.orgContext!.organisation.organisationId;
        const pagination = parsePaginationQuery(req.query);

        const rawRole =
          typeof req.query.role === "string"
            ? req.query.role.trim()
            : undefined;
        let roleFilter: Role | undefined;
        if (rawRole) {
          if (!(ROLES as readonly string[]).includes(rawRole)) {
            throw new AppError(400, "VALIDATION_ERROR", "Invalid role filter.");
          }
          roleFilter = rawRole as Role;
        }

        const rawStatus =
          typeof req.query.status === "string"
            ? req.query.status.trim()
            : undefined;
        let statusFilter: MembershipStatus | undefined;
        if (rawStatus) {
          if (!(MEMBERSHIP_STATUSES as readonly string[]).includes(rawStatus)) {
            throw new AppError(
              400,
              "VALIDATION_ERROR",
              "Invalid membership status filter."
            );
          }
          statusFilter = rawStatus as MembershipStatus;
        }

        const items = await deps.membershipRepo.listByOrganisation(orgId, {
          role: roleFilter,
          status: statusFilter
        });

        res.status(200).json({
          data: paginateItems(items.map(toMembershipSummary), pagination)
        });
      } catch (error) {
        next(error);
      }
    }
  );

  // Update membership status (NGO_ADMIN only)
  router.post(
    "/memberships/:membershipId/status",
    requireAuth(deps.verifier),
    requireMembership({
      membershipRepo: deps.membershipRepo,
      organisationRepo: deps.organisationRepo,
      allowedRoles: ["NGO_ADMIN"]
    }),
    async (req, res, next) => {
      try {
        const rbacReq = req as RbacRequest;
        const auth = rbacReq.auth!;
        const orgId = rbacReq.orgContext!.organisation.organisationId;
        const membershipId = String(req.params.membershipId ?? "").trim();

        const body = req.body as Record<string, unknown> | undefined;
        if (!body || typeof body !== "object" || Array.isArray(body)) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Request body must be a JSON object."
          );
        }

        const nextStatus = body.status;
        if (
          nextStatus !== "ACTIVE" &&
          nextStatus !== "SUSPENDED" &&
          nextStatus !== "REVOKED"
        ) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "status must be ACTIVE, SUSPENDED, or REVOKED."
          );
        }

        const reason =
          typeof body.reason === "string" && body.reason.trim().length > 0
            ? body.reason.trim().slice(0, 300)
            : undefined;

        const nowIso = new Date().toISOString();
        const updated = await deps.membershipRepo.updateStatusAtomic({
          organisationId: orgId,
          membershipId,
          nextStatus,
          actorId: auth.userId,
          reason,
          auditEvent: {
            eventId: randomUUID(),
            orgScope: orgId,
            actorId: auth.userId,
            action: `MEMBERSHIP_STATUS_${nextStatus}`,
            entityType: "MEMBERSHIP",
            entityId: membershipId,
            metadata: { nextStatus, reason: reason ?? null },
            requestId: rbacReq.requestId ?? "unknown",
            createdAt: nowIso
          },
          nowIso
        });

        res.status(200).json({
          data: {
            membership: toMembershipSummary(updated)
          }
        });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}
