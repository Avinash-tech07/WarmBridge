import { randomUUID } from "node:crypto";
import { Router } from "express";
import {
  ALLOCATION_STATUSES,
  PICKUP_TASK_STATUSES,
  type AllocationRecord,
  type AllocationStatus,
  type AuditEventRecord,
  type IdempotencyRecord,
  type InventoryMovementRecord,
  type PickupTaskRecord,
  type PickupTaskStatus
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
  CentreRepository,
  InventoryRepository,
  MembershipRepository,
  OrganisationRepository,
  PickupTaskRepository,
  ShelterRepository,
  ShelterRequestRepository
} from "../../repositories/contracts.js";
import type { AccessTokenVerifier } from "../auth/cognito.js";
import {
  assertInventoryInvariant,
  requirePositiveQuantity
} from "../donations/inventoryLedger.js";

const FORBIDDEN_ALLOCATION_FIELDS = new Set([
  "allocationId",
  "organisationId",
  "shelterId",
  "taskId",
  "status",
  "createdBy",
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

function optionalNote(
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

function parseOptionalAllocationStatus(
  value: unknown
): AllocationStatus | undefined {
  if (value === undefined || value === "") return undefined;
  if (
    typeof value !== "string" ||
    !ALLOCATION_STATUSES.includes(value as AllocationStatus)
  ) {
    throw new AppError(400, "VALIDATION_ERROR", "Invalid allocation status.");
  }
  return value as AllocationStatus;
}

function parseOptionalPickupStatus(
  value: unknown
): PickupTaskStatus | undefined {
  if (value === undefined || value === "") return undefined;
  if (
    typeof value !== "string" ||
    !PICKUP_TASK_STATUSES.includes(value as PickupTaskStatus)
  ) {
    throw new AppError(400, "VALIDATION_ERROR", "Invalid pickup task status.");
  }
  return value as PickupTaskStatus;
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

export function createAllocationsRouter(deps: {
  verifier: AccessTokenVerifier;
  shelterRequestRepo: ShelterRequestRepository;
  allocationRepo: AllocationRepository;
  pickupTaskRepo: PickupTaskRepository;
  inventoryRepo: InventoryRepository;
  centreRepo: CentreRepository;
  shelterRepo: ShelterRepository;
  organisationRepo: OrganisationRepository;
  membershipRepo: MembershipRepository;
}): Router {
  const router = Router();

  // 1. Read-only deterministic stock availability suggestions (NGO_ADMIN only).
  router.post(
    "/allocations/suggestions",
    requireAuth(deps.verifier),
    requireMembership({
      membershipRepo: deps.membershipRepo,
      organisationRepo: deps.organisationRepo,
      allowedRoles: ["NGO_ADMIN"]
    }),
    async (req, res, next) => {
      try {
        const rbac = req as RbacRequest;
        if (!rbac.orgContext) {
          throw new AppError(403, "FORBIDDEN", "NGO Admin permission required.");
        }

        const body = req.body as Record<string, unknown> | undefined;
        if (!body || typeof body !== "object" || Array.isArray(body)) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Request body must be a JSON object."
          );
        }

        const orgId = rbac.orgContext.organisation.organisationId;
        const requestId = requireNonEmptyString(body.requestId, "requestId");
        const request = await deps.shelterRequestRepo.getById(orgId, requestId);
        if (!request) {
          throw new AppError(404, "NOT_FOUND", "Shelter request not found.");
        }
        if (
          request.status !== "APPROVED" &&
          request.status !== "PARTIALLY_APPROVED"
        ) {
          throw new AppError(
            409,
            "CONFLICT",
            "Suggestions require an APPROVED or PARTIALLY_APPROVED shelter request."
          );
        }

        const remainingQty = Math.max(
          0,
          request.approvedQty - request.allocatedQty
        );
        const [centres, balances] = await Promise.all([
          deps.centreRepo.listByOrganisation(orgId),
          deps.inventoryRepo.listBalances(orgId, {
            category: request.category
          })
        ]);

        const activeCentreById = new Map(
          centres
            .filter((c) => c.status === "ACTIVE")
            .map((c) => [c.centreId, c])
        );

        const eligibleSources = balances
          .filter((b) => {
            assertInventoryInvariant(b);
            return b.available > 0 && activeCentreById.has(b.centreId);
          })
          .map((b) => {
            const centre = activeCentreById.get(b.centreId)!;
            return {
              centreId: b.centreId,
              centreName: centre.name,
              available: b.available
            };
          })
          .sort((a, b) => {
            if (b.available !== a.available) return b.available - a.available;
            const byName = a.centreName.localeCompare(b.centreName);
            if (byName !== 0) return byName;
            return a.centreId.localeCompare(b.centreId);
          });

        let need = remainingQty;
        const sources = eligibleSources.map((src) => {
          const suggestedQty = Math.min(src.available, need);
          need -= suggestedQty;
          return {
            centreId: src.centreId,
            centreName: src.centreName,
            available: src.available,
            suggestedQty
          };
        });

        res.status(200).json({
          data: {
            request,
            remainingQty,
            sources
          }
        });
      } catch (error) {
        next(error);
      }
    }
  );

  // 2. Atomic blanket allocation (available -> reserved) + PickupTask creation (NGO_ADMIN only).
  router.post(
    "/allocations",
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

        const body = req.body as Record<string, unknown> | undefined;
        if (!body || typeof body !== "object" || Array.isArray(body)) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Request body must be a JSON object."
          );
        }

        for (const key of Object.keys(body)) {
          if (FORBIDDEN_ALLOCATION_FIELDS.has(key)) {
            throw new AppError(
              403,
              "FORBIDDEN",
              `Cannot supply restricted field '${key}' on allocation.`
            );
          }
        }

        const requestId = requireNonEmptyString(body.requestId, "requestId");
        const centreId = requireNonEmptyString(body.centreId, "centreId");
        const quantity = requirePositiveQuantity(body.quantity, "quantity");

        const [request, centre] = await Promise.all([
          deps.shelterRequestRepo.getById(orgId, requestId),
          deps.centreRepo.getById(orgId, centreId)
        ]);

        if (!request) {
          throw new AppError(404, "NOT_FOUND", "Shelter request not found.");
        }
        if (!centre) {
          throw new AppError(
            404,
            "NOT_FOUND",
            "Collection centre not found for this organisation."
          );
        }
        if (centre.status !== "ACTIVE") {
          throw new AppError(
            409,
            "CONFLICT",
            "Collection centre is not active."
          );
        }

        const shelter = await deps.shelterRepo.getById(orgId, request.shelterId);
        const shelterName = request.shelterName ?? shelter?.name;
        const nowIso = new Date().toISOString();
        const allocationId = randomUUID();
        const taskId = randomUUID();

        const allocation: AllocationRecord = {
          allocationId,
          organisationId: orgId,
          requestId,
          centreId,
          centreName: centre.name,
          shelterId: request.shelterId,
          shelterName,
          category: request.category,
          quantity,
          taskId,
          status: "RESERVED",
          createdBy: rbac.auth.userId,
          createdAt: nowIso,
          updatedAt: nowIso
        };

        const task: PickupTaskRecord = {
          taskId,
          organisationId: orgId,
          allocationId,
          requestId,
          centreId,
          centreName: centre.name,
          shelterId: request.shelterId,
          shelterName,
          category: request.category,
          quantity,
          status: "AVAILABLE",
          createdAt: nowIso,
          updatedAt: nowIso
        };

        const movement: InventoryMovementRecord = {
          movementId: randomUUID(),
          organisationId: orgId,
          centreId,
          category: request.category,
          quantity,
          movementType: "RESERVE",
          linkedEntityId: allocationId,
          actorId: rbac.auth.userId,
          note: `Reserved for request ${requestId}`,
          timestamp: nowIso
        };

        const auditEvent = buildAuditEvent({
          orgScope: orgId,
          actorId: rbac.auth.userId,
          action: "ALLOCATION_RESERVED",
          entityType: "Allocation",
          entityId: allocationId,
          metadata: {
            requestId,
            centreId,
            shelterId: request.shelterId,
            taskId,
            quantity
          },
          requestId: (req as RequestWithId).requestId ?? randomUUID(),
          createdAt: nowIso
        });

        const requestHash = computeRequestHash({
          requestId,
          centreId,
          quantity
        });
        const idempotency = buildIdempotencyRecord({
          actorId: rbac.auth.userId,
          orgScope: orgId,
          operation: "CREATE_ALLOCATION",
          idempotencyKey,
          requestHash,
          statusCode: 201,
          responseBody: null
        });

        const result = await deps.allocationRepo.allocateAtomic({
          allocation,
          task,
          movement,
          auditEvent,
          idempotency
        });

        if (result.replayed) {
          res
            .status(result.storedStatusCode ?? 201)
            .json(result.storedResponseBody);
          return;
        }

        assertInventoryInvariant(result.balance);
        res.status(201).json({
          data: {
            allocation: result.allocation,
            task: result.task,
            balance: result.balance,
            request: result.request
          }
        });
      } catch (error) {
        next(error);
      }
    }
  );

  // 3. List allocations (NGO_ADMIN only).
  router.get(
    "/allocations",
    requireAuth(deps.verifier),
    requireMembership({
      membershipRepo: deps.membershipRepo,
      organisationRepo: deps.organisationRepo,
      allowedRoles: ["NGO_ADMIN"]
    }),
    async (req, res, next) => {
      try {
        const rbac = req as RbacRequest;
        if (!rbac.orgContext) {
          throw new AppError(403, "FORBIDDEN", "NGO Admin permission required.");
        }
        const orgId = rbac.orgContext.organisation.organisationId;
        const pagination = parsePaginationQuery(req.query);
        const status = parseOptionalAllocationStatus(req.query.status);
        const requestId =
          typeof req.query.requestId === "string" && req.query.requestId.trim()
            ? req.query.requestId.trim()
            : undefined;
        const centreId =
          typeof req.query.centreId === "string" && req.query.centreId.trim()
            ? req.query.centreId.trim()
            : undefined;

        const items = await deps.allocationRepo.listByOrganisation(orgId, {
          requestId,
          centreId,
          status
        });

        res.status(200).json({ data: paginateItems(items, pagination) });
      } catch (error) {
        next(error);
      }
    }
  );

  // 4. Safe pre-handover cancellation (NGO_ADMIN only; restores reserved -> available).
  router.post(
    "/allocations/:allocationId/cancel",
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
        const allocationId = requireNonEmptyString(
          req.params.allocationId,
          "allocationId"
        );
        const body =
          req.body && typeof req.body === "object" && !Array.isArray(req.body)
            ? (req.body as Record<string, unknown>)
            : {};
        const reason = optionalNote(body.reason, "reason", 240);

        const existing = await deps.allocationRepo.getById(orgId, allocationId);
        if (!existing) {
          throw new AppError(404, "NOT_FOUND", "Allocation not found.");
        }

        const nowIso = new Date().toISOString();
        const movement: InventoryMovementRecord = {
          movementId: randomUUID(),
          organisationId: orgId,
          centreId: existing.centreId,
          category: existing.category,
          quantity: existing.quantity,
          movementType: "RELEASE",
          linkedEntityId: allocationId,
          actorId: rbac.auth.userId,
          note: reason ?? `Pre-handover cancellation for request ${existing.requestId}`,
          timestamp: nowIso
        };

        const auditEvent = buildAuditEvent({
          orgScope: orgId,
          actorId: rbac.auth.userId,
          action: "ALLOCATION_CANCELLED",
          entityType: "Allocation",
          entityId: allocationId,
          metadata: {
            requestId: existing.requestId,
            centreId: existing.centreId,
            taskId: existing.taskId,
            quantity: existing.quantity,
            reason: reason ?? null
          },
          requestId: (req as RequestWithId).requestId ?? randomUUID(),
          createdAt: nowIso
        });

        const requestHash = computeRequestHash({
          allocationId,
          reason: reason ?? null
        });
        const idempotency = buildIdempotencyRecord({
          actorId: rbac.auth.userId,
          orgScope: orgId,
          operation: `CANCEL_ALLOCATION#${allocationId}`,
          idempotencyKey,
          requestHash,
          statusCode: 200,
          responseBody: null
        });

        const result = await deps.allocationRepo.cancelPreHandoverAtomic({
          organisationId: orgId,
          allocationId,
          actorId: rbac.auth.userId,
          reason,
          nowIso,
          movement,
          auditEvent,
          idempotency
        });

        if (result.replayed) {
          res
            .status(result.storedStatusCode ?? 200)
            .json(result.storedResponseBody);
          return;
        }

        assertInventoryInvariant(result.balance);
        res.status(200).json({
          data: {
            allocation: result.allocation,
            task: result.task,
            balance: result.balance,
            request: result.request
          }
        });
      } catch (error) {
        next(error);
      }
    }
  );

  // 5. Read-only pickup tasks listing (NGO_ADMIN, CENTRE_MANAGER, SHELTER_MANAGER).
  //    Claim/release/handover/OTP routes belong to Phase 7.
  router.get(
    "/pickups",
    requireAuth(deps.verifier),
    requireMembership({
      membershipRepo: deps.membershipRepo,
      organisationRepo: deps.organisationRepo,
      allowedRoles: ["NGO_ADMIN", "CENTRE_MANAGER", "SHELTER_MANAGER"]
    }),
    async (req, res, next) => {
      try {
        const rbac = req as RbacRequest;
        if (!rbac.orgContext) {
          throw new AppError(403, "FORBIDDEN", "Organisation access denied.");
        }
        const orgId = rbac.orgContext.organisation.organisationId;
        const pagination = parsePaginationQuery(req.query);
        const status = parseOptionalPickupStatus(req.query.status);
        const role = rbac.orgContext.membership.role;

        const items = await deps.pickupTaskRepo.listByOrganisation(orgId, {
          status,
          centreId:
            role === "CENTRE_MANAGER"
              ? rbac.orgContext.membership.scopeId
              : undefined,
          shelterId:
            role === "SHELTER_MANAGER"
              ? rbac.orgContext.membership.scopeId
              : undefined
        });

        res.status(200).json({ data: paginateItems(items, pagination) });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}
