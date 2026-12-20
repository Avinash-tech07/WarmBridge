import {requireNearby,nearby,point,km} from "../realtime/geo.js";
import type {CentreRepository,ShelterRepository} from "../../repositories/contracts.js";
import { randomUUID } from "node:crypto";
import { Router } from "express";
import {
  PICKUP_TASK_STATUSES,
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
  MembershipRepository,
  OrganisationRepository,
  PickupTaskRepository
} from "../../repositories/contracts.js";
import type { AccessTokenVerifier } from "../auth/cognito.js";
import { assertInventoryInvariant } from "../donations/inventoryLedger.js";

const CLAIM_TTL_MS = 2 * 60 * 60 * 1000;
const FORBIDDEN_PICKUP_FIELDS = new Set([
  "taskId",
  "organisationId",
  "allocationId",
  "requestId",
  "centreId",
  "shelterId",
  "quantity",
  "volunteerId",
  "status",
  "claimedAt",
  "claimExpiresAt",
  "pickedUpAt",
  "handoverConfirmedBy",
  "deliveredAt",
  "verifiedBy"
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

function assertNoForbiddenFields(
  body: Record<string, unknown>,
  actionName: string
): void {
  for (const key of Object.keys(body)) {
    if (FORBIDDEN_PICKUP_FIELDS.has(key)) {
      throw new AppError(
        403,
        "FORBIDDEN",
        `Cannot supply restricted field '${key}' on ${actionName}.`
      );
    }
  }
}

function isExpiredClaim(task: PickupTaskRecord, nowIso: string): boolean {
  return (
    task.status === "CLAIMED" &&
    task.claimExpiresAt !== undefined &&
    task.claimExpiresAt <= nowIso
  );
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
  nowMs: number;
}): IdempotencyRecord {
  return {
    actorId: params.actorId,
    orgScope: params.orgScope,
    operation: params.operation,
    idempotencyKey: params.idempotencyKey,
    requestHash: params.requestHash,
    statusCode: params.statusCode,
    responseBody: params.responseBody,
    expiresAtEpochSec: Math.floor(params.nowMs / 1000) + 86400
  };
}

export function createPickupsRouter(deps: {
  centres:CentreRepository; shelters:ShelterRepository;
  verifier: AccessTokenVerifier;
  pickupTaskRepo: PickupTaskRepository;
  organisationRepo: OrganisationRepository;
  membershipRepo: MembershipRepository;
  now?: () => Date;
}): Router {
  const router = Router();
  const getNow = deps.now ?? (() => new Date());

  // 1. Scoped pickup tasks list (VOLUNTEER, NGO_ADMIN, CENTRE_MANAGER, SHELTER_MANAGER).
  router.get(
    "/pickups",
    requireAuth(deps.verifier),
    requireMembership({
      membershipRepo: deps.membershipRepo,
      organisationRepo: deps.organisationRepo,
      allowedRoles: [
        "VOLUNTEER",
        "NGO_ADMIN",
        "CENTRE_MANAGER",
        "SHELTER_MANAGER"
      ]
    }),
    async (req, res, next) => {
      try {
        const rbac = req as RbacRequest;
        if (!rbac.auth || !rbac.orgContext) {
          throw new AppError(403, "FORBIDDEN", "Organisation access denied.");
        }

        const orgId = rbac.orgContext.organisation.organisationId;
        const pagination = parsePaginationQuery(req.query);
        const status = parseOptionalPickupStatus(req.query.status);
        const mineOnly = req.query.mine === "true";
        const role = rbac.orgContext.membership.role;
        const nowIso = getNow().toISOString();

        if (role === "VOLUNTEER") {
          if (mineOnly) {
            const ownItems = await deps.pickupTaskRepo.listByOrganisation(orgId, {
              volunteerId: rbac.auth.userId,
              status
            });
            res.status(200).json({ data: paginateItems(ownItems, pagination) });
            return;
          }

          const orgTasks = await deps.pickupTaskRepo.listByOrganisation(orgId);
          if(status!=="AVAILABLE"){
            const assigned=orgTasks.filter(t=>t.volunteerId===rbac.auth!.userId && !isExpiredClaim(t,nowIso) && (!status||t.status===status));
            res.status(200).json({data:paginateItems(assigned,pagination)});return;
          }
          const filtered=orgTasks.filter(t=>t.status==="AVAILABLE"||isExpiredClaim(t,nowIso));
          const origin=point({latitude:req.query.lat?Number(req.query.lat):NaN,longitude:req.query.lng?Number(req.query.lng):NaN});
          const centres=await deps.centres.listByOrganisation(orgId);
          const shelters=await deps.shelters.listByOrganisation(orgId);
          const opportunities=filtered.flatMap(task=>{
            const c=centres.find(c=>c.centreId===task.centreId && c.status==="ACTIVE");
            if(!c?.location || !nearby(origin,c.location))return [];
            const s=shelters.find(s=>s.shelterId===task.shelterId);
            return [{...task,status:"AVAILABLE",volunteerId:undefined,claimedAt:undefined,claimExpiresAt:undefined,
              distanceKm:km(origin,c.location),centreLocation:c.location,shelterLocation:s?.location}];
          }).sort((a,b)=>a.distanceKm-b.distanceKm);
          res.status(200).json({ data: paginateItems(opportunities, pagination) });
          return;
        }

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

  // 2. Scoped pickup task detail lookup.
  router.get(
    "/pickups/:taskId",
    requireAuth(deps.verifier),
    requireMembership({
      membershipRepo: deps.membershipRepo,
      organisationRepo: deps.organisationRepo,
      allowedRoles: [
        "VOLUNTEER",
        "NGO_ADMIN",
        "CENTRE_MANAGER",
        "SHELTER_MANAGER"
      ]
    }),
    async (req, res, next) => {
      try {
        const rbac = req as RbacRequest;
        if (!rbac.auth || !rbac.orgContext) {
          throw new AppError(403, "FORBIDDEN", "Organisation access denied.");
        }

        const orgId = rbac.orgContext.organisation.organisationId;
        const taskId = requireNonEmptyString(req.params.taskId, "taskId");
        const task = await deps.pickupTaskRepo.getById(orgId, taskId);
        if (!task) {
          throw new AppError(404, "NOT_FOUND", "Pickup task not found.");
        }

        const role = rbac.orgContext.membership.role;
        const scopeId = rbac.orgContext.membership.scopeId;
        if (role === "CENTRE_MANAGER" && task.centreId !== scopeId) {
          throw new AppError(
            403,
            "FORBIDDEN",
            "Collection centre access restricted to assigned centre tasks."
          );
        }
        if (role === "SHELTER_MANAGER" && task.shelterId !== scopeId) {
          throw new AppError(
            403,
            "FORBIDDEN",
            "Shelter access restricted to deliveries for your assigned shelter."
          );
        }
        if (
          role === "VOLUNTEER" &&
          task.volunteerId !== rbac.auth.userId
        ) {
          throw new AppError(
            403,
            "FORBIDDEN",
            "Use nearby discovery or open your own assignment."
          );
        }

        res.status(200).json({ data: { task } });
      } catch (error) {
        next(error);
      }
    }
  );

  // 3. Atomic volunteer claim with 2-hour pre-handover TTL (VOLUNTEER only).
  router.post(
    "/pickups/:taskId/claim",
    requireAuth(deps.verifier),
    requireMembership({
      membershipRepo: deps.membershipRepo,
      organisationRepo: deps.organisationRepo,
      allowedRoles: ["VOLUNTEER"]
    }),
    async (req, res, next) => {
      try {
        const rbac = req as RbacRequest;
        if (!rbac.auth || !rbac.orgContext) {
          throw new AppError(403, "FORBIDDEN", "Volunteer membership required.");
        }

        const idempotencyKey = parseIdempotencyKeyHeader(req, {
          required: true
        }) as string;
        const orgId = rbac.orgContext.organisation.organisationId;
        const taskId = requireNonEmptyString(req.params.taskId, "taskId");

        const body =
          req.body && typeof req.body === "object" && !Array.isArray(req.body)
            ? (req.body as Record<string, unknown>)
            : {};
        assertNoForbiddenFields(body, "pickup claim");
        const current=await deps.pickupTaskRepo.getById(orgId,taskId);
        const centre=current?await deps.centres.getById(orgId,current.centreId):null;
        if(current && (current.status==="AVAILABLE" || isExpiredClaim(current,getNow().toISOString()))){
          requireNearby(body.origin,centre?.status==="ACTIVE"?centre.location:undefined);
        }

        const now = getNow();
        const nowIso = now.toISOString();
        const claimExpiresAt = new Date(
          now.getTime() + CLAIM_TTL_MS
        ).toISOString();

        const auditEvent = buildAuditEvent({
          orgScope: orgId,
          actorId: rbac.auth.userId,
          action: "PICKUP_TASK_CLAIMED",
          entityType: "PickupTask",
          entityId: taskId,
          metadata: {
            claimExpiresAt
          },
          requestId: (req as RequestWithId).requestId ?? randomUUID(),
          createdAt: nowIso
        });

        const idempotency = buildIdempotencyRecord({
          actorId: rbac.auth.userId,
          orgScope: orgId,
          operation: `CLAIM_PICKUP#${taskId}`,
          idempotencyKey,
          requestHash: computeRequestHash({ taskId, action: "claim" }),
          statusCode: 200,
          responseBody: null,
          nowMs: now.getTime()
        });

        const result = await deps.pickupTaskRepo.claimAtomic({
          centreUpdatedAt:centre?.updatedAt??"",
          organisationId: orgId,
          taskId,
          volunteerId: rbac.auth.userId,
          nowIso,
          claimExpiresAt,
          auditEvent,
          idempotency
        });

        if (result.replayed) {
          res
            .status(result.storedStatusCode ?? 200)
            .json(result.storedResponseBody);
          return;
        }

        res.status(200).json({ data: { task: result.task } });
      } catch (error) {
        next(error);
      }
    }
  );

  // 4. Pre-handover claim release (claiming VOLUNTEER or NGO_ADMIN; never IN_TRANSIT).
  router.post(
    "/pickups/:taskId/release",
    requireAuth(deps.verifier),
    requireMembership({
      membershipRepo: deps.membershipRepo,
      organisationRepo: deps.organisationRepo,
      allowedRoles: ["VOLUNTEER", "NGO_ADMIN"]
    }),
    async (req, res, next) => {
      try {
        const rbac = req as RbacRequest;
        if (!rbac.auth || !rbac.orgContext) {
          throw new AppError(403, "FORBIDDEN", "Permission required.");
        }

        const idempotencyKey = parseIdempotencyKeyHeader(req, {
          required: true
        }) as string;
        const orgId = rbac.orgContext.organisation.organisationId;
        const taskId = requireNonEmptyString(req.params.taskId, "taskId");

        const body =
          req.body && typeof req.body === "object" && !Array.isArray(req.body)
            ? (req.body as Record<string, unknown>)
            : {};
        assertNoForbiddenFields(body, "pickup release");
        const reason = optionalNote(body.reason, "reason", 240);

        const now = getNow();
        const nowIso = now.toISOString();

        const auditEvent = buildAuditEvent({
          orgScope: orgId,
          actorId: rbac.auth.userId,
          action: "PICKUP_TASK_RELEASED",
          entityType: "PickupTask",
          entityId: taskId,
          metadata: {
            reason: reason ?? null
          },
          requestId: (req as RequestWithId).requestId ?? randomUUID(),
          createdAt: nowIso
        });

        const idempotency = buildIdempotencyRecord({
          actorId: rbac.auth.userId,
          orgScope: orgId,
          operation: `RELEASE_PICKUP#${taskId}`,
          idempotencyKey,
          requestHash: computeRequestHash({ taskId, reason: reason ?? null }),
          statusCode: 200,
          responseBody: null,
          nowMs: now.getTime()
        });

        const result = await deps.pickupTaskRepo.releaseAtomic({
          organisationId: orgId,
          taskId,
          actorId: rbac.auth.userId,
          allowAnyClaimingVolunteer:
            rbac.orgContext.membership.role === "NGO_ADMIN",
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

        res.status(200).json({ data: { task: result.task } });
      } catch (error) {
        next(error);
      }
    }
  );

  // 5. Physical handover confirmation (assigned CENTRE_MANAGER; reserved -> inTransit).
  router.post(
    "/pickups/:taskId/confirm-handover",
    requireAuth(deps.verifier),
    requireMembership({
      membershipRepo: deps.membershipRepo,
      organisationRepo: deps.organisationRepo,
      allowedRoles: ["CENTRE_MANAGER"]
    }),
    async (req, res, next) => {
      try {
        const rbac = req as RbacRequest;
        if (!rbac.auth || !rbac.orgContext) {
          throw new AppError(
            403,
            "FORBIDDEN",
            "Collection centre manager permission required."
          );
        }

        const idempotencyKey = parseIdempotencyKeyHeader(req, {
          required: true
        }) as string;
        const orgId = rbac.orgContext.organisation.organisationId;
        const taskId = requireNonEmptyString(req.params.taskId, "taskId");

        const body =
          req.body && typeof req.body === "object" && !Array.isArray(req.body)
            ? (req.body as Record<string, unknown>)
            : {};
        assertNoForbiddenFields(body, "handover confirmation");
        const handoverNotes = optionalNote(
          body.handoverNotes,
          "handoverNotes",
          240
        );

        const existingTask = await deps.pickupTaskRepo.getById(orgId, taskId);
        if (!existingTask) {
          throw new AppError(404, "NOT_FOUND", "Pickup task not found.");
        }

        const now = getNow();
        const nowIso = now.toISOString();

        const movement: InventoryMovementRecord = {
          movementId: randomUUID(),
          organisationId: orgId,
          centreId: existingTask.centreId,
          category: existingTask.category,
          quantity: existingTask.quantity,
          movementType: "HANDOVER",
          linkedEntityId: taskId,
          actorId: rbac.auth.userId,
          note:
            handoverNotes ??
            `Physical handover to volunteer for allocation ${existingTask.allocationId}`,
          timestamp: nowIso
        };

        const auditEvent = buildAuditEvent({
          orgScope: orgId,
          actorId: rbac.auth.userId,
          action: "PICKUP_HANDOVER_CONFIRMED",
          entityType: "PickupTask",
          entityId: taskId,
          metadata: {
            centreId: existingTask.centreId,
            shelterId: existingTask.shelterId,
            quantity: existingTask.quantity,
            handoverNotes: handoverNotes ?? null
          },
          requestId: (req as RequestWithId).requestId ?? randomUUID(),
          createdAt: nowIso
        });

        const idempotency = buildIdempotencyRecord({
          actorId: rbac.auth.userId,
          orgScope: orgId,
          operation: `CONFIRM_HANDOVER#${taskId}`,
          idempotencyKey,
          requestHash: computeRequestHash({
            taskId,
            handoverNotes: handoverNotes ?? null
          }),
          statusCode: 200,
          responseBody: null,
          nowMs: now.getTime()
        });

        const result = await deps.pickupTaskRepo.confirmHandoverAtomic({
          organisationId: orgId,
          taskId,
          expectedCentreId: rbac.orgContext.membership.scopeId,
          actorId: rbac.auth.userId,
          handoverNotes,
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
            task: result.task,
            allocation: result.allocation,
            balance: result.balance
          }
        });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}
