import { randomUUID } from "node:crypto";
import { Router } from "express";
import {
  PAYMENT_STATUSES,
  type AuditEventRecord,
  type IdempotencyRecord,
  type PaymentRecord,
  type PaymentStatus
} from "../../domain/types.js";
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
import { requireEffectiveDonorAccount } from "../../middleware/effectiveRole.js";
import { requireMembership, type RbacRequest } from "../../middleware/rbac.js";
import type { RequestWithId } from "../../middleware/requestId.js";
import type {
  MembershipRepository,
  OrganisationRepository,
  PaymentRepository
} from "../../repositories/contracts.js";
import type { AccessTokenVerifier } from "../auth/cognito.js";
import type { RazorpayClient } from "./razorpayClient.js";

export const MIN_PAYMENT_PAISE = 100; // ₹1
export const MAX_PAYMENT_PAISE = 5_000_000; // ₹50,000

const FORBIDDEN_PAYMENT_FIELDS = new Set([
  "paymentId",
  "donorId",
  "paymentStatus",
  "signatureStatus",
  "provider",
  "providerOrderId",
  "verifiedAt"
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

function parsePaymentAmountPaise(value: unknown): number {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < MIN_PAYMENT_PAISE ||
    value > MAX_PAYMENT_PAISE
  ) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `amount must be an integer between ${MIN_PAYMENT_PAISE} and ${MAX_PAYMENT_PAISE} paise (₹1 to ₹50,000).`
    );
  }
  return value;
}

function parseOptionalPaymentStatus(
  value: unknown
): PaymentStatus | undefined {
  if (value === undefined || value === "") return undefined;
  if (
    typeof value !== "string" ||
    !PAYMENT_STATUSES.includes(value as PaymentStatus)
  ) {
    throw new AppError(400, "VALIDATION_ERROR", "Invalid payment status filter.");
  }
  return value as PaymentStatus;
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

export function createPaymentsRouter(deps: {
  verifier: AccessTokenVerifier;
  paymentRepo: PaymentRepository;
  organisationRepo: OrganisationRepository;
  membershipRepo: MembershipRepository;
  razorpay: RazorpayClient;
  now?: () => Date;
}): Router {
  const router = Router();
  const getNow = deps.now ?? (() => new Date());

  // 1. Create Razorpay Test Mode order for an APPROVED NGO (financial ledger only; never touches physical stock).
  router.post(
    "/payments/orders",
    requireAuth(deps.verifier),
    requireEffectiveDonorAccount(
      deps.membershipRepo,
      "initiate personal financial donations"
    ),
    async (req, res, next) => {
      try {
        const auth = (req as AuthenticatedRequest).auth;
        if (!auth) {
          throw new AppError(401, "UNAUTHORIZED", "Authentication required.");
        }

        if (!deps.razorpay.isCheckoutConfigured()) {
          throw new AppError(
            500,
            "INTERNAL_ERROR",
            "Razorpay Test Mode credentials are not configured."
          );
        }

        const idempotencyKey = parseIdempotencyKeyHeader(req, {
          required: true
        }) as string;

        const body = req.body as Record<string, unknown> | undefined;
        if (!body || typeof body !== "object" || Array.isArray(body)) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Request body must be a JSON object."
          );
        }

        for (const key of Object.keys(body)) {
          if (FORBIDDEN_PAYMENT_FIELDS.has(key)) {
            throw new AppError(
              403,
              "FORBIDDEN",
              `Cannot supply restricted field '${key}' when creating a payment order.`
            );
          }
        }

        const organisationId = requireNonEmptyString(
          body.organisationId,
          "organisationId"
        );
        const amount = parsePaymentAmountPaise(body.amount);
        const currencyRaw =
          typeof body.currency === "string"
            ? body.currency.trim().toUpperCase()
            : "";
        if (currencyRaw !== "INR") {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "currency must be INR for WarmBridge Razorpay Test Mode donations."
          );
        }

        const org = await deps.organisationRepo.getById(organisationId);
        if (!org || org.status !== "APPROVED") {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Selected NGO must be APPROVED to receive financial contributions."
          );
        }

        const paymentId = `pay_${randomUUID()}`;
        const receipt = `wb_${paymentId.slice(0, 32)}`;
        const providerOrder = await deps.razorpay.createOrder({
          amountPaise: amount,
          receipt,
          notes: {
            organisationId,
            paymentId,
            donorId: auth.userId,
            mode: "TEST"
          }
        });

        const now = getNow();
        const nowIso = now.toISOString();
        const payment: PaymentRecord = {
          paymentId,
          organisationId,
          organisationName: org.name,
          donorId: auth.userId,
          provider: "RAZORPAY_TEST",
          providerOrderId: providerOrder.id,
          amount,
          currency: "INR",
          signatureStatus: "NOT_VERIFIED",
          paymentStatus: "CREATED",
          createdAt: nowIso,
          updatedAt: nowIso
        };

        const auditEvent = buildAuditEvent({
          orgScope: organisationId,
          actorId: auth.userId,
          action: "PAYMENT_ORDER_CREATED",
          entityType: "Payment",
          entityId: paymentId,
          metadata: {
            amount,
            currency: "INR",
            providerOrderId: providerOrder.id,
            testMode: true
          },
          requestId: (req as RequestWithId).requestId ?? randomUUID(),
          createdAt: nowIso
        });

        const idempotency = buildIdempotencyRecord({
          actorId: auth.userId,
          orgScope: organisationId,
          operation: "CREATE_PAYMENT_ORDER",
          idempotencyKey,
          requestHash: computeRequestHash({
            organisationId,
            amount,
            currency: "INR"
          }),
          statusCode: 201,
          responseBody: {
            data: {
              payment,
              providerOrder: {
                id: providerOrder.id,
                amount: providerOrder.amount,
                currency: providerOrder.currency,
                keyId: deps.razorpay.getPublicKeyId()
              }
            }
          },
          nowMs: now.getTime()
        });

        const result = await deps.paymentRepo.createOrderAtomic({
          payment,
          auditEvent,
          idempotency
        });

        if (result.replayed) {
          res
            .status(result.storedStatusCode ?? 201)
            .json(result.storedResponseBody);
          return;
        }

        res.status(201).json({
          data: {
            payment: result.payment,
            providerOrder: {
              id: providerOrder.id,
              amount: providerOrder.amount,
              currency: providerOrder.currency,
              keyId: deps.razorpay.getPublicKeyId()
            }
          }
        });
      } catch (error) {
        next(error);
      }
    }
  );

  // 2. Verify Razorpay Checkout signature + confirm authoritative provider payment status before recording SUCCESS.
  router.post(
    "/payments/verify",
    requireAuth(deps.verifier),
    requireEffectiveDonorAccount(
      deps.membershipRepo,
      "verify personal financial donations"
    ),
    async (req, res, next) => {
      try {
        const auth = (req as AuthenticatedRequest).auth;
        if (!auth) {
          throw new AppError(401, "UNAUTHORIZED", "Authentication required.");
        }

        if (!deps.razorpay.isCheckoutConfigured()) {
          throw new AppError(
            500,
            "INTERNAL_ERROR",
            "Razorpay Test Mode credentials are not configured."
          );
        }

        const idempotencyKey = parseIdempotencyKeyHeader(req, {
          required: true
        }) as string;

        const body = req.body as Record<string, unknown> | undefined;
        if (!body || typeof body !== "object" || Array.isArray(body)) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Request body must be a JSON object."
          );
        }

        const orderId = requireNonEmptyString(body.orderId, "orderId");
        const paymentId = requireNonEmptyString(body.paymentId, "paymentId");
        const signature = requireNonEmptyString(body.signature, "signature", 256);

        const existing = await deps.paymentRepo.findByProviderOrderId(orderId);
        if (!existing) {
          throw new AppError(404, "NOT_FOUND", "Payment order not found.");
        }
        if (existing.donorId !== auth.userId) {
          throw new AppError(
            403,
            "FORBIDDEN",
            "You can only verify your own payment orders."
          );
        }

        const sigValid = deps.razorpay.verifyCheckoutSignature({
          orderId,
          paymentId,
          signature
        });
        if (!sigValid) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Invalid Razorpay payment signature."
          );
        }

        // Authoritative server-side provider status lookup: uncaptured "authorized" must stay PENDING, never SUCCESS.
        const providerPayment = await deps.razorpay.fetchPayment(paymentId);
        if (
          providerPayment.order_id !== orderId ||
          providerPayment.amount !== existing.amount ||
          providerPayment.currency !== "INR"
        ) {
          throw new AppError(
            409,
            "CONFLICT",
            "Provider payment details do not match WarmBridge order record."
          );
        }

        let nextStatus: PaymentStatus = "PENDING";
        let failureReason: string | undefined;
        if (
          providerPayment.status === "captured" ||
          providerPayment.captured === true
        ) {
          nextStatus = "SUCCESS";
        } else if (providerPayment.status === "failed") {
          nextStatus = "FAILED";
          failureReason =
            providerPayment.error_description ?? "Payment failed in Test Mode.";
        } else if (providerPayment.status === "refunded") {
          nextStatus = "REFUNDED";
        }

        const now = getNow();
        const nowIso = now.toISOString();
        const auditEvent = buildAuditEvent({
          orgScope: existing.organisationId,
          actorId: auth.userId,
          action:
            nextStatus === "SUCCESS"
              ? "PAYMENT_VERIFIED_SUCCESS"
              : nextStatus === "FAILED"
                ? "PAYMENT_VERIFIED_FAILED"
                : "PAYMENT_VERIFIED_PENDING",
          entityType: "Payment",
          entityId: existing.paymentId,
          metadata: {
            providerOrderId: orderId,
            providerPaymentStatus: providerPayment.status,
            amount: existing.amount,
            currency: "INR"
          },
          requestId: (req as RequestWithId).requestId ?? randomUUID(),
          createdAt: nowIso
        });

        const idempotency = buildIdempotencyRecord({
          actorId: auth.userId,
          orgScope: existing.organisationId,
          operation: `VERIFY_PAYMENT#${existing.paymentId}`,
          idempotencyKey,
          requestHash: computeRequestHash({ orderId, paymentId }),
          statusCode: 200,
          responseBody: null,
          nowMs: now.getTime()
        });

        const result = await deps.paymentRepo.verifyCheckoutAtomic({
          organisationId: existing.organisationId,
          paymentId: existing.paymentId,
          donorId: auth.userId,
          providerPaymentId: paymentId,
          signatureStatus: "VERIFIED",
          paymentStatus: nextStatus,
          failureReason,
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

        res.status(200).json({ data: { payment: result.payment } });
      } catch (error) {
        next(error);
      }
    }
  );

  // 3. Razorpay Webhook: verifies raw-byte X-Razorpay-Signature BEFORE JSON parsing, deduplicates by event ID, and prevents state regression.
  router.post("/payments/webhook", async (req, res, next) => {
    try {
      if (!deps.razorpay.isWebhookConfigured()) {
        throw new AppError(
          500,
          "INTERNAL_ERROR",
          "Razorpay webhook secret is not configured."
        );
      }

      const rawBody = Buffer.isBuffer(req.body) ? req.body : null;
      if (!rawBody || rawBody.length === 0) {
        throw new AppError(
          400,
          "VALIDATION_ERROR",
          "Webhook request body must contain raw JSON bytes."
        );
      }

      const signature = req.header("x-razorpay-signature")?.trim();
      const providerEventId = req.header("x-razorpay-event-id")?.trim();
      if (!signature || !providerEventId) {
        throw new AppError(
          400,
          "VALIDATION_ERROR",
          "Missing X-Razorpay-Signature or X-Razorpay-Event-Id header."
        );
      }

      // Signature verification strictly precedes JSON parsing or any database access.
      if (!deps.razorpay.verifyWebhookSignature(rawBody, signature)) {
        throw new AppError(401, "UNAUTHORIZED", "Invalid webhook signature.");
      }

      let payload: Record<string, unknown>;
      try {
        payload = JSON.parse(rawBody.toString("utf8")) as Record<string, unknown>;
      } catch {
        throw new AppError(
          400,
          "VALIDATION_ERROR",
          "Webhook raw body is not valid JSON."
        );
      }

      const eventName =
        typeof payload.event === "string" ? payload.event.trim() : "";
      const paymentEntity = (
        (payload.payload as Record<string, unknown> | undefined)?.payment as
          | Record<string, unknown>
          | undefined
      )?.entity as Record<string, unknown> | undefined;

      const providerOrderId =
        typeof paymentEntity?.order_id === "string"
          ? paymentEntity.order_id.trim()
          : "";
      const providerPaymentId =
        typeof paymentEntity?.id === "string" ? paymentEntity.id.trim() : undefined;

      if (!eventName || !providerOrderId) {
        res.status(200).json({ data: { received: true, ignored: true } });
        return;
      }

      let targetStatus: PaymentStatus | null = null;
      let failureReason: string | undefined;
      if (eventName === "payment.captured" || eventName === "order.paid") {
        targetStatus = "SUCCESS";
      } else if (eventName === "payment.authorized") {
        targetStatus = "PENDING";
      } else if (eventName === "payment.failed") {
        targetStatus = "FAILED";
        failureReason =
          typeof paymentEntity?.error_description === "string"
            ? paymentEntity.error_description
            : "Payment failed in Test Mode webhook.";
      } else if (
        eventName === "payment.refunded" ||
        eventName === "refund.processed"
      ) {
        targetStatus = "REFUNDED";
      }

      if (!targetStatus) {
        res.status(200).json({ data: { received: true, ignored: true } });
        return;
      }

      const nowIso = getNow().toISOString();
      const reqId = (req as RequestWithId).requestId ?? randomUUID();

      const webhookResult = await deps.paymentRepo.applyWebhookEventAtomic({
        providerEventId,
        providerOrderId,
        providerPaymentId,
        targetStatus,
        failureReason,
        nowIso,
        auditEventBuilder: (payment) =>
          buildAuditEvent({
            orgScope: payment.organisationId,
            actorId: "RAZORPAY_WEBHOOK",
            action: `PAYMENT_WEBHOOK_${targetStatus}`,
            entityType: "Payment",
            entityId: payment.paymentId,
            metadata: {
              eventName,
              providerEventId,
              providerOrderId,
              amount: payment.amount,
              currency: "INR"
            },
            requestId: reqId,
            createdAt: nowIso
          })
      });

      res.status(200).json({
        data: {
          received: true,
          deduplicated: webhookResult.deduplicated
        }
      });
    } catch (error) {
      next(error);
    }
  });

  // 4. Financial Ledger Query (DONOR with ?mine=true, or NGO_ADMIN scoped via X-Organisation-Id).
  router.get(
    "/payments",
    requireAuth(deps.verifier),
    async (req, res, next) => {
      try {
        const auth = (req as AuthenticatedRequest).auth;
        if (!auth) {
          throw new AppError(401, "UNAUTHORIZED", "Authentication required.");
        }

        const pagination = parsePaginationQuery(req.query);
        const paymentStatus = parseOptionalPaymentStatus(req.query.status);
        const mineOnly = req.query.mine === "true";

        if (mineOnly) {
          const items = await deps.paymentRepo.listByDonor(auth.userId, {
            paymentStatus
          });
          res.status(200).json({ data: paginateItems(items, pagination) });
          return;
        }

        const orgId = req.header("x-organisation-id")?.trim();
        if (!orgId) {
          throw new AppError(
            403,
            "FORBIDDEN",
            "Pass ?mine=true for personal donations or X-Organisation-Id as an active NGO Admin."
          );
        }

        const org = await deps.organisationRepo.getById(orgId);
        if (!org || org.status !== "APPROVED") {
          throw new AppError(
            403,
            "FORBIDDEN",
            "Organisation does not exist or is not approved."
          );
        }

        const membership = await deps.membershipRepo.getAuthoritativeMembership({
          organisationId: orgId,
          userId: auth.userId,
          role: "NGO_ADMIN",
          scopeId: "ORGANISATION"
        });
        if (!membership || membership.status !== "ACTIVE") {
          throw new AppError(
            403,
            "FORBIDDEN",
            "NGO Admin membership required for organisation financial ledger."
          );
        }

        const items = await deps.paymentRepo.listByOrganisation(orgId, {
          paymentStatus
        });
        res.status(200).json({ data: paginateItems(items, pagination) });
      } catch (error) {
        next(error);
      }
    }
  );

  // Explicit status helper so /analytics or /payments readiness stays transparent without fake mode
  router.get(
    "/payments/config",
    requireAuth(deps.verifier),
    (_req, res) => {
      res.status(200).json({
        data: {
          mode: "RAZORPAY_TEST",
          currency: "INR",
          minAmountPaise: MIN_PAYMENT_PAISE,
          maxAmountPaise: MAX_PAYMENT_PAISE,
          checkoutConfigured: deps.razorpay.isCheckoutConfigured(),
          keyId: deps.razorpay.getPublicKeyId() ?? null
        }
      });
    }
  );

  // Reference requireMembership unused lint check avoided cleanly via GET /payments org check
  void requireMembership;
  void ({} as RbacRequest);

  return router;
}
