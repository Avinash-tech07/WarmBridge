import { Router } from "express";
import type { ApiRepositories } from "../repositories/contracts.js";
import { createAuthRouter } from "./auth/auth.routes.js";
import type { AuthDependencies } from "./auth/cognito.js";
import { createAllocationsRouter } from "./allocations/allocations.routes.js";
import { createAnalyticsRouter } from "./analytics/analytics.routes.js";
import { createAuditRouter } from "./audit/audit.routes.js";
import { createDeliveriesRouter } from "./deliveries/deliveries.routes.js";
import { createDonationsRouter } from "./donations/donations.routes.js";
import { healthRouter } from "./health/health.routes.js";
import { createInventoryRouter } from "./inventory/inventory.routes.js";
import type { GeoPlacesProvider } from "./locations/geoPlacesProvider.js";
import { createLocationsRouter } from "./locations/locations.routes.js";
import { createPaymentsRouter } from "./payments/payments.routes.js";
import type { RazorpayClient } from "./payments/razorpayClient.js";
import { createPickupsRouter } from "./pickups/pickups.routes.js";
import { createProfileRouter } from "./profile/profile.routes.js";
import { createShelterRequestsRouter } from "./requests/shelterRequests.routes.js";
import { createMembershipsRouter } from "./memberships/memberships.routes.js";
import { createOrganisationsRouter } from "./organisations/organisations.routes.js";
import type { ObjectStorageAdapter } from "./uploads/s3Storage.js";
import { createUploadsRouter } from "./uploads/uploads.routes.js";
import { createVolunteersRouter } from "./volunteers/volunteers.routes.js";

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
  storage: ObjectStorageAdapter;
  razorpay: RazorpayClient;
  geoProvider: GeoPlacesProvider;
  inviteHmacSecret?: string;
  otpHmacSecret?: string;
  now?: () => Date;
}): Router {
  const placeProofSecret = deps.otpHmacSecret || deps.inviteHmacSecret;
  const router = Router();
  router.use(healthRouter);
  router.use(
    createAuthRouter({
      verifier: deps.auth.verifier,
      profileFetcher: deps.auth.profileFetcher,
      userRepo: deps.repositories.users,
      storage: deps.storage
    })
  );
  router.use(
    createProfileRouter({
      verifier: deps.auth.verifier,
      profileFetcher: deps.auth.profileFetcher,
      userRepo: deps.repositories.users,
      uploadsRepo: deps.repositories.uploads,
      storage: deps.storage,
      placeProofSecret,
      now: deps.now
    })
  );
  router.use(
    createLocationsRouter({
      verifier: deps.auth.verifier,
      geoProvider: deps.geoProvider,
      placeProofSecret,
      now: deps.now
    })
  );
  router.use(
    createUploadsRouter({
      verifier: deps.auth.verifier,
      uploadsRepo: deps.repositories.uploads,
      membershipRepo: deps.repositories.memberships,
      storage: deps.storage
    })
  );
  router.use(
    createOrganisationsRouter({
      placeProofSecret,
      verifier: deps.auth.verifier,
      organisationsRepo: deps.repositories.organisations,
      membershipRepo: deps.repositories.memberships,
      uploadsRepo: deps.repositories.uploads,
      centresRepo: deps.repositories.centres,
      sheltersRepo: deps.repositories.shelters,
      idempotencyRepo: deps.repositories.idempotency,
      storage: deps.storage
    })
  );
  router.use(
    createMembershipsRouter({
      verifier: deps.auth.verifier,
      profileFetcher: deps.auth.profileFetcher,
      membershipRepo: deps.repositories.memberships,
      organisationRepo: deps.repositories.organisations,
      invitationRepo: deps.repositories.invitations,
      centreRepo: deps.repositories.centres,
      shelterRepo: deps.repositories.shelters,
      inviteHmacSecret: deps.inviteHmacSecret
    })
  );
  router.use(
    createVolunteersRouter({
      verifier: deps.auth.verifier,
      volunteerAppsRepo: deps.repositories.volunteerApplications,
      membershipRepo: deps.repositories.memberships,
      organisationRepo: deps.repositories.organisations
    })
  );
  router.use(
    createDonationsRouter({
      verifier: deps.auth.verifier,
      donationsRepo: deps.repositories.donations,
      organisationRepo: deps.repositories.organisations,
      centreRepo: deps.repositories.centres,
      membershipRepo: deps.repositories.memberships
    })
  );
  router.use(
    createInventoryRouter({
      verifier: deps.auth.verifier,
      inventoryRepo: deps.repositories.inventory,
      centreRepo: deps.repositories.centres,
      membershipRepo: deps.repositories.memberships,
      organisationRepo: deps.repositories.organisations
    })
  );
  router.use(
    createShelterRequestsRouter({
      verifier: deps.auth.verifier,
      shelterRequestRepo: deps.repositories.shelterRequests,
      allocationRepo: deps.repositories.allocations,
      shelterRepo: deps.repositories.shelters,
      organisationRepo: deps.repositories.organisations,
      membershipRepo: deps.repositories.memberships
    })
  );
  router.use(
    createAllocationsRouter({
      verifier: deps.auth.verifier,
      shelterRequestRepo: deps.repositories.shelterRequests,
      allocationRepo: deps.repositories.allocations,
      pickupTaskRepo: deps.repositories.pickupTasks,
      inventoryRepo: deps.repositories.inventory,
      centreRepo: deps.repositories.centres,
      shelterRepo: deps.repositories.shelters,
      organisationRepo: deps.repositories.organisations,
      membershipRepo: deps.repositories.memberships
    })
  );
  router.use(
    createPickupsRouter({
      centres:deps.repositories.centres, shelters:deps.repositories.shelters,
      verifier: deps.auth.verifier,
      pickupTaskRepo: deps.repositories.pickupTasks,
      organisationRepo: deps.repositories.organisations,
      membershipRepo: deps.repositories.memberships,
      now: deps.now
    })
  );
  router.use(
    createDeliveriesRouter({
      verifier: deps.auth.verifier,
      pickupTaskRepo: deps.repositories.pickupTasks,
      deliveryVerificationRepo: deps.repositories.deliveryVerifications,
      organisationRepo: deps.repositories.organisations,
      membershipRepo: deps.repositories.memberships,
      otpHmacSecret: deps.otpHmacSecret,
      now: deps.now
    })
  );
  router.use(
    createAnalyticsRouter({
      verifier: deps.auth.verifier,
      organisationRepo: deps.repositories.organisations,
      membershipRepo: deps.repositories.memberships,
      centreRepo: deps.repositories.centres,
      shelterRepo: deps.repositories.shelters,
      donationRepo: deps.repositories.donations,
      inventoryRepo: deps.repositories.inventory,
      shelterRequestRepo: deps.repositories.shelterRequests,
      allocationRepo: deps.repositories.allocations,
      pickupTaskRepo: deps.repositories.pickupTasks,
      paymentRepo: deps.repositories.payments
    })
  );
  router.use(
    createAuditRouter({
      verifier: deps.auth.verifier,
      auditRepo: deps.repositories.audits,
      membershipRepo: deps.repositories.memberships,
      organisationRepo: deps.repositories.organisations
    })
  );
  router.use(
    createPaymentsRouter({
      verifier: deps.auth.verifier,
      paymentRepo: deps.repositories.payments,
      organisationRepo: deps.repositories.organisations,
      membershipRepo: deps.repositories.memberships,
      razorpay: deps.razorpay,
      now: deps.now
    })
  );
  return router;
}
