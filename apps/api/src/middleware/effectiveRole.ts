import type { NextFunction, Request, Response } from "express";
import type { MembershipRecord, Role } from "../domain/types.js";
import {
  PLATFORM_ORGANISATION_ID,
  PLATFORM_SCOPE_ID
} from "../lib/dynamodbKeys.js";
import type { MembershipRepository } from "../repositories/contracts.js";
import type { AuthenticatedRequest } from "./auth.js";
import { AppError } from "./errorHandler.js";

export const SPECIALIZED_ACCOUNT_ROLES = [
  "SUPER_ADMIN",
  "NGO_ADMIN",
  "CENTRE_MANAGER",
  "SHELTER_MANAGER",
  "VOLUNTEER"
] as const;

export type SpecializedAccountRole = (typeof SPECIALIZED_ACCOUNT_ROLES)[number];
export type EffectiveAccountRole = "DONOR" | SpecializedAccountRole;

const ROLE_PRECEDENCE_ORDER: Record<SpecializedAccountRole, number> = {
  SUPER_ADMIN: 1,
  NGO_ADMIN: 2,
  CENTRE_MANAGER: 3,
  SHELTER_MANAGER: 4,
  VOLUNTEER: 5
};

export interface EffectiveAccountCapabilities {
  effectiveAccountRole: EffectiveAccountRole;
  activeSpecializedRoles: SpecializedAccountRole[];
  isMultiSpecializedRole: boolean;
  hasSpecializedRole: boolean;
  canDonateMoney: boolean;
  canDonateBlankets: boolean;
  canApplyAsVolunteer: boolean;
  canRegisterNgo: boolean;
  canAcceptRoleInvitation: boolean;
}

export function isSpecializedRole(role: Role): role is SpecializedAccountRole {
  return (SPECIALIZED_ACCOUNT_ROLES as readonly string[]).includes(role);
}

/**
 * Computes effective account role & personal-action capabilities from verified
 * membership records. Active specialized memberships override default DONOR
 * permissions without deleting legacy DONOR/APPLICANT membership records.
 * Inactive/pending/invited/suspended/revoked/rejected memberships never grant
 * active specialized privileges or restrict DONOR permissions.
 */
export function resolveEffectiveAccountCapabilities(
  memberships: readonly MembershipRecord[],
  userId?: string
): EffectiveAccountCapabilities {
  const activeSpecialized = new Set<SpecializedAccountRole>();

  for (const m of memberships) {
    if (userId && m.userId !== userId) continue;
    if (m.status !== "ACTIVE") continue;
    if (isSpecializedRole(m.role)) {
      activeSpecialized.add(m.role);
    }
  }

  const activeSpecializedRoles = [...activeSpecialized].sort(
    (a, b) => ROLE_PRECEDENCE_ORDER[a] - ROLE_PRECEDENCE_ORDER[b]
  );
  const hasSpecializedRole = activeSpecializedRoles.length > 0;
  const effectiveAccountRole: EffectiveAccountRole = hasSpecializedRole
    ? activeSpecializedRoles[0]!
    : "DONOR";

  return {
    effectiveAccountRole,
    activeSpecializedRoles,
    isMultiSpecializedRole: activeSpecializedRoles.length > 1,
    hasSpecializedRole,
    canDonateMoney: !hasSpecializedRole,
    canDonateBlankets: !hasSpecializedRole,
    canApplyAsVolunteer: !hasSpecializedRole,
    canRegisterNgo: !hasSpecializedRole,
    canAcceptRoleInvitation: !hasSpecializedRole
  };
}

export async function loadEffectiveAccountCapabilities(
  membershipRepo: MembershipRepository,
  userId: string
): Promise<EffectiveAccountCapabilities> {
  const [memberships, superAdmin] = await Promise.all([
    membershipRepo.listByUserId(userId),
    membershipRepo.getAuthoritativeMembership({
      organisationId: PLATFORM_ORGANISATION_ID,
      userId,
      role: "SUPER_ADMIN",
      scopeId: PLATFORM_SCOPE_ID
    })
  ]);

  const merged = [...memberships];
  if (
    superAdmin &&
    !merged.some((m) => m.membershipId === superAdmin.membershipId)
  ) {
    merged.push(superAdmin);
  }

  return resolveEffectiveAccountCapabilities(merged, userId);
}

export async function assertEffectiveDonorAccount(
  membershipRepo: MembershipRepository,
  userId: string,
  actionDescription: string
): Promise<EffectiveAccountCapabilities> {
  const caps = await loadEffectiveAccountCapabilities(membershipRepo, userId);
  if (caps.hasSpecializedRole) {
    throw new AppError(
      403,
      "FORBIDDEN",
      `Accounts with an active specialized role (${caps.activeSpecializedRoles.join(", ")}) cannot ${actionDescription}.`
    );
  }
  return caps;
}

export function requireEffectiveDonorAccount(
  membershipRepo: MembershipRepository,
  actionDescription: string
) {
  return async (
    req: Request,
    _res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const userId = (req as AuthenticatedRequest).auth?.userId;
      if (!userId) {
        throw new AppError(401, "UNAUTHORIZED", "Authentication is required.");
      }
      await assertEffectiveDonorAccount(
        membershipRepo,
        userId,
        actionDescription
      );
      next();
    } catch (error) {
      next(error);
    }
  };
}
