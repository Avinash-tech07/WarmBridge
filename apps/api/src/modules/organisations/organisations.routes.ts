import {facility} from "../realtime/geo.js";
import { randomUUID } from "node:crypto";
import { Router } from "express";
import {
  ORGANISATION_STATUSES,
  REVIEW_DECISIONS,
  type AuditEventRecord,
  type CentreRecord,
  type MembershipRecord,
  type OrganisationContact,
  type OrganisationRecord,
  type OrganisationReviewDecision,
  type OrganisationStatus,
  type ShelterRecord
} from "../../domain/types.js";
import { PLATFORM_ORGANISATION_ID, PLATFORM_SCOPE_ID } from "../../lib/dynamodbKeys.js";
import {
  computeRequestHash,
  parseIdempotencyKeyHeader
} from "../../lib/idempotency.js";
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
import { requireMembership, requirePlatformRole } from "../../middleware/rbac.js";
import type {
  CentreRepository,
  IdempotencyRepository,
  MembershipRepository,
  OrganisationRepository,
  ShelterRepository,
  UploadRepository
} from "../../repositories/contracts.js";
import type { AccessTokenVerifier } from "../auth/cognito.js";
import {
  matchesMagicBytes,
  MAX_UPLOAD_SIZE_BYTES,
  type ObjectStorageAdapter
} from "../uploads/s3Storage.js";

const FORBIDDEN_ORG_OVERRIDE_FIELDS = new Set([
  "status",
  "approvedBy",
  "createdBy",
  "reviewReason",
  "organisationId",
  "role",
  "roles"
]);

function requireNonEmptyString(
  value: unknown,
  fieldName: string,
  maxLen = 200
): string {
  if (typeof value !== "string") {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `${fieldName} must be a string.`
    );
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > maxLen) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `${fieldName} must be between 1 and ${maxLen} characters.`
    );
  }
  return trimmed;
}

function optionalString(
  value: unknown,
  fieldName: string,
  maxLen = 500
): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `${fieldName} must be a string.`
    );
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) return undefined;
  if (trimmed.length > maxLen) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `${fieldName} must be at most ${maxLen} characters.`
    );
  }
  return trimmed;
}

async function verifyUploadedEvidence(params: {
  callerId: string;
  evidenceKeys: unknown;
  uploadsRepo: UploadRepository;
  storage: ObjectStorageAdapter;
}): Promise<{ keys: string[]; uploadIds: string[] }> {
  if (!params.storage.isConfigured()) {
    throw new AppError(
      500,
      "INTERNAL_ERROR",
      "Private upload storage is not configured."
    );
  }

  if (
    !Array.isArray(params.evidenceKeys) ||
    params.evidenceKeys.length === 0 ||
    params.evidenceKeys.length > 5
  ) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "evidenceKeys must contain between 1 and 5 uploaded object keys."
    );
  }

  const keys: string[] = [];
  const uploadIds: string[] = [];

  for (const rawKey of params.evidenceKeys) {
    if (typeof rawKey !== "string" || !rawKey.trim()) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "Each evidence key must be a non-empty string."
      );
    }
    const s3Key = rawKey.trim();
    if (!s3Key.startsWith(`evidence/${params.callerId}/`)) {
      throw new AppError(
        403,
        "FORBIDDEN",
        "Evidence key does not belong to the authenticated applicant."
      );
    }

    const uploadRecord = await params.uploadsRepo.findByS3Key(s3Key);
    if (!uploadRecord || uploadRecord.userId !== params.callerId) {
      throw new AppError(
        403,
        "FORBIDDEN",
        "Referenced evidence upload is missing or unauthorized."
      );
    }

    const inspected = await params.storage.inspectUploadedObject(s3Key);
    if (
      inspected.contentLength < 1 ||
      inspected.contentLength > MAX_UPLOAD_SIZE_BYTES
    ) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "Uploaded evidence file exceeds the 5 MB limit or is empty."
      );
    }

    const normalizedContentType = inspected.contentType
      .split(";")[0]
      ?.trim()
      .toLowerCase();
    if (
      normalizedContentType &&
      normalizedContentType !== uploadRecord.contentType
    ) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "Uploaded file content-type does not match presigned record."
      );
    }

    if (!matchesMagicBytes(uploadRecord.contentType, inspected.magicBytes)) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "Uploaded file content failed server magic-byte verification."
      );
    }

    keys.push(s3Key);
    uploadIds.push(uploadRecord.uploadId);
  }

  return { keys, uploadIds };
}

function buildAuditEvent(params: {
  orgScope: string;
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  metadata?: Record<string, string | number | boolean | null>;
  requestId: string;
  createdAt: string;
}): AuditEventRecord {
  return {
    eventId: randomUUID(),
    orgScope: params.orgScope,
    actorId: params.actorId,
    action: params.action,
    entityType: params.entityType,
    entityId: params.entityId,
    metadata: params.metadata ?? {},
    requestId: params.requestId,
    createdAt: params.createdAt
  };
}

export function createOrganisationsRouter(deps: {
  placeProofSecret?:string;
  verifier: AccessTokenVerifier;
  organisationsRepo: OrganisationRepository;
  membershipRepo: MembershipRepository;
  uploadsRepo: UploadRepository;
  centresRepo: CentreRepository;
  sheltersRepo: ShelterRepository;
  idempotencyRepo: IdempotencyRepository;
  storage: ObjectStorageAdapter;
}): Router {
  const router = Router();

  // Public discovery of APPROVED organisations + ACTIVE centres (zero PII/shelters).
  router.get("/public/centres", async (req, res, next) => {
    try {
      const pagination = parsePaginationQuery(req.query);
      const cityFilter = optionalString(req.query.city, "city", 100);
      const orgFilter = optionalString(
        req.query.organisationId,
        "organisationId",
        100
      );
      const searchFilter = optionalString(req.query.q, "q", 100);

      const centres = await deps.centresRepo.listPublicActive();
      const sanitized = centres
        .map((c) => ({
          centreId: c.centreId,
          organisationId: c.organisationId,
          organisationName: c.organisationName ?? "",
          name: c.name,
          address: c.address,
          city: c.city,
          status: c.status
        }))
        .filter((c) =>
          cityFilter
            ? c.city.toLowerCase().includes(cityFilter.toLowerCase())
            : true
        )
        .filter((c) =>
          orgFilter ? c.organisationId === orgFilter : true
        )
        .filter((c) => {
          if (!searchFilter) return true;
          const q = searchFilter.toLowerCase();
          return (
            c.name.toLowerCase().includes(q) ||
            c.city.toLowerCase().includes(q) ||
            c.organisationName.toLowerCase().includes(q) ||
            c.organisationId.toLowerCase().includes(q)
          );
        })
        .sort((a, b) => {
          const byOrg = a.organisationName.localeCompare(b.organisationName);
          if (byOrg !== 0) return byOrg;
          const byName = a.name.localeCompare(b.name);
          if (byName !== 0) return byName;
          return a.centreId.localeCompare(b.centreId);
        });
      const page = paginateItems(sanitized, pagination);
      res.status(200).json({ data: page });
    } catch (error) {
      next(error);
    }
  });

  // 1. Submit NGO application (POST /organisations/applications)
  router.post(
    "/organisations/applications",
    requireAuth(deps.verifier),
    requireEffectiveDonorAccount(
      deps.membershipRepo,
      "submit a personal NGO registration application"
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

        for (const key of Object.keys(body)) {
          if (FORBIDDEN_ORG_OVERRIDE_FIELDS.has(key)) {
            throw new AppError(
              403,
              "FORBIDDEN",
              `Client cannot assign protected field: ${key}.`
            );
          }
        }

        const idempotencyKey = parseIdempotencyKeyHeader(req);
        const requestHash = computeRequestHash({
          op: "create-org-app",
          body
        });
        if (idempotencyKey) {
          const existingIdemp = await deps.idempotencyRepo.get({
            actorId: auth.userId,
            orgScope: "PLATFORM",
            operation: "POST:/organisations/applications",
            idempotencyKey
          });
          if (existingIdemp) {
            if (existingIdemp.requestHash !== requestHash) {
              throw new AppError(
                409,
                "IDEMPOTENCY_CONFLICT",
                "Idempotency-Key already used with a different payload."
              );
            }
            res
              .status(existingIdemp.statusCode)
              .json(existingIdemp.responseBody);
            return;
          }
        }

        const name = requireNonEmptyString(body.name, "name", 160);
        const registrationType = optionalString(
          body.registrationType,
          "registrationType",
          100
        );
        const registrationNumber = optionalString(
          body.registrationNumber,
          "registrationNumber",
          100
        );
        const representative = requireNonEmptyString(
          body.representative,
          "representative",
          120
        );
        const address = requireNonEmptyString(body.address, "address", 300);

        const rawContact = body.contact as Record<string, unknown> | undefined;
        if (
          !rawContact ||
          typeof rawContact !== "object" ||
          Array.isArray(rawContact)
        ) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "contact object is required."
          );
        }

        const contact: OrganisationContact = {
          email: requireNonEmptyString(
            rawContact.email,
            "contact.email",
            160
          ).toLowerCase(),
          phone: requireNonEmptyString(rawContact.phone, "contact.phone", 40),
          ...(optionalString(rawContact.city, "contact.city", 100)
            ? { city: optionalString(rawContact.city, "contact.city", 100) }
            : {}),
          ...(optionalString(rawContact.state, "contact.state", 100)
            ? { state: optionalString(rawContact.state, "contact.state", 100) }
            : {}),
          ...(optionalString(rawContact.description, "contact.description", 800)
            ? {
                description: optionalString(
                  rawContact.description,
                  "contact.description",
                  800
                )
              }
            : {})
        };

        const verifiedEvidence = await verifyUploadedEvidence({
          callerId: auth.userId,
          evidenceKeys: body.evidenceKeys,
          uploadsRepo: deps.uploadsRepo,
          storage: deps.storage
        });

        const nowIso = new Date().toISOString();
        const organisationId = `org_${randomUUID()}`;
        const organisation: OrganisationRecord = {
          organisationId,
          name,
          ...(registrationType ? { registrationType } : {}),
          ...(registrationNumber ? { registrationNumber } : {}),
          representative,
          contact,
          address,
          evidenceKeys: verifiedEvidence.keys,
          status: "PENDING_REVIEW",
          createdBy: auth.userId,
          createdAt: nowIso,
          updatedAt: nowIso
        };

        const auditEvent = buildAuditEvent({
          orgScope: organisationId,
          actorId: auth.userId,
          action: "ORGANISATION_APPLICATION_SUBMITTED",
          entityType: "ORGANISATION",
          entityId: organisationId,
          metadata: { status: "PENDING_REVIEW" },
          requestId: (req as AuthenticatedRequest).requestId ?? "unknown",
          createdAt: nowIso
        });

        const created = await deps.organisationsRepo.createApplicationAtomic({
          organisation,
          uploadIdsToAttach: verifiedEvidence.uploadIds,
          auditEvent
        });

        const responseBody = { data: { organisation: created } };
        if (idempotencyKey) {
          await deps.idempotencyRepo.put({
            actorId: auth.userId,
            orgScope: "PLATFORM",
            operation: "POST:/organisations/applications",
            idempotencyKey,
            requestHash,
            statusCode: 201,
            responseBody,
            expiresAtEpochSec: Math.floor(Date.now() / 1000) + 86400
          });
        }

        res.status(201).json(responseBody);
      } catch (error) {
        next(error);
      }
    }
  );

  // 2. View own NGO applications (GET /organisations/applications/me)
  router.get(
    "/organisations/applications/me",
    requireAuth(deps.verifier),
    async (req, res, next) => {
      try {
        const auth = (req as AuthenticatedRequest).auth;
        if (!auth) {
          throw new AppError(401, "UNAUTHORIZED", "Authentication required.");
        }

        const pagination = parsePaginationQuery(req.query);
        const items = await deps.organisationsRepo.listByCreator(auth.userId);
        res.status(200).json({ data: paginateItems(items, pagination) });
      } catch (error) {
        next(error);
      }
    }
  );

  // 3. Resubmit NGO application in NEEDS_INFO state
  router.post(
    "/organisations/:orgId/resubmit",
    requireAuth(deps.verifier),
    requireEffectiveDonorAccount(
      deps.membershipRepo,
      "resubmit a personal NGO registration application"
    ),
    async (req, res, next) => {
      try {
        const auth = (req as AuthenticatedRequest).auth;
        if (!auth) {
          throw new AppError(401, "UNAUTHORIZED", "Authentication required.");
        }

        const orgId = String(req.params.orgId ?? "").trim();
        if (!orgId) {
          throw new AppError(400, "VALIDATION_ERROR", "orgId is required.");
        }

        const body = req.body as Record<string, unknown> | undefined;
        if (!body || typeof body !== "object" || Array.isArray(body)) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Request body must be a JSON object."
          );
        }

        for (const key of Object.keys(body)) {
          if (FORBIDDEN_ORG_OVERRIDE_FIELDS.has(key)) {
            throw new AppError(
              403,
              "FORBIDDEN",
              `Client cannot assign protected field: ${key}.`
            );
          }
        }

        let evidenceKeys: string[] | undefined;
        let uploadIdsToAttach: string[] = [];
        if (body.evidenceKeys !== undefined) {
          const verified = await verifyUploadedEvidence({
            callerId: auth.userId,
            evidenceKeys: body.evidenceKeys,
            uploadsRepo: deps.uploadsRepo,
            storage: deps.storage
          });
          evidenceKeys = verified.keys;
          uploadIdsToAttach = verified.uploadIds;
        }

        let contactPatch: Partial<OrganisationContact> | undefined;
        if (body.contact !== undefined) {
          const rawContact = body.contact as Record<string, unknown>;
          if (
            !rawContact ||
            typeof rawContact !== "object" ||
            Array.isArray(rawContact)
          ) {
            throw new AppError(
              400,
              "VALIDATION_ERROR",
              "contact must be a JSON object."
            );
          }
          contactPatch = {
            ...(optionalString(rawContact.email, "contact.email", 160)
              ? {
                  email: optionalString(
                    rawContact.email,
                    "contact.email",
                    160
                  )!.toLowerCase()
                }
              : {}),
            ...(optionalString(rawContact.phone, "contact.phone", 40)
              ? {
                  phone: optionalString(rawContact.phone, "contact.phone", 40)
                }
              : {}),
            ...(optionalString(rawContact.city, "contact.city", 100)
              ? { city: optionalString(rawContact.city, "contact.city", 100) }
              : {}),
            ...(optionalString(rawContact.state, "contact.state", 100)
              ? {
                  state: optionalString(rawContact.state, "contact.state", 100)
                }
              : {}),
            ...(optionalString(
              rawContact.description,
              "contact.description",
              800
            )
              ? {
                  description: optionalString(
                    rawContact.description,
                    "contact.description",
                    800
                  )
                }
              : {})
          };
        }

        const nowIso = new Date().toISOString();
        const auditEvent = buildAuditEvent({
          orgScope: orgId,
          actorId: auth.userId,
          action: "ORGANISATION_APPLICATION_RESUBMITTED",
          entityType: "ORGANISATION",
          entityId: orgId,
          metadata: { status: "PENDING_REVIEW" },
          requestId: (req as AuthenticatedRequest).requestId ?? "unknown",
          createdAt: nowIso
        });

        const updated = await deps.organisationsRepo.resubmitApplicationAtomic({
          organisationId: orgId,
          applicantId: auth.userId,
          patch: {
            name: optionalString(body.name, "name", 160),
            registrationType: optionalString(
              body.registrationType,
              "registrationType",
              100
            ),
            registrationNumber: optionalString(
              body.registrationNumber,
              "registrationNumber",
              100
            ),
            representative: optionalString(
              body.representative,
              "representative",
              120
            ),
            contact: contactPatch,
            address: optionalString(body.address, "address", 300),
            evidenceKeys
          },
          uploadIdsToAttach,
          auditEvent,
          nowIso
        });

        res.status(200).json({ data: { organisation: updated } });
      } catch (error) {
        next(error);
      }
    }
  );

  // 4. Super Admin Queue (GET /admin/organisations)
  router.get(
    "/admin/organisations",
    requireAuth(deps.verifier),
    requirePlatformRole(deps.membershipRepo, ["SUPER_ADMIN"]),
    async (req, res, next) => {
      try {
        const pagination = parsePaginationQuery(req.query);
        const rawStatus =
          typeof req.query.status === "string"
            ? req.query.status.trim()
            : undefined;
        let status: OrganisationStatus | undefined;
        if (rawStatus) {
          if (!(ORGANISATION_STATUSES as readonly string[]).includes(rawStatus)) {
            throw new AppError(
              400,
              "VALIDATION_ERROR",
              "Invalid organisation status filter."
            );
          }
          status = rawStatus as OrganisationStatus;
        }

        const items = await deps.organisationsRepo.listForAdminQueue(status);
        res.status(200).json({ data: paginateItems(items, pagination) });
      } catch (error) {
        next(error);
      }
    }
  );

  // 5. Super Admin Review (POST /admin/organisations/:orgId/review)
  router.post(
    "/admin/organisations/:orgId/review",
    requireAuth(deps.verifier),
    requirePlatformRole(deps.membershipRepo, ["SUPER_ADMIN"]),
    async (req, res, next) => {
      try {
        const auth = (req as AuthenticatedRequest).auth;
        if (!auth) {
          throw new AppError(401, "UNAUTHORIZED", "Authentication required.");
        }

        const orgId = String(req.params.orgId ?? "").trim();
        const body = req.body as Record<string, unknown> | undefined;
        if (!body || typeof body !== "object" || Array.isArray(body)) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Request body must be a JSON object."
          );
        }

        if (
          typeof body.decision !== "string" ||
          !(REVIEW_DECISIONS as readonly string[]).includes(body.decision)
        ) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "decision must be APPROVE, REJECT, NEEDS_INFO, or SUSPEND."
          );
        }
        const decision = body.decision as OrganisationReviewDecision;
        const reason = optionalString(body.reason, "reason", 500);

        if (
          (decision === "REJECT" ||
            decision === "NEEDS_INFO" ||
            decision === "SUSPEND") &&
          !reason
        ) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            `reason is required for ${decision} decisions.`
          );
        }

        const existing = await deps.organisationsRepo.getById(orgId);
        if (!existing) {
          throw new AppError(404, "NOT_FOUND", "Organisation was not found.");
        }
        if (existing.createdBy === auth.userId) {
          throw new AppError(
            403,
            "FORBIDDEN",
            "Applicants cannot review or approve their own organisation."
          );
        }

        if (decision === "APPROVE") {
          const applicantCaps = await loadEffectiveAccountCapabilities(
            deps.membershipRepo,
            existing.createdBy
          );
          if (applicantCaps.hasSpecializedRole) {
            throw new AppError(
              409,
              "CONFLICT",
              `Applicant already holds an active specialized role (${applicantCaps.activeSpecializedRoles.join(", ")}) and cannot be granted a second operational role.`
            );
          }
        }

        const nowIso = new Date().toISOString();
        const firstAdminMembership: MembershipRecord | undefined =
          decision === "APPROVE"
            ? {
                membershipId: `mem_${randomUUID()}`,
                organisationId: existing.organisationId,
                userId: existing.createdBy,
                role: "NGO_ADMIN",
                scopeType: "ORGANISATION",
                scopeId: "ORGANISATION",
                status: "ACTIVE",
                approvedBy: auth.userId,
                createdAt: nowIso,
                updatedAt: nowIso
              }
            : undefined;

        const auditEvent = buildAuditEvent({
          orgScope: PLATFORM_ORGANISATION_ID,
          actorId: auth.userId,
          action: `ORGANISATION_REVIEW_${decision}`,
          entityType: "ORGANISATION",
          entityId: orgId,
          metadata: {
            decision,
            applicantId: existing.createdBy,
            reason: reason ?? null
          },
          requestId: (req as AuthenticatedRequest).requestId ?? "unknown",
          createdAt: nowIso
        });

        const result = await deps.organisationsRepo.reviewApplicationAtomic({
          organisationId: orgId,
          decision,
          reviewerId: auth.userId,
          reason,
          firstAdminMembership,
          auditEvent,
          nowIso
        });

        res.status(200).json({ data: result });
      } catch (error) {
        next(error);
      }
    }
  );

  // 6. Authorised Organisation Details (GET /organisations/:orgId)
  router.get(
    "/organisations/:orgId",
    requireAuth(deps.verifier),
    async (req, res, next) => {
      try {
        const auth = (req as AuthenticatedRequest).auth;
        if (!auth) {
          throw new AppError(401, "UNAUTHORIZED", "Authentication required.");
        }

        const orgId = String(req.params.orgId ?? "").trim();
        const org = await deps.organisationsRepo.getById(orgId);
        if (!org) {
          // Do not leak existence to unauthorized callers; check Super Admin first.
          const superAdmin =
            await deps.membershipRepo.getAuthoritativeMembership({
              organisationId: PLATFORM_ORGANISATION_ID,
              userId: auth.userId,
              role: "SUPER_ADMIN",
              scopeId: PLATFORM_SCOPE_ID
            });
          if (superAdmin && superAdmin.status === "ACTIVE") {
            throw new AppError(404, "NOT_FOUND", "Organisation not found.");
          }
          throw new AppError(
            403,
            "FORBIDDEN",
            "Access to this organisation is denied."
          );
        }

        const isApplicant = org.createdBy === auth.userId;
        const superAdmin =
          await deps.membershipRepo.getAuthoritativeMembership({
            organisationId: PLATFORM_ORGANISATION_ID,
            userId: auth.userId,
            role: "SUPER_ADMIN",
            scopeId: PLATFORM_SCOPE_ID
          });
        const isSuperAdmin =
          superAdmin !== null && superAdmin.status === "ACTIVE";
        const callerMemberships = await deps.membershipRepo.listByUserId(
          auth.userId
        );
        const isActiveMember = callerMemberships.some(
          (m) => m.organisationId === orgId && m.status === "ACTIVE"
        );

        if (!isApplicant && !isSuperAdmin && !isActiveMember) {
          throw new AppError(
            403,
            "FORBIDDEN",
            "Access to this organisation is denied."
          );
        }

        const evidenceUploads = await Promise.all(
          org.evidenceKeys.map((key) => deps.uploadsRepo.findByS3Key(key))
        );

        res.status(200).json({
          data: {
            organisation: org,
            evidenceFiles: evidenceUploads
              .filter((u): u is NonNullable<typeof u> => u !== null)
              .map((u) => ({
                uploadId: u.uploadId,
                s3Key: u.s3Key,
                contentType: u.contentType,
                sizeBytes: u.sizeBytes,
                status: u.status
              }))
          }
        });
      } catch (error) {
        next(error);
      }
    }
  );

  // 7. Create & List Centres (NGO-scoped)
  router.post(
    "/organisations/:orgId/centres",
    requireAuth(deps.verifier),
    requireMembership({
      membershipRepo: deps.membershipRepo,
      organisationRepo: deps.organisationsRepo,
      allowedRoles: ["NGO_ADMIN"]
    }),
    async (req, res, next) => {
      try {
        const auth = (req as AuthenticatedRequest).auth!;
        const orgIdParam = String(req.params.orgId ?? "").trim();
        const headerOrgId = req.header("x-organisation-id")?.trim();
        if (orgIdParam !== headerOrgId) {
          throw new AppError(
            403,
            "FORBIDDEN",
            "Organisation path parameter does not match X-Organisation-Id."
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

        const nowIso = new Date().toISOString();
        const location=body.location?facility(body,auth.userId,deps.placeProofSecret):undefined;
        const centre: CentreRecord = {
          ...(location?{location}:{}),
          centreId: `ctr_${randomUUID()}`,
          organisationId: orgIdParam,
          name: requireNonEmptyString(body.name, "name", 160),
          address: location?.formattedAddress ?? requireNonEmptyString(body.address, "address", 300),
          city: location?.city ?? requireNonEmptyString(body.city, "city", 100),
          status: "ACTIVE",
          createdAt: nowIso,
          updatedAt: nowIso
        };

        const auditEvent = buildAuditEvent({
          orgScope: orgIdParam,
          actorId: auth.userId,
          action: "CENTRE_CREATED",
          entityType: "CENTRE",
          entityId: centre.centreId,
          requestId: (req as AuthenticatedRequest).requestId ?? "unknown",
          createdAt: nowIso
        });

        const created = await deps.centresRepo.create(centre, auditEvent);
        res.status(201).json({ data: { centre: created } });
      } catch (error) {
        next(error);
      }
    }
  );

  router.get(
    "/organisations/:orgId/centres",
    requireAuth(deps.verifier),
    requireMembership({
      membershipRepo: deps.membershipRepo,
      organisationRepo: deps.organisationsRepo,
      allowedRoles: [
        "NGO_ADMIN",
        "CENTRE_MANAGER",
        "SHELTER_MANAGER",
        "VOLUNTEER"
      ]
    }),
    async (req, res, next) => {
      try {
        const orgIdParam = String(req.params.orgId ?? "").trim();
        const headerOrgId = req.header("x-organisation-id")?.trim();
        if (orgIdParam !== headerOrgId) {
          throw new AppError(
            403,
            "FORBIDDEN",
            "Organisation path parameter does not match X-Organisation-Id."
          );
        }

        const pagination = parsePaginationQuery(req.query);
        const items = await deps.centresRepo.listByOrganisation(orgIdParam);
        res.status(200).json({ data: paginateItems(items, pagination) });
      } catch (error) {
        next(error);
      }
    }
  );

  // 8. Create & List Shelters (private to active members of own APPROVED org)
  router.post(
    "/organisations/:orgId/shelters",
    requireAuth(deps.verifier),
    requireMembership({
      membershipRepo: deps.membershipRepo,
      organisationRepo: deps.organisationsRepo,
      allowedRoles: ["NGO_ADMIN"]
    }),
    async (req, res, next) => {
      try {
        const auth = (req as AuthenticatedRequest).auth!;
        const orgIdParam = String(req.params.orgId ?? "").trim();
        const headerOrgId = req.header("x-organisation-id")?.trim();
        if (orgIdParam !== headerOrgId) {
          throw new AppError(
            403,
            "FORBIDDEN",
            "Organisation path parameter does not match X-Organisation-Id."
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

        const nowIso = new Date().toISOString();
        const location=body.location?facility(body,auth.userId,deps.placeProofSecret):undefined;
        const shelter: ShelterRecord = {
          ...(location?{location}:{}),
          shelterId: `shl_${randomUUID()}`,
          organisationId: orgIdParam,
          name: requireNonEmptyString(body.name, "name", 160),
          address: location?.formattedAddress ?? requireNonEmptyString(body.address, "address", 300),
          city: location?.city ?? requireNonEmptyString(body.city, "city", 100),
          status: "ACTIVE",
          createdAt: nowIso,
          updatedAt: nowIso
        };

        const auditEvent = buildAuditEvent({
          orgScope: orgIdParam,
          actorId: auth.userId,
          action: "SHELTER_CREATED",
          entityType: "SHELTER",
          entityId: shelter.shelterId,
          requestId: (req as AuthenticatedRequest).requestId ?? "unknown",
          createdAt: nowIso
        });

        const created = await deps.sheltersRepo.create(shelter, auditEvent);
        res.status(201).json({ data: { shelter: created } });
      } catch (error) {
        next(error);
      }
    }
  );

  router.get(
    "/organisations/:orgId/shelters",
    requireAuth(deps.verifier),
    requireMembership({
      membershipRepo: deps.membershipRepo,
      organisationRepo: deps.organisationsRepo,
      allowedRoles: [
        "NGO_ADMIN",
        "CENTRE_MANAGER",
        "SHELTER_MANAGER",
        "VOLUNTEER"
      ]
    }),
    async (req, res, next) => {
      try {
        const orgIdParam = String(req.params.orgId ?? "").trim();
        const headerOrgId = req.header("x-organisation-id")?.trim();
        if (orgIdParam !== headerOrgId) {
          throw new AppError(
            403,
            "FORBIDDEN",
            "Organisation path parameter does not match X-Organisation-Id."
          );
        }

        const pagination = parsePaginationQuery(req.query);
        const items = await deps.sheltersRepo.listByOrganisation(orgIdParam);
        res.status(200).json({ data: paginateItems(items, pagination) });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}
