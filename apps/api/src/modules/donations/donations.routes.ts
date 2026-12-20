import {requireNearby} from "../realtime/geo.js";
import { randomUUID } from "node:crypto";
import { Router } from "express";
import {
  DONATION_STATUSES,
  type AuditEventRecord,
  type DonationCategory,
  type DonationRecord,
  type DonationStatus,
  type IdempotencyRecord,
  type InventoryMovementRecord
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
import {
  requireMembership,
  resolveAuthoritativeOrgMembership,
  type RbacRequest
} from "../../middleware/rbac.js";
import type { RequestWithId } from "../../middleware/requestId.js";
import type {
  CentreRepository,
  DonationRepository,
  MembershipRepository,
  OrganisationRepository
} from "../../repositories/contracts.js";
import type { AccessTokenVerifier } from "../auth/cognito.js";
import {
  assertInventoryInvariant,
  requirePositiveQuantity,
  resolveInspectionOutcome
} from "./inventoryLedger.js";

const FORBIDDEN_PLEDGE_OVERRIDE_FIELDS = new Set([
  "donorId",
  "status",
  "source",
  "receivedQty",
  "acceptedQty",
  "rejectedQty",
  "inspectedBy",
  "inspectedAt",
  "cancelledAt"
]);

const FORBIDDEN_WALKIN_FIELDS = new Set([
  "donorId",
  "donorName",
  "donorEmail",
  "donorPhone",
  "donorContact",
  "pledgedQty",
  "status",
  "source",
  "inspectedBy",
  "inspectedAt"
]);

const FORBIDDEN_INSPECT_FIELDS = new Set([
  "donorId",
  "organisationId",
  "centreId",
  "status",
  "source",
  "pledgedQty",
  "inspectedBy",
  "inspectedAt"
]);

function requireNonEmptyString(
  value: unknown,
  fieldName: string,
  maxLen = 128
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

function optionalNote(
  value: unknown,
  fieldName: string,
  maxLen = 240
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

function requireBlanketsCategory(value: unknown): DonationCategory {
  if (value !== "blankets") {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Only the 'blankets' category is supported in WarmBridge MVP."
    );
  }
  return "blankets";
}

function parseOptionalDonationStatus(value: unknown): DonationStatus | undefined {
  if (value === undefined || value === "") return undefined;
  if (
    typeof value !== "string" ||
    !DONATION_STATUSES.includes(value as DonationStatus)
  ) {
    throw new AppError(400, "VALIDATION_ERROR", "Invalid donation status filter.");
  }
  return value as DonationStatus;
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

export function createDonationsRouter(deps: {
  verifier: AccessTokenVerifier;
  donationsRepo: DonationRepository;
  organisationRepo: OrganisationRepository;
  centreRepo: CentreRepository;
  membershipRepo: MembershipRepository;
}): Router {
  const router = Router();

  // 1. Donor creates physical blanket pledge (zero inventory impact).
  router.post(
    "/donations/pledges",
    requireAuth(deps.verifier),
    requireEffectiveDonorAccount(
      deps.membershipRepo,
      "create personal blanket pledges"
    ),
    async (req, res, next) => {
      try {
        const auth = (req as AuthenticatedRequest).auth;
        if (!auth) {
          throw new AppError(401, "UNAUTHORIZED", "Authentication required.");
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
          if (FORBIDDEN_PLEDGE_OVERRIDE_FIELDS.has(key)) {
            throw new AppError(
              403,
              "FORBIDDEN",
              `Cannot supply restricted field '${key}' when creating a pledge.`
            );
          }
        }

        const organisationId = requireNonEmptyString(
          body.organisationId,
          "organisationId"
        );
        const centreId = requireNonEmptyString(body.centreId, "centreId");
        const category = requireBlanketsCategory(body.category);
        const pledgedQty = requirePositiveQuantity(
          body.pledgedQty,
          "pledgedQty"
        );

        const organisation = await deps.organisationRepo.getById(organisationId);
        if (!organisation) {
          throw new AppError(404, "NOT_FOUND", "Organisation not found.");
        }
        if (organisation.status !== "APPROVED") {
          throw new AppError(
            403,
            "FORBIDDEN",
            "Donations may only target an approved organisation."
          );
        }

        const centre = await deps.centreRepo.getById(organisationId, centreId);
        if (!centre) {
          throw new AppError(
            404,
            "NOT_FOUND",
            "Collection centre not found for the selected organisation."
          );
        }
        if (centre.status !== "ACTIVE") {
          throw new AppError(
            409,
            "CONFLICT",
            "Selected collection centre is not active."
          );
        }

        const nowIso = new Date().toISOString();
        requireNearby(body.origin, centre.location);
        const donationId = randomUUID();
        const donation: DonationRecord = {
          donationId,
          organisationId,
          organisationName: organisation.name,
          centreId,
          centreName: centre.name,
          donorId: auth.userId,
          source: "PLEDGE",
          category,
          pledgedQty,
          status: "PLEDGED",
          createdAt: nowIso,
          updatedAt: nowIso
        };

        const auditEvent = buildAuditEvent({
          orgScope: organisationId,
          actorId: auth.userId,
          action: "DONATION_PLEDGE_CREATED",
          entityType: "Donation",
          entityId: donationId,
          metadata: { centreId, category, pledgedQty },
          requestId: (req as RequestWithId).requestId ?? randomUUID(),
          createdAt: nowIso
        });

        const requestHash = computeRequestHash({
          organisationId,
          centreId,
          category,
          pledgedQty
        });

        const idempotency = buildIdempotencyRecord({
          actorId: auth.userId,
          orgScope: organisationId,
          operation: "CREATE_PLEDGE",
          idempotencyKey,
          requestHash,
          statusCode: 201,
          responseBody: { data: { donation } }
        });

        const result = await deps.donationsRepo.createPledgeAtomic({
          centreUpdatedAt: centre.updatedAt,
          donation,
          auditEvent,
          idempotency
        });

        if (result.replayed) {
          res
            .status(result.storedStatusCode ?? 201)
            .json(result.storedResponseBody);
          return;
        }

        res.status(201).json({ data: { donation: result.donation } });
      } catch (error) {
        next(error);
      }
    }
  );

  // 2. List donations (mine=true for donor, or X-Organisation-Id for NGO_ADMIN / CENTRE_MANAGER).
  router.get(
    "/donations",
    requireAuth(deps.verifier),
    async (req, res, next) => {
      try {
        const auth = (req as AuthenticatedRequest).auth;
        if (!auth) {
          throw new AppError(401, "UNAUTHORIZED", "Authentication required.");
        }

        const pagination = parsePaginationQuery(req.query);
        const status = parseOptionalDonationStatus(req.query.status);
        const queryCentreId =
          typeof req.query.centreId === "string" && req.query.centreId.trim()
            ? req.query.centreId.trim()
            : undefined;

        if (req.query.mine === "true") {
          const items = await deps.donationsRepo.listByDonor(auth.userId, {
            status,
            centreId: queryCentreId
          });
          res.status(200).json({ data: paginateItems(items, pagination) });
          return;
        }

        const orgCtx = await resolveAuthoritativeOrgMembership(req, {
          membershipRepo: deps.membershipRepo,
          organisationRepo: deps.organisationRepo,
          allowedRoles: ["NGO_ADMIN", "CENTRE_MANAGER"]
        });

        let effectiveCentreId = queryCentreId;
        if (orgCtx.membership.role === "CENTRE_MANAGER") {
          if (
            queryCentreId &&
            queryCentreId !== orgCtx.membership.scopeId
          ) {
            throw new AppError(
              403,
              "FORBIDDEN",
              "Centre managers may only access donations for their assigned collection centre."
            );
          }
          effectiveCentreId = orgCtx.membership.scopeId;
        }

        if (effectiveCentreId) {
          const centre = await deps.centreRepo.getById(
            orgCtx.organisation.organisationId,
            effectiveCentreId
          );
          if (!centre) {
            throw new AppError(
              404,
              "NOT_FOUND",
              "Collection centre not found for this organisation."
            );
          }
        }

        const items = await deps.donationsRepo.listByOrganisation(
          orgCtx.organisation.organisationId,
          {
            centreId: effectiveCentreId,
            status
          }
        );

        res.status(200).json({ data: paginateItems(items, pagination) });
      } catch (error) {
        next(error);
      }
    }
  );

  // 3. View single donation detail (owning donor, or NGO_ADMIN / assigned CENTRE_MANAGER).
  router.get(
    "/donations/:donationId",
    requireAuth(deps.verifier),
    async (req, res, next) => {
      try {
        const auth = (req as AuthenticatedRequest).auth;
        if (!auth) {
          throw new AppError(401, "UNAUTHORIZED", "Authentication required.");
        }

        const donationId = requireNonEmptyString(
          req.params.donationId,
          "donationId"
        );

        if (req.header("x-organisation-id")?.trim()) {
          const orgCtx = await resolveAuthoritativeOrgMembership(req, {
            membershipRepo: deps.membershipRepo,
            organisationRepo: deps.organisationRepo,
            allowedRoles: ["NGO_ADMIN", "CENTRE_MANAGER"]
          });
          const donation = await deps.donationsRepo.getById(
            orgCtx.organisation.organisationId,
            donationId
          );
          if (!donation) {
            throw new AppError(404, "NOT_FOUND", "Donation not found.");
          }
          if (
            orgCtx.membership.role === "CENTRE_MANAGER" &&
            donation.centreId !== orgCtx.membership.scopeId
          ) {
            throw new AppError(
              403,
              "FORBIDDEN",
              "Donation does not belong to your assigned collection centre."
            );
          }
          res.status(200).json({ data: { donation } });
          return;
        }

        const owned = await deps.donationsRepo.findOwnedById(
          auth.userId,
          donationId
        );
        if (!owned) {
          throw new AppError(404, "NOT_FOUND", "Donation not found.");
        }
        res.status(200).json({ data: { donation: owned } });
      } catch (error) {
        next(error);
      }
    }
  );

  // 4. Donor cancels own PLEDGED donation before physical receipt (PLEDGED -> CLOSED).
  router.post(
    "/donations/:donationId/cancel",
    requireAuth(deps.verifier),
    requireEffectiveDonorAccount(
      deps.membershipRepo,
      "cancel personal blanket pledges"
    ),
    async (req, res, next) => {
      try {
        const auth = (req as AuthenticatedRequest).auth;
        if (!auth) {
          throw new AppError(401, "UNAUTHORIZED", "Authentication required.");
        }

        const idempotencyKey = parseIdempotencyKeyHeader(req, {
          required: true
        }) as string;
        const donationId = requireNonEmptyString(
          req.params.donationId,
          "donationId"
        );
        const body =
          req.body && typeof req.body === "object" && !Array.isArray(req.body)
            ? (req.body as Record<string, unknown>)
            : {};
        const reason = optionalNote(body.reason, "reason", 240);

        const owned = await deps.donationsRepo.findOwnedById(
          auth.userId,
          donationId
        );
        if (!owned) {
          throw new AppError(404, "NOT_FOUND", "Donation pledge not found.");
        }

        const nowIso = new Date().toISOString();
        const auditEvent = buildAuditEvent({
          orgScope: owned.organisationId,
          actorId: auth.userId,
          action: "DONATION_PLEDGE_CANCELLED",
          entityType: "Donation",
          entityId: donationId,
          metadata: {
            centreId: owned.centreId,
            reason: reason ?? null
          },
          requestId: (req as RequestWithId).requestId ?? randomUUID(),
          createdAt: nowIso
        });

        const requestHash = computeRequestHash({
          donationId,
          reason: reason ?? null
        });
        const idempotency = buildIdempotencyRecord({
          actorId: auth.userId,
          orgScope: owned.organisationId,
          operation: `CANCEL_PLEDGE#${donationId}`,
          idempotencyKey,
          requestHash,
          statusCode: 200,
          responseBody: null
        });

        const result = await deps.donationsRepo.cancelPledgeAtomic({
          organisationId: owned.organisationId,
          donationId,
          donorId: auth.userId,
          cancelledAt: nowIso,
          auditEvent,
          idempotency
        });

        if (result.replayed) {
          res
            .status(result.storedStatusCode ?? 200)
            .json(result.storedResponseBody);
          return;
        }

        res.status(200).json({ data: { donation: result.donation } });
      } catch (error) {
        next(error);
      }
    }
  );

  // 5. Walk-in donation intake & immediate inspection (assigned CENTRE_MANAGER only).
  router.post(
    "/centres/:centreId/donations/walk-in",
    requireAuth(deps.verifier),
    requireMembership({
      membershipRepo: deps.membershipRepo,
      organisationRepo: deps.organisationRepo,
      allowedRoles: ["CENTRE_MANAGER"],
      resolveScopeId: (req) =>
        typeof req.params.centreId === "string"
          ? req.params.centreId.trim()
          : undefined
    }),
    async (req, res, next) => {
      try {
        const rbac = req as RbacRequest;
        if (!rbac.auth || !rbac.orgContext) {
          throw new AppError(403, "FORBIDDEN", "Centre access denied.");
        }

        const idempotencyKey = parseIdempotencyKeyHeader(req, {
          required: true
        }) as string;
        const centreId = requireNonEmptyString(req.params.centreId, "centreId");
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
          if (FORBIDDEN_WALKIN_FIELDS.has(key)) {
            throw new AppError(
              400,
              "VALIDATION_ERROR",
              `Field '${key}' is not permitted on walk-in intake; use optional non-PII donorNote only.`
            );
          }
        }

        const category = requireBlanketsCategory(body.category);
        const outcome = resolveInspectionOutcome({
          receivedQty: body.receivedQty,
          acceptedQty: body.acceptedQty,
          rejectedQty: body.rejectedQty
        });
        const donorNote = optionalNote(body.donorNote, "donorNote", 240);
        const rejectionReason = optionalNote(
          body.rejectionReason,
          "rejectionReason",
          240
        );

        const centre = await deps.centreRepo.getById(orgId, centreId);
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

        const nowIso = new Date().toISOString();
        const donationId = randomUUID();
        const donation: DonationRecord = {
          donationId,
          organisationId: orgId,
          organisationName: rbac.orgContext.organisation.name,
          centreId,
          centreName: centre.name,
          source: "WALK_IN",
          category,
          pledgedQty: outcome.receivedQty,
          receivedQty: outcome.receivedQty,
          acceptedQty: outcome.acceptedQty,
          rejectedQty: outcome.rejectedQty,
          donorNote,
          rejectionReason,
          status: outcome.status,
          inspectedBy: rbac.auth.userId,
          inspectedAt: nowIso,
          createdAt: nowIso,
          updatedAt: nowIso
        };

        const movement: InventoryMovementRecord | null =
          outcome.acceptedQty > 0
            ? {
                movementId: randomUUID(),
                organisationId: orgId,
                centreId,
                category,
                quantity: outcome.acceptedQty,
                movementType: "RECEIVE_ACCEPTED",
                linkedEntityId: donationId,
                actorId: rbac.auth.userId,
                note: donorNote,
                timestamp: nowIso
              }
            : null;

        const auditEvent = buildAuditEvent({
          orgScope: orgId,
          actorId: rbac.auth.userId,
          action: "DONATION_WALK_IN_INSPECTED",
          entityType: "Donation",
          entityId: donationId,
          metadata: {
            centreId,
            category,
            receivedQty: outcome.receivedQty,
            acceptedQty: outcome.acceptedQty,
            rejectedQty: outcome.rejectedQty,
            status: outcome.status
          },
          requestId: (req as RequestWithId).requestId ?? randomUUID(),
          createdAt: nowIso
        });

        const requestHash = computeRequestHash({
          centreId,
          category,
          receivedQty: outcome.receivedQty,
          acceptedQty: outcome.acceptedQty,
          rejectedQty: outcome.rejectedQty,
          donorNote: donorNote ?? null,
          rejectionReason: rejectionReason ?? null
        });
        const idempotency = buildIdempotencyRecord({
          actorId: rbac.auth.userId,
          orgScope: orgId,
          operation: `WALKIN#${centreId}`,
          idempotencyKey,
          requestHash,
          statusCode: 201,
          responseBody: null
        });

        const result = await deps.donationsRepo.createWalkInAtomic({
          donation,
          acceptedQty: outcome.acceptedQty,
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
            donation: result.donation,
            balance: result.balance
          }
        });
      } catch (error) {
        next(error);
      }
    }
  );

  // 6. Inspect and physically receive a PLEDGED donation (assigned CENTRE_MANAGER only).
  router.post(
    "/donations/:donationId/inspect-and-receive",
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
          throw new AppError(403, "FORBIDDEN", "Centre access denied.");
        }

        const idempotencyKey = parseIdempotencyKeyHeader(req, {
          required: true
        }) as string;
        const donationId = requireNonEmptyString(
          req.params.donationId,
          "donationId"
        );
        const orgId = rbac.orgContext.organisation.organisationId;
        const expectedCentreId = rbac.orgContext.membership.scopeId;

        const body = req.body as Record<string, unknown> | undefined;
        if (!body || typeof body !== "object" || Array.isArray(body)) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Request body must be a JSON object."
          );
        }

        for (const key of Object.keys(body)) {
          if (FORBIDDEN_INSPECT_FIELDS.has(key)) {
            throw new AppError(
              403,
              "FORBIDDEN",
              `Cannot supply restricted field '${key}' during inspection.`
            );
          }
        }

        const outcome = resolveInspectionOutcome({
          receivedQty: body.receivedQty,
          acceptedQty: body.acceptedQty,
          rejectedQty: body.rejectedQty
        });
        const rejectionReason = optionalNote(
          body.rejectionReason,
          "rejectionReason",
          240
        );
        const inspectionNotes = optionalNote(
          body.inspectionNotes,
          "inspectionNotes",
          500
        );

        const nowIso = new Date().toISOString();
        const movement: InventoryMovementRecord | null =
          outcome.acceptedQty > 0
            ? {
                movementId: randomUUID(),
                organisationId: orgId,
                centreId: expectedCentreId,
                category: "blankets",
                quantity: outcome.acceptedQty,
                movementType: "RECEIVE_ACCEPTED",
                linkedEntityId: donationId,
                actorId: rbac.auth.userId,
                note: inspectionNotes,
                timestamp: nowIso
              }
            : null;

        const auditEvent = buildAuditEvent({
          orgScope: orgId,
          actorId: rbac.auth.userId,
          action: "DONATION_INSPECTED_AND_RECEIVED",
          entityType: "Donation",
          entityId: donationId,
          metadata: {
            centreId: expectedCentreId,
            receivedQty: outcome.receivedQty,
            acceptedQty: outcome.acceptedQty,
            rejectedQty: outcome.rejectedQty,
            status: outcome.status
          },
          requestId: (req as RequestWithId).requestId ?? randomUUID(),
          createdAt: nowIso
        });

        const requestHash = computeRequestHash({
          donationId,
          receivedQty: outcome.receivedQty,
          acceptedQty: outcome.acceptedQty,
          rejectedQty: outcome.rejectedQty,
          rejectionReason: rejectionReason ?? null,
          inspectionNotes: inspectionNotes ?? null
        });
        const idempotency = buildIdempotencyRecord({
          actorId: rbac.auth.userId,
          orgScope: orgId,
          operation: `INSPECT#${donationId}`,
          idempotencyKey,
          requestHash,
          statusCode: 200,
          responseBody: null
        });

        const result = await deps.donationsRepo.inspectAndReceiveAtomic({
          organisationId: orgId,
          donationId,
          expectedCentreId,
          receivedQty: outcome.receivedQty,
          acceptedQty: outcome.acceptedQty,
          rejectedQty: outcome.rejectedQty,
          status: outcome.status,
          rejectionReason,
          inspectionNotes,
          inspectorId: rbac.auth.userId,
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
            donation: result.donation,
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
