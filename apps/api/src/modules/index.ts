import { Router } from "express";
import { healthRouter } from "./health/health.routes.js";

/**
 * Modular monolith router registry.
 * Planned domain modules per docs/ARCHITECTURE.md:
 * auth, users, organisations, memberships, invitations, centres, shelters,
 * donations, payments, inventory, requests, allocations, pickups, deliveries,
 * audit, uploads, analytics.
 */
export function createApiRouter(): Router {
  const router = Router();
  router.use(healthRouter);
  return router;
}
