import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { AppError } from "../../middleware/errorHandler.js";
import { requireMembership, type RbacRequest } from "../../middleware/rbac.js";
import type {
  AllocationRepository,
  CentreRepository,
  DonationRepository,
  InventoryRepository,
  MembershipRepository,
  OrganisationRepository,
  PaymentRepository,
  PickupTaskRepository,
  ShelterRepository,
  ShelterRequestRepository
} from "../../repositories/contracts.js";
import type { AccessTokenVerifier } from "../auth/cognito.js";
import { assertInventoryInvariant } from "../donations/inventoryLedger.js";

export function createAnalyticsRouter(deps: {
  verifier: AccessTokenVerifier;
  organisationRepo: OrganisationRepository;
  membershipRepo: MembershipRepository;
  centreRepo: CentreRepository;
  shelterRepo: ShelterRepository;
  donationRepo: DonationRepository;
  inventoryRepo: InventoryRepository;
  shelterRequestRepo: ShelterRequestRepository;
  allocationRepo: AllocationRepository;
  pickupTaskRepo: PickupTaskRepository;
  paymentRepo: PaymentRepository;
}): Router {
  const router = Router();

  router.get(
    "/analytics/overview",
    requireAuth(deps.verifier),
    requireMembership({
      membershipRepo: deps.membershipRepo,
      organisationRepo: deps.organisationRepo,
      allowedRoles: ["NGO_ADMIN", "CENTRE_MANAGER", "SHELTER_MANAGER"]
    }),
    async (req, res, next) => {
      try {
        const rbac = req as RbacRequest;
        if (!rbac.orgContext) {
          throw new AppError(403, "FORBIDDEN", "Organisation context required.");
        }

        const orgId = rbac.orgContext.organisation.organisationId;
        const role = rbac.orgContext.membership.role;
        const assignedScopeId = rbac.orgContext.membership.scopeId;

        const queryCentreId =
          typeof req.query.centreId === "string"
            ? req.query.centreId.trim() || undefined
            : undefined;
        const queryShelterId =
          typeof req.query.shelterId === "string"
            ? req.query.shelterId.trim() || undefined
            : undefined;

        if (role === "CENTRE_MANAGER") {
          if (queryShelterId) {
            throw new AppError(
              403,
              "FORBIDDEN",
              "Collection centre managers cannot query shelter-scoped analytics."
            );
          }
          if (queryCentreId && queryCentreId !== assignedScopeId) {
            throw new AppError(
              403,
              "FORBIDDEN",
              "Collection centre managers may only view analytics for their assigned centre."
            );
          }

          const [donations, balances, pickups] = await Promise.all([
            deps.donationRepo.listByOrganisation(orgId, {
              centreId: assignedScopeId
            }),
            deps.inventoryRepo.listBalances(orgId, {
              centreId: assignedScopeId
            }),
            deps.pickupTaskRepo.listByOrganisation(orgId, {
              centreId: assignedScopeId
            })
          ]);

          for (const b of balances) assertInventoryInvariant(b);

          res.status(200).json({
            data: {
              scope: "CENTRE",
              organisationId: orgId,
              centreId: assignedScopeId,
              counts: {
                donations: {
                  totalRecords: donations.length,
                  pledgedCount: donations.filter((d) => d.status === "PLEDGED")
                    .length,
                  pledgedBlankets: donations
                    .filter((d) => d.status === "PLEDGED")
                    .reduce((s, d) => s + d.pledgedQty, 0),
                  acceptedBlankets: donations.reduce(
                    (s, d) => s + (d.acceptedQty ?? 0),
                    0
                  ),
                  rejectedBlankets: donations.reduce(
                    (s, d) => s + (d.rejectedQty ?? 0),
                    0
                  )
                },
                inventory: {
                  available: balances.reduce((s, b) => s + b.available, 0),
                  reserved: balances.reduce((s, b) => s + b.reserved, 0),
                  inTransit: balances.reduce((s, b) => s + b.inTransit, 0),
                  delivered: balances.reduce((s, b) => s + b.delivered, 0),
                  writtenOff: balances.reduce((s, b) => s + b.writtenOff, 0),
                  acceptedTotal: balances.reduce((s, b) => s + b.acceptedTotal, 0)
                },
                pickups: {
                  available: pickups.filter((p) => p.status === "AVAILABLE")
                    .length,
                  claimed: pickups.filter((p) => p.status === "CLAIMED").length,
                  inTransit: pickups.filter((p) => p.status === "IN_TRANSIT")
                    .length,
                  delivered: pickups.filter((p) => p.status === "DELIVERED")
                    .length,
                  cancelled: pickups.filter((p) => p.status === "CANCELLED")
                    .length
                }
              }
            }
          });
          return;
        }

        if (role === "SHELTER_MANAGER") {
          if (queryCentreId) {
            throw new AppError(
              403,
              "FORBIDDEN",
              "Shelter managers cannot query collection-centre analytics."
            );
          }
          if (queryShelterId && queryShelterId !== assignedScopeId) {
            throw new AppError(
              403,
              "FORBIDDEN",
              "Shelter managers may only view analytics for their assigned shelter."
            );
          }

          const [requests, pickups] = await Promise.all([
            deps.shelterRequestRepo.listByOrganisation(orgId, {
              shelterId: assignedScopeId
            }),
            deps.pickupTaskRepo.listByOrganisation(orgId, {
              shelterId: assignedScopeId
            })
          ]);

          res.status(200).json({
            data: {
              scope: "SHELTER",
              organisationId: orgId,
              shelterId: assignedScopeId,
              counts: {
                requests: {
                  total: requests.length,
                  submitted: requests.filter((r) => r.status === "SUBMITTED")
                    .length,
                  approved: requests.filter(
                    (r) =>
                      r.status === "APPROVED" ||
                      r.status === "PARTIALLY_APPROVED"
                  ).length,
                  fulfilled: requests.filter((r) => r.status === "FULFILLED")
                    .length,
                  rejected: requests.filter((r) => r.status === "REJECTED")
                    .length,
                  cancelled: requests.filter((r) => r.status === "CANCELLED")
                    .length,
                  requestedBlankets: requests.reduce(
                    (s, r) => s + r.requestedQty,
                    0
                  ),
                  approvedBlankets: requests.reduce(
                    (s, r) => s + r.approvedQty,
                    0
                  ),
                  allocatedBlankets: requests.reduce(
                    (s, r) => s + r.allocatedQty,
                    0
                  ),
                  fulfilledBlankets: requests.reduce(
                    (s, r) => s + r.fulfilledQty,
                    0
                  )
                },
                pickups: {
                  available: pickups.filter((p) => p.status === "AVAILABLE")
                    .length,
                  claimed: pickups.filter((p) => p.status === "CLAIMED").length,
                  inTransit: pickups.filter((p) => p.status === "IN_TRANSIT")
                    .length,
                  delivered: pickups.filter((p) => p.status === "DELIVERED")
                    .length
                }
              }
            }
          });
          return;
        }

        // NGO_ADMIN full organisation (or validated optional ?centreId / ?shelterId filter)
        const [
          centres,
          shelters,
          memberships,
          donations,
          balances,
          requests,
          allocations,
          pickups,
          payments
        ] = await Promise.all([
          deps.centreRepo.listByOrganisation(orgId),
          deps.shelterRepo.listByOrganisation(orgId),
          deps.membershipRepo.listByOrganisation(orgId),
          deps.donationRepo.listByOrganisation(orgId, {
            centreId: queryCentreId
          }),
          deps.inventoryRepo.listBalances(orgId, {
            centreId: queryCentreId
          }),
          deps.shelterRequestRepo.listByOrganisation(orgId, {
            shelterId: queryShelterId
          }),
          deps.allocationRepo.listByOrganisation(orgId, {
            centreId: queryCentreId
          }),
          deps.pickupTaskRepo.listByOrganisation(orgId, {
            centreId: queryCentreId,
            shelterId: queryShelterId
          }),
          deps.paymentRepo.listByOrganisation(orgId)
        ]);

        for (const b of balances) assertInventoryInvariant(b);

        const activeVolunteers = memberships.filter(
          (m) => m.role === "VOLUNTEER" && m.status === "ACTIVE"
        ).length;

        const succeededPayments = payments.filter(
          (p) => p.paymentStatus === "SUCCESS"
        );
        const pendingPayments = payments.filter(
          (p) => p.paymentStatus === "CREATED" || p.paymentStatus === "PENDING"
        );
        const failedPayments = payments.filter(
          (p) => p.paymentStatus === "FAILED"
        );

        res.status(200).json({
          data: {
            scope: "ORGANISATION",
            organisationId: orgId,
            counts: {
              facilities: {
                activeCentres: centres.filter((c) => c.status === "ACTIVE")
                  .length,
                activeShelters: shelters.filter((s) => s.status === "ACTIVE")
                  .length,
                activeVolunteers
              },
              donations: {
                totalRecords: donations.length,
                pledgedCount: donations.filter((d) => d.status === "PLEDGED")
                  .length,
                pledgedBlankets: donations
                  .filter((d) => d.status === "PLEDGED")
                  .reduce((s, d) => s + d.pledgedQty, 0),
                acceptedBlankets: donations.reduce(
                  (s, d) => s + (d.acceptedQty ?? 0),
                  0
                ),
                rejectedBlankets: donations.reduce(
                  (s, d) => s + (d.rejectedQty ?? 0),
                  0
                )
              },
              inventory: {
                available: balances.reduce((s, b) => s + b.available, 0),
                reserved: balances.reduce((s, b) => s + b.reserved, 0),
                inTransit: balances.reduce((s, b) => s + b.inTransit, 0),
                delivered: balances.reduce((s, b) => s + b.delivered, 0),
                writtenOff: balances.reduce((s, b) => s + b.writtenOff, 0),
                acceptedTotal: balances.reduce((s, b) => s + b.acceptedTotal, 0)
              },
              requests: {
                total: requests.length,
                submitted: requests.filter((r) => r.status === "SUBMITTED")
                  .length,
                approved: requests.filter(
                  (r) =>
                    r.status === "APPROVED" ||
                    r.status === "PARTIALLY_APPROVED"
                ).length,
                fulfilled: requests.filter((r) => r.status === "FULFILLED")
                  .length,
                requestedBlankets: requests.reduce(
                  (s, r) => s + r.requestedQty,
                  0
                ),
                approvedBlankets: requests.reduce(
                  (s, r) => s + r.approvedQty,
                  0
                ),
                allocatedBlankets: requests.reduce(
                  (s, r) => s + r.allocatedQty,
                  0
                ),
                fulfilledBlankets: requests.reduce(
                  (s, r) => s + r.fulfilledQty,
                  0
                )
              },
              allocations: {
                total: allocations.length,
                reserved: allocations.filter((a) => a.status === "RESERVED")
                  .length,
                inProgress: allocations.filter(
                  (a) => a.status === "PICKUP_IN_PROGRESS"
                ).length,
                delivered: allocations.filter((a) => a.status === "DELIVERED")
                  .length,
                cancelled: allocations.filter((a) => a.status === "CANCELLED")
                  .length
              },
              pickups: {
                available: pickups.filter((p) => p.status === "AVAILABLE")
                  .length,
                claimed: pickups.filter((p) => p.status === "CLAIMED").length,
                inTransit: pickups.filter((p) => p.status === "IN_TRANSIT")
                  .length,
                delivered: pickups.filter((p) => p.status === "DELIVERED")
                  .length,
                cancelled: pickups.filter((p) => p.status === "CANCELLED")
                  .length
              },
              payments: {
                currency: "INR",
                mode: "RAZORPAY_TEST",
                totalRecords: payments.length,
                succeededCount: succeededPayments.length,
                succeededPaise: succeededPayments.reduce(
                  (s, p) => s + p.amount,
                  0
                ),
                pendingCount: pendingPayments.length,
                pendingPaise: pendingPayments.reduce((s, p) => s + p.amount, 0),
                failedCount: failedPayments.length,
                failedPaise: failedPayments.reduce((s, p) => s + p.amount, 0)
              }
            }
          }
        });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}
