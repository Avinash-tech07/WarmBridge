import { Router } from "express";
import type { ApiRepositories } from "../repositories/contracts.js";
import { createAuthRouter } from "./auth/auth.routes.js";
import type { AuthDependencies } from "./auth/cognito.js";
import { healthRouter } from "./health/health.routes.js";
import { createMembershipsRouter } from "./memberships/memberships.routes.js";

/**
 * Modular monolith router registry.
 * Planned domain modules per docs/ARCHITECTURE.md:
 * auth, users, organisations, memberships, invitations, centres, shelters,
 * donations, payments, inventory, requests, allocations, pickups, deliveries,
 * audit, uploads, analytics.
 */
export function createApiRouter(deps: {
  auth: AuthDependencies;
  repositories: ApiRepositories;
}): Router {
  const router = Router();
  router.use(healthRouter);
  router.use(
    createAuthRouter({
      verifier: deps.auth.verifier,
      profileFetcher: deps.auth.profileFetcher,
      userRepo: deps.repositories.users
    })
  );
  router.use(
    createMembershipsRouter({
      verifier: deps.auth.verifier,
      membershipRepo: deps.repositories.memberships
    })
  );
  return router;
}
