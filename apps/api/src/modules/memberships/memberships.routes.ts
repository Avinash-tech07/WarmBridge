import { Router } from "express";
import type { MembershipRecord } from "../../domain/types.js";
import {
  requireAuth,
  type AuthenticatedRequest
} from "../../middleware/auth.js";
import { AppError } from "../../middleware/errorHandler.js";
import type { MembershipRepository } from "../../repositories/contracts.js";
import type { AccessTokenVerifier } from "../auth/cognito.js";

function toMembershipSummary(record: MembershipRecord) {
  return {
    membershipId: record.membershipId,
    organisationId: record.organisationId,
    userId: record.userId,
    role: record.role,
    scopeType: record.scopeType,
    scopeId: record.scopeId,
    status: record.status,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt
  };
}

export function createMembershipsRouter(deps: {
  verifier: AccessTokenVerifier;
  membershipRepo: MembershipRepository;
}): Router {
  const router = Router();

  router.get(
    "/me/memberships",
    requireAuth(deps.verifier),
    async (req, res, next) => {
      try {
        const auth = (req as AuthenticatedRequest).auth;
        if (!auth) {
          throw new AppError(
            401,
            "UNAUTHORIZED",
            "Authentication is required."
          );
        }

        const records = await deps.membershipRepo.listByUserId(auth.userId);
        const items = records
          .filter(
            (record) =>
              record.userId === auth.userId && record.status === "ACTIVE"
          )
          .sort((a, b) =>
            `${a.organisationId}#${a.role}#${a.scopeId}`.localeCompare(
              `${b.organisationId}#${b.role}#${b.scopeId}`
            )
          )
          .map(toMembershipSummary);

        res.status(200).json({
          data: {
            items
          }
        });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}
