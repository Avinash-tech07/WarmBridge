import { Router } from "express";
import type { DonationCategory, InventoryBalanceRecord } from "../../domain/types.js";
import { paginateItems, parsePaginationQuery } from "../../lib/pagination.js";
import { requireAuth } from "../../middleware/auth.js";
import { AppError } from "../../middleware/errorHandler.js";
import { requireMembership, type RbacRequest } from "../../middleware/rbac.js";
import type {
  CentreRepository,
  InventoryRepository,
  MembershipRepository,
  OrganisationRepository
} from "../../repositories/contracts.js";
import type { AccessTokenVerifier } from "../auth/cognito.js";
import {
  assertInventoryInvariant,
  createEmptyInventoryBalance
} from "../donations/inventoryLedger.js";

function parseOptionalCategory(value: unknown): DonationCategory | undefined {
  if (value === undefined || value === "") return undefined;
  if (value !== "blankets") {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Only the 'blankets' category is supported in WarmBridge MVP."
    );
  }
  return "blankets";
}

function resolveAuthorisedCentreFilter(
  rbac: RbacRequest,
  rawCentreId: unknown
): string | undefined {
  const queryCentreId =
    typeof rawCentreId === "string" && rawCentreId.trim()
      ? rawCentreId.trim()
      : undefined;

  if (!rbac.orgContext) {
    throw new AppError(403, "FORBIDDEN", "Organisation context required.");
  }

  if (rbac.orgContext.membership.role === "CENTRE_MANAGER") {
    if (
      queryCentreId &&
      queryCentreId !== rbac.orgContext.membership.scopeId
    ) {
      throw new AppError(
        403,
        "FORBIDDEN",
        "Centre managers may only access inventory for their assigned centre."
      );
    }
    return rbac.orgContext.membership.scopeId;
  }

  return queryCentreId;
}

export function createInventoryRouter(deps: {
  verifier: AccessTokenVerifier;
  inventoryRepo: InventoryRepository;
  centreRepo: CentreRepository;
  membershipRepo: MembershipRepository;
  organisationRepo: OrganisationRepository;
}): Router {
  const router = Router();

  // 1. Inventory balances (NGO_ADMIN across org, or assigned CENTRE_MANAGER).
  router.get(
    "/inventory",
    requireAuth(deps.verifier),
    requireMembership({
      membershipRepo: deps.membershipRepo,
      organisationRepo: deps.organisationRepo,
      allowedRoles: ["NGO_ADMIN", "CENTRE_MANAGER"]
    }),
    async (req, res, next) => {
      try {
        const rbac = req as RbacRequest;
        if (!rbac.orgContext) {
          throw new AppError(403, "FORBIDDEN", "Organisation access denied.");
        }

        const orgId = rbac.orgContext.organisation.organisationId;
        const category = parseOptionalCategory(req.query.category) ?? "blankets";
        const effectiveCentreId = resolveAuthorisedCentreFilter(
          rbac,
          req.query.centreId
        );

        const centres = await deps.centreRepo.listByOrganisation(orgId);
        const centreById = new Map(centres.map((c) => [c.centreId, c]));

        if (effectiveCentreId && !centreById.has(effectiveCentreId)) {
          throw new AppError(
            404,
            "NOT_FOUND",
            "Collection centre not found for this organisation."
          );
        }

        const storedBalances = await deps.inventoryRepo.listBalances(orgId, {
          centreId: effectiveCentreId,
          category
        });
        const storedByCentre = new Map(
          storedBalances.map((b) => [b.centreId, b])
        );

        const targetCentres = effectiveCentreId
          ? [centreById.get(effectiveCentreId)!]
          : centres;

        const items: InventoryBalanceRecord[] = targetCentres.map((centre) => {
          const existing = storedByCentre.get(centre.centreId);
          const item = existing
            ? { ...existing, centreName: existing.centreName ?? centre.name }
            : createEmptyInventoryBalance(
                orgId,
                centre.centreId,
                category,
                centre.updatedAt,
                centre.name
              );
          assertInventoryInvariant(item);
          return item;
        });

        res.status(200).json({ data: { items } });
      } catch (error) {
        next(error);
      }
    }
  );

  // 2. Auditable inventory movement history.
  router.get(
    "/inventory/movements",
    requireAuth(deps.verifier),
    requireMembership({
      membershipRepo: deps.membershipRepo,
      organisationRepo: deps.organisationRepo,
      allowedRoles: ["NGO_ADMIN", "CENTRE_MANAGER"]
    }),
    async (req, res, next) => {
      try {
        const rbac = req as RbacRequest;
        if (!rbac.orgContext) {
          throw new AppError(403, "FORBIDDEN", "Organisation access denied.");
        }

        const orgId = rbac.orgContext.organisation.organisationId;
        const pagination = parsePaginationQuery(req.query);
        const category = parseOptionalCategory(req.query.category);
        const effectiveCentreId = resolveAuthorisedCentreFilter(
          rbac,
          req.query.centreId
        );

        if (effectiveCentreId) {
          const centre = await deps.centreRepo.getById(
            orgId,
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

        const items = await deps.inventoryRepo.listMovements(orgId, {
          centreId: effectiveCentreId,
          category
        });

        res.status(200).json({ data: paginateItems(items, pagination) });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}
