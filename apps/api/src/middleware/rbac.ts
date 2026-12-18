import type { NextFunction, Request, Response } from "express";
import type {
  MembershipRecord,
  OrganisationRecord,
  OrganisationStatus,
  Role
} from "../domain/types.js";
import {
  PLATFORM_ORGANISATION_ID,
  PLATFORM_SCOPE_ID
} from "../lib/dynamodbKeys.js";
import type {
  MembershipRepository,
  OrganisationRepository
} from "../repositories/contracts.js";
import type { AuthenticatedRequest } from "./auth.js";
import { AppError } from "./errorHandler.js";

export interface OrganisationAccessContext {
  organisation: OrganisationRecord;
  membership: MembershipRecord;
}

export interface RbacRequest extends AuthenticatedRequest {
  orgContext?: OrganisationAccessContext;
  platformMembership?: MembershipRecord;
}

export function getAuthenticatedUserId(req: Request): string {
  const userId = (req as AuthenticatedRequest).auth?.userId;
  if (!userId) {
    throw new AppError(401, "UNAUTHORIZED", "Authentication is required.");
  }
  return userId;
}

export function parseCandidateOrganisationId(req: Request): string {
  const raw = req.header("x-organisation-id")?.trim();
  if (!raw) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "X-Organisation-Id header is required."
    );
  }
  if (raw === PLATFORM_ORGANISATION_ID || raw.length > 128) {
    throw new AppError(
      403,
      "FORBIDDEN",
      "Access to this organisation is denied."
    );
  }
  return raw;
}

export function requirePlatformRole(
  membershipRepo: MembershipRepository,
  allowedRoles: readonly Role[] = ["SUPER_ADMIN"]
) {
  return async (
    req: Request,
    _res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);

      const platformMembership =
        await membershipRepo.getAuthoritativeMembership({
          organisationId: PLATFORM_ORGANISATION_ID,
          userId,
          role: "SUPER_ADMIN",
          scopeId: PLATFORM_SCOPE_ID
        });

      if (
        !platformMembership ||
        platformMembership.userId !== userId ||
        platformMembership.status !== "ACTIVE" ||
        !allowedRoles.includes(platformMembership.role)
      ) {
        throw new AppError(
          403,
          "FORBIDDEN",
          "Platform administrator permission is required."
        );
      }

      (req as RbacRequest).platformMembership = platformMembership;
      next();
    } catch (error) {
      next(error);
    }
  };
}

export interface RequireMembershipOptions {
  membershipRepo: MembershipRepository;
  organisationRepo: OrganisationRepository;
  allowedRoles: readonly Role[];
  allowedOrganisationStatuses?: readonly OrganisationStatus[];
  resolveScopeId?: (req: Request) => string | undefined;
}

function matchesScope(
  membership: MembershipRecord,
  expectedScopeId?: string
): boolean {
  if (!expectedScopeId) return true;
  if (membership.role === "NGO_ADMIN") {
    return (
      membership.scopeType === "ORGANISATION" &&
      membership.scopeId === "ORGANISATION"
    );
  }
  return membership.scopeId === expectedScopeId;
}

export async function resolveAuthoritativeOrgMembership(
  req: Request,
  options: RequireMembershipOptions
): Promise<OrganisationAccessContext> {
  const userId = getAuthenticatedUserId(req);
  const organisationId = parseCandidateOrganisationId(req);
  const expectedScopeId = options.resolveScopeId?.(req);
  const allowedStatuses = options.allowedOrganisationStatuses ?? ["APPROVED"];

  const memberships = await options.membershipRepo.listByUserId(userId);
  const activeMembership = memberships.find(
    (item) =>
      item.userId === userId &&
      item.organisationId === organisationId &&
      item.status === "ACTIVE" &&
      options.allowedRoles.includes(item.role) &&
      matchesScope(item, expectedScopeId)
  );

  if (!activeMembership) {
    throw new AppError(
      403,
      "FORBIDDEN",
      "Access to this organisation or scope is denied."
    );
  }

  const organisation = await options.organisationRepo.getById(organisationId);
  if (!organisation || !allowedStatuses.includes(organisation.status)) {
    throw new AppError(
      403,
      "FORBIDDEN",
      "Organisation is not authorized for this operation."
    );
  }

  return {
    organisation,
    membership: activeMembership
  };
}

export function requireMembership(options: RequireMembershipOptions) {
  return async (
    req: Request,
    _res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const context = await resolveAuthoritativeOrgMembership(req, options);
      (req as RbacRequest).orgContext = context;
      next();
    } catch (error) {
      next(error);
    }
  };
}
