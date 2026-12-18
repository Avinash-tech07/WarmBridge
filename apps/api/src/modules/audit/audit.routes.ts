import { Router } from "express";
import {
  PLATFORM_ORGANISATION_ID,
  PLATFORM_SCOPE_ID
} from "../../lib/dynamodbKeys.js";
import { paginateItems, parsePaginationQuery } from "../../lib/pagination.js";
import {
  requireAuth,
  type AuthenticatedRequest
} from "../../middleware/auth.js";
import { AppError } from "../../middleware/errorHandler.js";
import type {
  AuditRepository,
  MembershipRepository,
  OrganisationRepository
} from "../../repositories/contracts.js";
import type { AccessTokenVerifier } from "../auth/cognito.js";

const REDACTED_KEY_PATTERN = /(token|secret|otp|password|signature|credential|key_secret)/i;

function sanitizeAuditMetadata(
  metadata: Record<string, unknown> | undefined
): Record<string, unknown> {
  if (!metadata || typeof metadata !== "object") return {};
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(metadata)) {
    if (REDACTED_KEY_PATTERN.test(k)) {
      clean[k] = "[REDACTED]";
    } else {
      clean[k] = v;
    }
  }
  return clean;
}

function parseOptionalFilter(value: unknown, field: string): string | undefined {
  if (value === undefined || value === "") return undefined;
  if (typeof value !== "string") {
    throw new AppError(400, "VALIDATION_ERROR", `${field} filter must be a string.`);
  }
  const trimmed = value.trim();
  if (trimmed.length > 100) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `${field} filter must be <= 100 characters.`
    );
  }
  return trimmed || undefined;
}

export function createAuditRouter(deps: {
  verifier: AccessTokenVerifier;
  auditRepo: AuditRepository;
  membershipRepo: MembershipRepository;
  organisationRepo: OrganisationRepository;
}): Router {
  const router = Router();

  router.get(
    "/audit-events",
    requireAuth(deps.verifier),
    async (req, res, next) => {
      try {
        const auth = (req as AuthenticatedRequest).auth;
        if (!auth) {
          throw new AppError(401, "UNAUTHORIZED", "Authentication required.");
        }

        const pagination = parsePaginationQuery(req.query);
        const actionFilter = parseOptionalFilter(req.query.action, "action");
        const entityTypeFilter = parseOptionalFilter(
          req.query.entityType,
          "entityType"
        );
        const requestedOrgScope = parseOptionalFilter(
          req.query.orgScope,
          "orgScope"
        );
        const headerOrgId = req.header("x-organisation-id")?.trim();

        const superAdmin =
          await deps.membershipRepo.getAuthoritativeMembership({
            organisationId: PLATFORM_ORGANISATION_ID,
            userId: auth.userId,
            role: "SUPER_ADMIN",
            scopeId: PLATFORM_SCOPE_ID
          });
        const isSuperAdmin =
          superAdmin !== null && superAdmin.status === "ACTIVE";

        let targetScope: string;

        if (isSuperAdmin && (!headerOrgId || headerOrgId === PLATFORM_ORGANISATION_ID)) {
          targetScope = requestedOrgScope ?? PLATFORM_ORGANISATION_ID;
        } else {
          if (!headerOrgId || headerOrgId === PLATFORM_ORGANISATION_ID) {
            throw new AppError(
              403,
              "FORBIDDEN",
              "Platform audit logs require SUPER_ADMIN; NGO logs require X-Organisation-Id as NGO_ADMIN."
            );
          }

          if (requestedOrgScope && requestedOrgScope !== headerOrgId) {
            throw new AppError(
              403,
              "FORBIDDEN",
              "NGO Administrators cannot query audit logs outside their active organisation."
            );
          }

          const org = await deps.organisationRepo.getById(headerOrgId);
          if (!org || org.status !== "APPROVED") {
            throw new AppError(
              403,
              "FORBIDDEN",
              "Organisation does not exist or is not approved."
            );
          }

          const ngoAdmin =
            await deps.membershipRepo.getAuthoritativeMembership({
              organisationId: headerOrgId,
              userId: auth.userId,
              role: "NGO_ADMIN",
              scopeId: "ORGANISATION"
            });
          if (!ngoAdmin || ngoAdmin.status !== "ACTIVE") {
            throw new AppError(
              403,
              "FORBIDDEN",
              "Active NGO Admin or Super Admin membership required."
            );
          }
          targetScope = headerOrgId;
        }

        const rawEvents = await deps.auditRepo.listByOrgScope(targetScope);
        const filtered = rawEvents
          .filter((evt) =>
            actionFilter
              ? evt.action.toLowerCase() === actionFilter.toLowerCase()
              : true
          )
          .filter((evt) =>
            entityTypeFilter
              ? evt.entityType.toLowerCase() === entityTypeFilter.toLowerCase()
              : true
          )
          .map((evt) => ({
            eventId: evt.eventId,
            orgScope: evt.orgScope,
            actorId: evt.actorId,
            action: evt.action,
            entityType: evt.entityType,
            entityId: evt.entityId,
            metadata: sanitizeAuditMetadata(evt.metadata),
            requestId: evt.requestId,
            createdAt: evt.createdAt
          }));

        res.status(200).json({ data: paginateItems(filtered, pagination) });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}
