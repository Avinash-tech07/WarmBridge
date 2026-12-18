import {
  createHmac,
  randomInt,
  randomUUID,
  timingSafeEqual
} from "node:crypto";
import { Router } from "express";
import type {
  AuditEventRecord,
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

  // 1. Assigned volunteer requests one-time 6-digit delivery OTP after handover (IN_TRANSIT only).
  router.post(
    "/deliveries/:taskId/code",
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

        const secret = requireOtpSecret();
        const idempotencyKey = parseIdempotencyKeyHeader(req, {
          required: true
        }) as string;
        const orgId = rbac.orgContext.organisation.organisationId;
        const taskId = requireNonEmptyString(req.params.taskId, "taskId");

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
          action: "DELIVERY_OTP_ISSUED",
          entityType: "DeliveryVerification",
          entityId: taskId,
          metadata: {
            expiresAt
          },
          requestId: (req as RequestWithId).requestId ?? randomUUID(),
          createdAt: nowIso
        });

        const idempotency = buildIdempotencyRecord({
          actorId: rbac.auth.userId,
          orgScope: orgId,
          operation: `ISSUE_DELIVERY_OTP#${taskId}`,
          idempotencyKey,
          requestHash: computeRequestHash({ taskId }),
          statusCode: 200,
          responseBody: null,
          nowMs: now.getTime()
        });

        await deps.deliveryVerificationRepo.issueOtpAtomic({
          organisationId: orgId,
          taskId,
          volunteerId: rbac.auth.userId,
          otpHash,
          nowIso,
          expiresAt,
          cooldownMs: OTP_ISSUE_COOLDOWN_MS,
          auditEvent,
          idempotency
        });

        res.status(200).json({
          data: {
            taskId,
            code,
            expiresAt
          }
        });
      } catch (error) {
        next(error);
      }
    }
  );

  // 2. Assigned Shelter Manager verifies OTP & completes delivery atomically (inTransit -> delivered).
  router.post(
    "/deliveries/:taskId/verify",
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
            quantity: existingTask.quantity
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
            shelterId: existingTask.shelterId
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

        const result = await deps.deliveryVerificationRepo.verifyOtpAndDeliverAtomic({
          organisationId: orgId,
          taskId,
          expectedShelterId: rbac.orgContext.membership.scopeId,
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
