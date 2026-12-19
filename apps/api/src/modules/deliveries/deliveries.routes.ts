import {
  createHmac,
  randomInt,
  randomUUID,
  timingSafeEqual
} from "node:crypto";
import { Router } from "express";
import type {
  AuditEventRecord,
  DeliveryOtpStatusSummary,
  IdempotencyRecord,
  InventoryMovementRecord
} from "../../domain/types.js";
import {
  computeRequestHash,
  parseIdempotencyKeyHeader
} from "../../lib/idempotency.js";
import { requireAuth } from "../../middleware/auth.js";
import { AppError } from "../../middleware/errorHandler.js";
import { requireMembership, type RbacRequest } from "../../middleware/rbac.js";
import type { RequestWithId } from "../../middleware/requestId.js";
import type {
  DeliveryVerificationRepository,
  MembershipRepository,
  OrganisationRepository,
  PickupTaskRepository
} from "../../repositories/contracts.js";
import type { AccessTokenVerifier } from "../auth/cognito.js";
import { assertInventoryInvariant } from "../donations/inventoryLedger.js";

const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_ISSUE_COOLDOWN_MS = 30 * 1000;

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

function parseOtpInput(value: unknown): string {
  if (typeof value !== "string") {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Verification OTP must be a 6-digit string."
    );
  }
  const trimmed = value.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(trimmed)) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Verification OTP must be exactly 6 numeric digits."
    );
  }
  return trimmed;
}

function parseGenerateOtpBody(body: unknown): { regenerate: boolean } {
  if (body === undefined || body === null) {
    return { regenerate: false };
  }
  if (typeof body !== "object" || Array.isArray(body)) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Request body must be a JSON object."
    );
  }
  const record = body as Record<string, unknown>;
  if (
    record.regenerate !== undefined &&
    typeof record.regenerate !== "boolean"
  ) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "regenerate must be a boolean when provided."
    );
  }
  return { regenerate: record.regenerate === true };
}

export function hashDeliveryOtp(params: {
  organisationId: string;
  taskId: string;
  otp: string;
  secret: string;
}): string {
  return createHmac("sha256", params.secret)
    .update(`${params.organisationId}:${params.taskId}:${params.otp}`)
    .digest("hex");
}

export function timingSafeMatchHex(
  candidateHex: string,
  storedHex: string
): boolean {
  if (candidateHex.length !== storedHex.length) {
    return false;
  }
  const a = Buffer.from(candidateHex, "hex");
  const b = Buffer.from(storedHex, "hex");
  if (a.length !== b.length || a.length === 0) {
    return false;
  }
  return timingSafeEqual(a, b);
}

function generateSixDigitOtp(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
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

export function createDeliveriesRouter(deps: {
  verifier: AccessTokenVerifier;
  pickupTaskRepo: PickupTaskRepository;
  deliveryVerificationRepo: DeliveryVerificationRepository;
  organisationRepo: OrganisationRepository;
  membershipRepo: MembershipRepository;
  otpHmacSecret?: string;
  now?: () => Date;
}): Router {
  const router = Router();
  const getNow = deps.now ?? (() => new Date());

  function requireOtpSecret(): string {
    const secret = deps.otpHmacSecret?.trim();
    if (!secret || secret.length < 16 || secret.startsWith("replace-with-")) {
      throw new AppError(
        500,
        "INTERNAL_ERROR",
        "Delivery OTP HMAC configuration is missing."
      );
    }
    return secret;
  }

  // 0. Non-secret delivery OTP workflow status for assigned volunteer, destination shelter manager, or NGO admin.
  router.get(
    "/deliveries/:taskId/otp-status",
    requireAuth(deps.verifier),
    requireMembership({
      membershipRepo: deps.membershipRepo,
      organisationRepo: deps.organisationRepo,
      allowedRoles: ["VOLUNTEER", "SHELTER_MANAGER", "NGO_ADMIN"]
    }),
    async (req, res, next) => {
      try {
        const rbac = req as RbacRequest;
        if (!rbac.auth || !rbac.orgContext) {
          throw new AppError(403, "FORBIDDEN", "Membership permission required.");
        }

        const orgId = rbac.orgContext.organisation.organisationId;
        const taskId = requireNonEmptyString(req.params.taskId, "taskId");
        const task = await deps.pickupTaskRepo.getById(orgId, taskId);
        if (!task) {
          throw new AppError(404, "NOT_FOUND", "Delivery task not found.");
        }

        const role = rbac.orgContext.membership.role;
        const scopeId = rbac.orgContext.membership.scopeId;
        if (role === "VOLUNTEER" && task.volunteerId !== rbac.auth.userId) {
          throw new AppError(
            403,
            "FORBIDDEN",
            "Only the assigned volunteer can view this delivery OTP status."
          );
        }
        if (role === "SHELTER_MANAGER" && task.shelterId !== scopeId) {
          throw new AppError(
            403,
            "FORBIDDEN",
            "Only the destination shelter manager can view this delivery OTP status."
          );
        }

        const verification = await deps.deliveryVerificationRepo.getByTaskId(
          orgId,
          taskId
        );
        const summary: DeliveryOtpStatusSummary = verification
          ? {
              taskId,
              otpStatus: verification.status,
              ...(verification.requestedBy
                ? { requestedBy: verification.requestedBy }
                : {}),
              ...(verification.requestedAt
                ? { requestedAt: verification.requestedAt }
                : {}),
              ...(verification.issuedAt
                ? { issuedAt: verification.issuedAt }
                : {}),
              ...(verification.expiresAt
                ? { expiresAt: verification.expiresAt }
                : {}),
              attemptCount: verification.attemptCount,
              maxAttempts: verification.maxAttempts,
              ...(verification.verifiedAt
                ? { verifiedAt: verification.verifiedAt }
                : {})
            }
          : {
              taskId,
              otpStatus: "NONE",
              attemptCount: 0,
              maxAttempts: 5
            };

        res.status(200).json({ data: summary });
      } catch (error) {
        next(error);
      }
    }
  );

  // 1. Assigned volunteer requests delivery OTP upon arrival at shelter (IN_TRANSIT only).
  // Never generates or exposes a plaintext OTP to the volunteer.
  router.post(
    "/deliveries/:taskId/request-otp",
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

        requireOtpSecret();
        const idempotencyKey = parseIdempotencyKeyHeader(req, {
          required: true
        }) as string;
        const orgId = rbac.orgContext.organisation.organisationId;
        const taskId = requireNonEmptyString(req.params.taskId, "taskId");

        const now = getNow();
        const nowIso = now.toISOString();

        const auditEvent = buildAuditEvent({
          orgScope: orgId,
          actorId: rbac.auth.userId,
          action: "DELIVERY_OTP_REQUESTED",
          entityType: "DeliveryVerification",
          entityId: taskId,
          metadata: {
            volunteerId: rbac.auth.userId
          },
          requestId: (req as RequestWithId).requestId ?? randomUUID(),
          createdAt: nowIso
        });

        const idempotency = buildIdempotencyRecord({
          actorId: rbac.auth.userId,
          orgScope: orgId,
          operation: `REQUEST_DELIVERY_OTP#${taskId}`,
          idempotencyKey,
          requestHash: computeRequestHash({ taskId }),
          statusCode: 200,
          responseBody: null,
          nowMs: now.getTime()
        });

        const result = await deps.deliveryVerificationRepo.requestOtpAtomic({
          organisationId: orgId,
          taskId,
          volunteerId: rbac.auth.userId,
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

        const v = result.verification;
        res.status(200).json({
          data: {
            taskId: v.taskId,
            status: v.status,
            requestedBy: v.requestedBy ?? rbac.auth.userId,
            requestedAt: v.requestedAt ?? v.updatedAt,
            ...(v.status === "ACTIVE" && v.expiresAt
              ? { expiresAt: v.expiresAt }
              : {})
          }
        });
      } catch (error) {
        next(error);
      }
    }
  );

  // 2. Destination Shelter Manager generates (or explicitly regenerates) a 6-digit OTP after volunteer request.
  // Plaintext OTP is returned ONLY to the authorized destination shelter manager.
  router.post(
    "/deliveries/:taskId/generate-otp",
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
          throw new AppError(
            403,
            "FORBIDDEN",
            "Shelter manager permission required."
          );
        }

        const secret = requireOtpSecret();
        const idempotencyKey = parseIdempotencyKeyHeader(req, {
          required: true
        }) as string;
        const orgId = rbac.orgContext.organisation.organisationId;
        const taskId = requireNonEmptyString(req.params.taskId, "taskId");
        const { regenerate } = parseGenerateOtpBody(req.body);

        const now = getNow();
        const nowIso = now.toISOString();
        const expiresAt = new Date(now.getTime() + OTP_TTL_MS).toISOString();
        const code = generateSixDigitOtp();
        const otpHash = hashDeliveryOtp({
          organisationId: orgId,
          taskId,
          otp: code,
          secret
        });

        const auditEvent = buildAuditEvent({
          orgScope: orgId,
          actorId: rbac.auth.userId,
          action: regenerate
            ? "DELIVERY_OTP_REGENERATED"
            : "DELIVERY_OTP_GENERATED",
          entityType: "DeliveryVerification",
          entityId: taskId,
          metadata: {
            shelterId: rbac.orgContext.membership.scopeId,
            expiresAt,
            regenerated: regenerate
          },
          requestId: (req as RequestWithId).requestId ?? randomUUID(),
          createdAt: nowIso
        });

        const idempotency = buildIdempotencyRecord({
          actorId: rbac.auth.userId,
          orgScope: orgId,
          operation: `GENERATE_DELIVERY_OTP#${taskId}`,
          idempotencyKey,
          requestHash: computeRequestHash({ taskId, regenerate }),
          statusCode: 200,
          responseBody: null,
          nowMs: now.getTime()
        });

        const { regenerated } =
          await deps.deliveryVerificationRepo.generateOtpAtomic({
            organisationId: orgId,
            taskId,
            shelterId: rbac.orgContext.membership.scopeId,
            shelterManagerId: rbac.auth.userId,
            otpHash,
            nowIso,
            expiresAt,
            cooldownMs: OTP_ISSUE_COOLDOWN_MS,
            regenerate,
            auditEvent,
            idempotency
          });

        res.status(200).json({
          data: {
            taskId,
            code,
            expiresAt,
            regenerated
          }
        });
      } catch (error) {
        next(error);
      }
    }
  );

  // 3. Assigned Volunteer submits the Shelter Manager's OTP & completes delivery atomically (inTransit -> delivered).
  router.post(
    "/deliveries/:taskId/verify",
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
          throw new AppError(403, "FORBIDDEN", "Volunteer permission required.");
        }

        const secret = requireOtpSecret();
        const idempotencyKey = parseIdempotencyKeyHeader(req, {
          required: true
        }) as string;
        const orgId = rbac.orgContext.organisation.organisationId;
        const taskId = requireNonEmptyString(req.params.taskId, "taskId");

        const body = req.body as Record<string, unknown> | undefined;
        if (!body || typeof body !== "object" || Array.isArray(body)) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Request body must be a JSON object."
          );
        }

        const otp = parseOtpInput(body.otp);
        const candidateOtpHash = hashDeliveryOtp({
          organisationId: orgId,
          taskId,
          otp,
          secret
        });

        const existingTask = await deps.pickupTaskRepo.getById(orgId, taskId);
        if (!existingTask) {
          throw new AppError(404, "NOT_FOUND", "Delivery task not found.");
        }

        const now = getNow();
        const nowIso = now.toISOString();
        const reqId = (req as RequestWithId).requestId ?? randomUUID();

        const movement: InventoryMovementRecord = {
          movementId: randomUUID(),
          organisationId: orgId,
          centreId: existingTask.centreId,
          category: existingTask.category,
          quantity: existingTask.quantity,
          movementType: "DELIVER",
          linkedEntityId: taskId,
          actorId: rbac.auth.userId,
          note: `OTP-verified delivery to shelter ${existingTask.shelterId} for request ${existingTask.requestId}`,
          timestamp: nowIso
        };

        const verifiedAuditEvent = buildAuditEvent({
          orgScope: orgId,
          actorId: rbac.auth.userId,
          action: "DELIVERY_OTP_VERIFIED",
          entityType: "PickupTask",
          entityId: taskId,
          metadata: {
            shelterId: existingTask.shelterId,
            centreId: existingTask.centreId,
            volunteerId: rbac.auth.userId,
            quantity: existingTask.quantity,
            deliveredAt: nowIso
          },
          requestId: reqId,
          createdAt: nowIso
        });

        const failedAuditEvent = buildAuditEvent({
          orgScope: orgId,
          actorId: rbac.auth.userId,
          action: "DELIVERY_OTP_FAILED",
          entityType: "DeliveryVerification",
          entityId: taskId,
          metadata: {
            shelterId: existingTask.shelterId,
            volunteerId: rbac.auth.userId
          },
          requestId: reqId,
          createdAt: nowIso
        });

        const idempotency = buildIdempotencyRecord({
          actorId: rbac.auth.userId,
          orgScope: orgId,
          operation: `VERIFY_DELIVERY#${taskId}`,
          idempotencyKey,
          requestHash: computeRequestHash({ taskId, candidateOtpHash }),
          statusCode: 200,
          responseBody: null,
          nowMs: now.getTime()
        });

        const result =
          await deps.deliveryVerificationRepo.verifyOtpAndDeliverAtomic({
            organisationId: orgId,
            taskId,
            expectedVolunteerId: rbac.auth.userId,
            actorId: rbac.auth.userId,
            candidateOtpHash,
            timingSafeMatch: timingSafeMatchHex,
            nowIso,
            movement,
            verifiedAuditEvent,
            failedAuditEvent,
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
            request: result.request,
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
