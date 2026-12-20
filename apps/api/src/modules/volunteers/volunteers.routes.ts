import { randomUUID } from "node:crypto";
import { Router } from "express";
import type {
  MembershipRecord,
  VolunteerApplicationRecord,
  VolunteerApplicationStatus
} from "../../domain/types.js";
import { paginateItems, parsePaginationQuery } from "../../lib/pagination.js";
import {
  requireAuth,
  type AuthenticatedRequest
} from "../../middleware/auth.js";
import { AppError } from "../../middleware/errorHandler.js";
import {
  loadEffectiveAccountCapabilities,
  requireEffectiveDonorAccount
} from "../../middleware/effectiveRole.js";
import {
  resolveAuthoritativeOrgMembership,
  requireMembership,
  type RbacRequest
} from "../../middleware/rbac.js";
import type {
  MembershipRepository,
  OrganisationRepository,
  VolunteerApplicationRepository
} from "../../repositories/contracts.js";
import type { AccessTokenVerifier } from "../auth/cognito.js";

export function createVolunteersRouter(deps: {
  verifier: AccessTokenVerifier;
  volunteerAppsRepo: VolunteerApplicationRepository;
  membershipRepo: MembershipRepository;
  organisationRepo: OrganisationRepository;
}): Router {
  const router = Router();

  // Submit volunteer application
  router.post(
    "/volunteer-applications",
    requireAuth(deps.verifier),
    requireEffectiveDonorAccount(
      deps.membershipRepo,
      "submit a volunteer application"
    ),
    async (req, res, next) => {
      try {
        const auth = (req as AuthenticatedRequest).auth;
        if (!auth) {
          throw new AppError(401, "UNAUTHORIZED", "Authentication required.");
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
          body.status !== undefined ||
          body.userId !== undefined ||
          body.reviewedBy !== undefined ||
          body.role !== undefined
        ) {
          throw new AppError(
            403,
            "FORBIDDEN",
            "Client cannot supply protected application status or role fields."
          );
        }

        const organisationId =
          typeof body.organisationId === "string"
            ? body.organisationId.trim()
            : "";
        if (!organisationId) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "organisationId is required."
          );
        }

        const availability =
          typeof body.availability === "string"
            ? body.availability.trim()
            : "";
        if (!availability || availability.length > 200) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "availability must be between 1 and 200 characters."
          );
        }

        const transport =
          typeof body.transport === "string" &&
          body.transport.trim().length > 0
            ? body.transport.trim().slice(0, 200)
            : undefined;

        const org = await deps.organisationRepo.getById(organisationId);
        if (!org || org.status !== "APPROVED") {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Target NGO is not approved for volunteer applications."
          );
        }

        const existingApps = await deps.volunteerAppsRepo.listByApplicant(
          auth.userId
        );
        if (
          existingApps.some(
            (item) => item.status === "PENDING" || item.status === "APPROVED"
          )
        ) {
          throw new AppError(
            409,
            "CONFLICT",
            "You already have a pending or approved volunteer application."
          );
        }

        const nowIso = new Date().toISOString();
        const applicationId = `volapp_${randomUUID()}`;
        const application: VolunteerApplicationRecord = {
          applicationId,
          organisationId,
          userId: auth.userId,
          availability,
          ...(transport ? { transport } : {}),
          status: "PENDING",
          createdAt: nowIso,
          updatedAt: nowIso
        };

        const created = await deps.volunteerAppsRepo.submitAtomic({
          application,
          auditEvent: {
            eventId: randomUUID(),
            orgScope: organisationId,
            actorId: auth.userId,
            action: "VOLUNTEER_APPLICATION_SUBMITTED",
            entityType: "VOLUNTEER_APPLICATION",
            entityId: applicationId,
            metadata: {},
            requestId: (req as AuthenticatedRequest).requestId ?? "unknown",
            createdAt: nowIso
          }
        });

        res.status(201).json({ data: { application: created } });
      } catch (error) {
        next(error);
      }
    }
  );

  // List volunteer applications (own via ?mine=true, or NGO_ADMIN scoped via X-Organisation-Id)
  router.get(
    "/volunteer-applications",
    requireAuth(deps.verifier),
    async (req, res, next) => {
      try {
        const auth = (req as AuthenticatedRequest).auth;
        if (!auth) {
          throw new AppError(401, "UNAUTHORIZED", "Authentication required.");
        }

        const pagination = parsePaginationQuery(req.query);
        const rawStatus =
          typeof req.query.status === "string"
            ? req.query.status.trim()
            : undefined;
        let statusFilter: VolunteerApplicationStatus | undefined;
        if (rawStatus) {
          if (
            rawStatus !== "PENDING" &&
            rawStatus !== "APPROVED" &&
            rawStatus !== "REJECTED"
          ) {
            throw new AppError(
              400,
              "VALIDATION_ERROR",
              "Invalid volunteer application status filter."
            );
          }
          statusFilter = rawStatus;
        }

        if (req.query.mine === "true") {
          const allMine = await deps.volunteerAppsRepo.listByApplicant(
            auth.userId
          );
          const filtered = statusFilter
            ? allMine.filter((item) => item.status === statusFilter)
            : allMine;
          res.status(200).json({ data: paginateItems(filtered, pagination) });
          return;
        }

        const orgCtx = await resolveAuthoritativeOrgMembership(req, {
          membershipRepo: deps.membershipRepo,
          organisationRepo: deps.organisationRepo,
          allowedRoles: ["NGO_ADMIN"]
        });

        const orgApps = await deps.volunteerAppsRepo.listByOrganisation(
          orgCtx.organisation.organisationId,
          statusFilter
        );
        res.status(200).json({ data: paginateItems(orgApps, pagination) });
      } catch (error) {
        next(error);
      }
    }
  );

  // Review volunteer application (NGO_ADMIN only; self-approval denied)
  router.post(
    "/volunteer-applications/:applicationId/review",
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
        const applicationId = String(req.params.applicationId ?? "").trim();

        const body = req.body as Record<string, unknown> | undefined;
        if (!body || typeof body !== "object" || Array.isArray(body)) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Request body must be a JSON object."
          );
        }

        const decision = body.decision;
        if (decision !== "APPROVE" && decision !== "REJECT") {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "decision must be APPROVE or REJECT."
          );
        }

        const reason =
          typeof body.reason === "string" && body.reason.trim().length > 0
            ? body.reason.trim().slice(0, 400)
            : undefined;

        const existing = await deps.volunteerAppsRepo.getById(
          orgId,
          applicationId
        );
        if (!existing) {
          throw new AppError(
            404,
            "NOT_FOUND",
            "Volunteer application was not found."
          );
        }

        if (existing.userId === auth.userId) {
          throw new AppError(
            403,
            "FORBIDDEN",
            "Users cannot approve their own volunteer application."
          );
        }

        if (decision === "APPROVE") {
          const applicantCaps = await loadEffectiveAccountCapabilities(
            deps.membershipRepo,
            existing.userId
          );
          if (applicantCaps.hasSpecializedRole) {
            throw new AppError(
              409,
              "CONFLICT",
              `Applicant already holds an active specialized role (${applicantCaps.activeSpecializedRoles.join(", ")}) and cannot activate a conflicting volunteer membership.`
            );
          }
        }

        const nowIso = new Date().toISOString();
        const volunteerMembership: MembershipRecord | undefined =
          decision === "APPROVE"
            ? {
                membershipId: `mem_${randomUUID()}`,
                organisationId: orgId,
                userId: existing.userId,
                role: "VOLUNTEER",
                scopeType: "ORGANISATION",
                scopeId: "ORGANISATION",
                status: "ACTIVE",
                approvedBy: auth.userId,
                createdAt: nowIso,
                updatedAt: nowIso
              }
            : undefined;

        const result = await deps.volunteerAppsRepo.reviewAtomic({
          organisationId: orgId,
          applicationId,
          decision,
          reviewerId: auth.userId,
          reason,
          volunteerMembership,
          auditEvent: {
            eventId: randomUUID(),
            orgScope: orgId,
            actorId: auth.userId,
            action: `VOLUNTEER_APPLICATION_${decision}`,
            entityType: "VOLUNTEER_APPLICATION",
            entityId: applicationId,
            metadata: {
              applicantId: existing.userId,
              decision,
              reason: reason ?? null
            },
            requestId: rbacReq.requestId ?? "unknown",
            createdAt: nowIso
          },
          nowIso
        });

        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}
