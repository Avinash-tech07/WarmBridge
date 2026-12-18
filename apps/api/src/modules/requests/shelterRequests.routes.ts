import { randomUUID } from "node:crypto";
import { Router } from "express";
import {
  SHELTER_REQUEST_REVIEW_DECISIONS,
  SHELTER_REQUEST_STATUSES,
  SHELTER_REQUEST_URGENCIES,
  type AuditEventRecord,
  type IdempotencyRecord,
  type ShelterRequestRecord,
  type ShelterRequestReviewDecision,
  type ShelterRequestStatus,
  type ShelterRequestUrgency
} from "../../domain/types.js";
import {
  computeRequestHash,
  parseIdempotencyKeyHeader
} from "../../lib/idempotency.js";
import { paginateItems, parsePaginationQuery } from "../../lib/pagination.js";
import { requireAuth } from "../../middleware/auth.js";
import { AppError } from "../../middleware/errorHandler.js";
import { requireMembership, type RbacRequest } from "../../middleware/rbac.js";
import type { RequestWithId } from "../../middleware/requestId.js";
import type {
  AllocationRepository,
  MembershipRepository,
  OrganisationRepository,
  ShelterRepository,
  ShelterRequestRepository
} from "../../repositories/contracts.js";
import type { AccessTokenVerifier } from "../auth/cognito.js";
import { requirePositiveQuantity } from "../donations/inventoryLedger.js";

const FORBIDDEN_REQUEST_FIELDS = new Set([
  "requestId",
  "organisationId",
  "approvedQty",
  "allocatedQty",
  "fulfilledQty",
  "status",
  "requestedBy",
  "reviewedBy",
  "reviewedAt",
  "cancelledBy",
  "cancelledAt"
]);

function requireNonEmptyString(
  value: unknown,
  fieldName: string,
  maxLen = 128
): string {
  if (typeof value !== "string") {
    throw new AppError(400, "VALIDATION_ERROR", `${fieldName} must be a string.`);
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLen) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `${fieldName} must be between 1 and ${maxLen} characters.`
    );
  }
  return trimmed;
}

function optionalText(
  value: unknown,
  fieldName: string,
  maxLen = 240
): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") {
    throw new AppError(400, "VALIDATION_ERROR", `${fieldName} must be a string.`);
  }
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > maxLen) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `${fieldName} must be at most ${maxLen} characters.`
    );
  }
  return trimmed;
}

function parseOptionalStatusFilter(
  value: unknown
): ShelterRequestStatus | undefined {
  if (value === undefined || value === "") return undefined;
  if (
    typeof value !== "string" ||
    !SHELTER_REQUEST_STATUSES.includes(value as ShelterRequestStatus)
  ) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Invalid shelter request status filter."
    );
  }
  return value as ShelterRequestStatus;
}

function parseOptionalUrgency(value: unknown): ShelterRequestUrgency | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (
    typeof value !== "string" ||
    !SHELTER_REQUEST_URGENCIES.includes(value as ShelterRequestUrgency)
  ) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "urgency must be STANDARD, HIGH, or URGENT."
    );
  }
  return value as ShelterRequestUrgency;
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

function buildIdempotencyRecord(params: {
  actorId: string;
  orgScope: string;
  operation: string;
  idempotencyKey: string;
  requestHash: string;
  statusCode: number;
  responseBody: unknown;
}): IdempotencyRecord {
  return {
    actorId: params.actorId,
    orgScope: params.orgScope,
    operation: params.operation,
    idempotencyKey: params.idempotencyKey,
    requestHash: params.requestHash,
    statusCode: params.statusCode,
    responseBody: params.responseBody,
    expiresAtEpochSec: Math.floor(Date.now() / 1000) + 86400
  };
}

export function createShelterRequestsRouter(deps: {
  verifier: AccessTokenVerifier;
  shelterRequestRepo: ShelterRequestRepository;
  allocationRepo: AllocationRepository;
  shelterRepo: ShelterRepository;
  organisationRepo: OrganisationRepository;
  membershipRepo: MembershipRepository;
}): Router {
  const router = Router();

  // 1. Create shelter blanket request (assigned SHELTER_MANAGER only).
  router.post(
    "/shelter-requests",
    requireAuth(deps.verifier),
    requireMembership({
      membershipRepo: deps.membershipRepo,
      organisationRepo: deps.organisationRepo,
      allowedRoles: ["SHELTER_MANAGER"]
    }),
    async (req, res, next) => {
      try {
        const rbac = req as RbacRequest;
        if (!rbac.auth || !rbac.orgContext) {
          throw new AppError(403, "FORBIDDEN", "Shelter access denied.");
        }

        const idempotencyKey = parseIdempotencyKeyHeader(req, {
          required: true
        }) as string;
        const orgId = rbac.orgContext.organisation.organisationId;
        const assignedShelterId = rbac.orgContext.membership.scopeId;

        const body = req.body as Record<string, unknown> | undefined;
        if (!body || typeof body !== "object" || Array.isArray(body)) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Request body must be a JSON object."
          );
        }

        for (const key of Object.keys(body)) {
          if (FORBIDDEN_REQUEST_FIELDS.has(key)) {
            throw new AppError(
              403,
              "FORBIDDEN",
              `Cannot supply restricted field '${key}' when creating a shelter request.`
            );
          }
        }

        const shelterId = requireNonEmptyString(body.shelterId, "shelterId");
        if (shelterId !== assignedShelterId) {
          throw new AppError(
            403,
            "FORBIDDEN",
            "Shelter managers may create requests only for their assigned shelter."
          );
        }
        if (body.category !== "blankets") {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Only the 'blankets' category is supported in WarmBridge MVP."
          );
        }
        const requestedQty = requirePositiveQuantity(
          body.requestedQty,
          "requestedQty"
        );
        const urgency = parseOptionalUrgency(body.urgency);
        const note = optionalText(body.note, "note", 240);

        const shelter = await deps.shelterRepo.getById(orgId, shelterId);
        if (!shelter) {
          throw new AppError(
            404,
            "NOT_FOUND",
            "Shelter not found for this organisation."
          );
        }
        if (shelter.status !== "ACTIVE") {
          throw new AppError(409, "CONFLICT", "Target shelter is not active.");
        }

        const nowIso = new Date().toISOString();
        const requestId = randomUUID();
        const record: ShelterRequestRecord = {
          requestId,
          organisationId: orgId,
          shelterId,
          shelterName: shelter.name,
          category: "blankets",
          requestedQty,
          approvedQty: 0,
          allocatedQty: 0,
          fulfilledQty: 0,
          status: "SUBMITTED",
          urgency,
          note,
          requestedBy: rbac.auth.userId,
          createdAt: nowIso,
          updatedAt: nowIso
        };

        const auditEvent = buildAuditEvent({
          orgScope: orgId,
          actorId: rbac.auth.userId,
          action: "SHELTER_REQUEST_CREATED",
          entityType: "ShelterRequest",
          entityId: requestId,
          metadata: { shelterId, requestedQty, urgency: urgency ?? null },
          requestId: (req as RequestWithId).requestId ?? randomUUID(),
          createdAt: nowIso
        });

        const requestHash = computeRequestHash({
          shelterId,
          category: "blankets",
          requestedQty,
          urgency: urgency ?? null,
          note: note ?? null
        });
        const idempotency = buildIdempotencyRecord({
          actorId: rbac.auth.userId,
          orgScope: orgId,
          operation: "CREATE_SHELTER_REQUEST",
          idempotencyKey,
          requestHash,
          statusCode: 201,
          responseBody: { data: { request: record } }
        });

        const result = await deps.shelterRequestRepo.createAtomic({
          request: record,
          auditEvent,
          idempotency
        });
        if (result.replayed) {
          res
            .status(result.storedStatusCode ?? 201)
            .json(result.storedResponseBody);
          return;
        }

        res.status(201).json({ data: { request: result.request } });
      } catch (error) {
        next(error);
      }
    }
  );

  // 2. List shelter requests (NGO_ADMIN or assigned SHELTER_MANAGER).
  router.get(
    "/shelter-requests",
    requireAuth(deps.verifier),
    requireMembership({
      membershipRepo: deps.membershipRepo,
      organisationRepo: deps.organisationRepo,
      allowedRoles: ["NGO_ADMIN", "SHELTER_MANAGER"]
    }),
    async (req, res, next) => {
      try {
        const rbac = req as RbacRequest;
        if (!rbac.orgContext) {
          throw new AppError(403, "FORBIDDEN", "Organisation access denied.");
        }

        const pagination = parsePaginationQuery(req.query);
        const status = parseOptionalStatusFilter(req.query.status);
        const queryShelterId =
          typeof req.query.shelterId === "string" && req.query.shelterId.trim()
            ? req.query.shelterId.trim()
            : undefined;
        const orgId = rbac.orgContext.organisation.organisationId;

        let effectiveShelterId = queryShelterId;
        if (rbac.orgContext.membership.role === "SHELTER_MANAGER") {
          if (
            queryShelterId &&
            queryShelterId !== rbac.orgContext.membership.scopeId
          ) {
            throw new AppError(
              403,
              "FORBIDDEN",
              "Shelter managers may only access requests for their assigned shelter."
            );
          }
          effectiveShelterId = rbac.orgContext.membership.scopeId;
        }

        if (effectiveShelterId) {
          const shelter = await deps.shelterRepo.getById(
            orgId,
            effectiveShelterId
          );
          if (!shelter) {
            throw new AppError(
              404,
              "NOT_FOUND",
              "Shelter not found for this organisation."
            );
          }
        }

        const items = await deps.shelterRequestRepo.listByOrganisation(orgId, {
          shelterId: effectiveShelterId,
          status
        });

        res.status(200).json({ data: paginateItems(items, pagination) });
      } catch (error) {
        next(error);
      }
    }
  );

  // 3. Get shelter request detail + linked allocations.
  router.get(
    "/shelter-requests/:requestId",
    requireAuth(deps.verifier),
    requireMembership({
      membershipRepo: deps.membershipRepo,
      organisationRepo: deps.organisationRepo,
      allowedRoles: ["NGO_ADMIN", "SHELTER_MANAGER"]
    }),
    async (req, res, next) => {
      try {
        const rbac = req as RbacRequest;
        if (!rbac.orgContext) {
          throw new AppError(403, "FORBIDDEN", "Organisation access denied.");
        }
        const orgId = rbac.orgContext.organisation.organisationId;
        const requestId = requireNonEmptyString(
          req.params.requestId,
          "requestId"
        );

        const request = await deps.shelterRequestRepo.getById(orgId, requestId);
        if (!request) {
          throw new AppError(404, "NOT_FOUND", "Shelter request not found.");
        }

        if (
          rbac.orgContext.membership.role === "SHELTER_MANAGER" &&
          request.shelterId !== rbac.orgContext.membership.scopeId
        ) {
          throw new AppError(
            403,
            "FORBIDDEN",
            "Shelter request belongs to a different shelter."
          );
        }

        const allocations = await deps.allocationRepo.listByOrganisation(orgId, {
          requestId
        });

        res.status(200).json({ data: { request, allocations } });
      } catch (error) {
        next(error);
      }
    }
  );

  // 4. Review shelter request (NGO_ADMIN only).
  router.post(
    "/shelter-requests/:requestId/review",
    requireAuth(deps.verifier),
    requireMembership({
      membershipRepo: deps.membershipRepo,
      organisationRepo: deps.organisationRepo,
      allowedRoles: ["NGO_ADMIN"]
    }),
    async (req, res, next) => {
      try {
        const rbac = req as RbacRequest;
        if (!rbac.auth || !rbac.orgContext) {
          throw new AppError(403, "FORBIDDEN", "NGO Admin permission required.");
        }

        const idempotencyKey = parseIdempotencyKeyHeader(req, {
          required: true
        }) as string;
        const orgId = rbac.orgContext.organisation.organisationId;
        const requestId = requireNonEmptyString(
          req.params.requestId,
          "requestId"
        );

        const body = req.body as Record<string, unknown> | undefined;
        if (!body || typeof body !== "object" || Array.isArray(body)) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Request body must be a JSON object."
          );
        }

        const decision = body.decision;
        if (
          typeof decision !== "string" ||
          !SHELTER_REQUEST_REVIEW_DECISIONS.includes(
            decision as ShelterRequestReviewDecision
          )
        ) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "decision must be APPROVE, PARTIALLY_APPROVE, or REJECT."
          );
        }

        const existing = await deps.shelterRequestRepo.getById(orgId, requestId);
        if (!existing) {
          throw new AppError(404, "NOT_FOUND", "Shelter request not found.");
        }

        const reason = optionalText(body.reason, "reason", 240);
        let approvedQty = 0;

        if (decision === "REJECT") {
          if (!reason) {
            throw new AppError(
              400,
              "VALIDATION_ERROR",
              "A rejection reason is required when rejecting a shelter request."
            );
          }
          approvedQty = 0;
        } else if (decision === "APPROVE") {
          if (body.approvedQty !== undefined) {
            const supplied = requirePositiveQuantity(
              body.approvedQty,
              "approvedQty"
            );
            if (supplied !== existing.requestedQty) {
              throw new AppError(
                400,
                "VALIDATION_ERROR",
                "Use PARTIALLY_APPROVE when approving fewer blankets than requested."
              );
            }
          }
          approvedQty = existing.requestedQty;
        } else {
          const supplied = requirePositiveQuantity(
            body.approvedQty,
            "approvedQty"
          );
          if (supplied >= existing.requestedQty) {
            throw new AppError(
              400,
              "VALIDATION_ERROR",
              "PARTIALLY_APPROVE approvedQty must be strictly less than requestedQty."
            );
          }
          approvedQty = supplied;
        }

        const nowIso = new Date().toISOString();
        const auditEvent = buildAuditEvent({
          orgScope: orgId,
          actorId: rbac.auth.userId,
          action: "SHELTER_REQUEST_REVIEWED",
          entityType: "ShelterRequest",
          entityId: requestId,
          metadata: {
            decision,
            approvedQty,
            reason: reason ?? null
          },
          requestId: (req as RequestWithId).requestId ?? randomUUID(),
          createdAt: nowIso
        });

        const requestHash = computeRequestHash({
          requestId,
          decision,
          approvedQty,
          reason: reason ?? null
        });
        const idempotency = buildIdempotencyRecord({
          actorId: rbac.auth.userId,
          orgScope: orgId,
          operation: `REVIEW_SHELTER_REQUEST#${requestId}`,
          idempotencyKey,
          requestHash,
          statusCode: 200,
          responseBody: null
        });

        const result = await deps.shelterRequestRepo.reviewAtomic({
          organisationId: orgId,
          requestId,
          decision: decision as ShelterRequestReviewDecision,
          approvedQty,
          reviewerId: rbac.auth.userId,
          reason,
          nowIso,
          auditEvent,
          idempotency
        });

        if (result.replayed) {
          res
            .status(result.storedStatusCode ?? 200)
            .json(result.storedResponseBody);
          return;
        }

        res.status(200).json({ data: { request: result.request } });
      } catch (error) {
        next(error);
      }
    }
  );

  // 5. Cancel unallocated shelter request / remainder (SHELTER_MANAGER or NGO_ADMIN).
  router.post(
    "/shelter-requests/:requestId/cancel",
    requireAuth(deps.verifier),
    requireMembership({
      membershipRepo: deps.membershipRepo,
      organisationRepo: deps.organisationRepo,
      allowedRoles: ["NGO_ADMIN", "SHELTER_MANAGER"]
    }),
    async (req, res, next) => {
      try {
        const rbac = req as RbacRequest;
        if (!rbac.auth || !rbac.orgContext) {
          throw new AppError(403, "FORBIDDEN", "Organisation access denied.");
        }

        const idempotencyKey = parseIdempotencyKeyHeader(req, {
          required: true
        }) as string;
        const orgId = rbac.orgContext.organisation.organisationId;
        const requestId = requireNonEmptyString(
          req.params.requestId,
          "requestId"
        );
        const body =
          req.body && typeof req.body === "object" && !Array.isArray(req.body)
            ? (req.body as Record<string, unknown>)
            : {};
        const reason = optionalText(body.reason, "reason", 240);
        const expectedShelterId =
          rbac.orgContext.membership.role === "SHELTER_MANAGER"
            ? rbac.orgContext.membership.scopeId
            : undefined;

        const nowIso = new Date().toISOString();
        const auditEvent = buildAuditEvent({
          orgScope: orgId,
          actorId: rbac.auth.userId,
          action: "SHELTER_REQUEST_CANCELLED",
          entityType: "ShelterRequest",
          entityId: requestId,
          metadata: { reason: reason ?? null },
          requestId: (req as RequestWithId).requestId ?? randomUUID(),
          createdAt: nowIso
        });

        const requestHash = computeRequestHash({
          requestId,
          reason: reason ?? null
        });
        const idempotency = buildIdempotencyRecord({
          actorId: rbac.auth.userId,
          orgScope: orgId,
          operation: `CANCEL_SHELTER_REQUEST#${requestId}`,
          idempotencyKey,
          requestHash,
          statusCode: 200,
          responseBody: null
        });

        const result = await deps.shelterRequestRepo.cancelUnallocatedAtomic({
          organisationId: orgId,
          requestId,
          actorId: rbac.auth.userId,
          expectedShelterId,
          reason,
          nowIso,
          auditEvent,
          idempotency
        });

        if (result.replayed) {
          res
            .status(result.storedStatusCode ?? 200)
            .json(result.storedResponseBody);
          return;
        }

        res.status(200).json({ data: { request: result.request } });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}
