import type { MembershipSummary } from "./api-client";

export const SPECIALIZED_ROLES = [
  "SUPER_ADMIN",
  "NGO_ADMIN",
  "CENTRE_MANAGER",
  "SHELTER_MANAGER",
  "VOLUNTEER"
] as const;

export type SpecializedRole = (typeof SPECIALIZED_ROLES)[number];
export type EffectiveAccountRole = "DONOR" | SpecializedRole;

const ROLE_PRECEDENCE_ORDER: Record<SpecializedRole, number> = {
  SUPER_ADMIN: 1,
  NGO_ADMIN: 2,
  CENTRE_MANAGER: 3,
  SHELTER_MANAGER: 4,
  VOLUNTEER: 5
};

export interface EffectiveAccountCapabilities {
  effectiveAccountRole: EffectiveAccountRole;
  activeSpecializedRoles: SpecializedRole[];
  activeSpecializedMemberships: MembershipSummary[];
  isMultiSpecializedRole: boolean;
  hasSpecializedRole: boolean;
  canDonateMoney: boolean;
  canDonateBlankets: boolean;
  canViewPersonalDonations: boolean;
  canApplyAsVolunteer: boolean;
  canRegisterNgo: boolean;
  canAcceptRoleInvitation: boolean;
  defaultWorkspaceHref: string;
}

export function isSpecializedRole(role: string): role is SpecializedRole {
  return (SPECIALIZED_ROLES as readonly string[]).includes(role);
}

export function resolveMembershipWorkspaceHref(
  role: string,
  organisationId: string,
  scopeId?: string
): string {
  if (role === "SUPER_ADMIN") return "/admin";
  if (role === "NGO_ADMIN") {
    return `/ngo/overview?orgId=${encodeURIComponent(organisationId)}`;
  }
  if (role === "CENTRE_MANAGER") {
    const qs = new URLSearchParams({
      orgId: organisationId,
      ...(scopeId ? { centreId: scopeId } : {})
    });
    return `/centre?${qs.toString()}`;
  }
  if (role === "SHELTER_MANAGER") {
    const qs = new URLSearchParams({
      orgId: organisationId,
      ...(scopeId ? { shelterId: scopeId } : {})
    });
    return `/shelter?${qs.toString()}`;
  }
  if (role === "VOLUNTEER") {
    return `/volunteer?orgId=${encodeURIComponent(organisationId)}`;
  }
  return "/donor";
}

export function formatRoleDisplayName(role: string): string {
  switch (role) {
    case "SUPER_ADMIN":
      return "Super Admin";
    case "NGO_ADMIN":
      return "NGO Admin";
    case "CENTRE_MANAGER":
      return "Collection Centre Manager";
    case "SHELTER_MANAGER":
      return "Shelter Manager";
    case "VOLUNTEER":
      return "Volunteer";
    case "DONOR":
    default:
      return "Donor";
  }
}

/**
 * Authoritative client-side capability mirror of backend effectiveRole policy.
 * Normal DONOR capabilities apply ONLY when the account holds zero ACTIVE
 * specialized memberships. Pending, invited, suspended, revoked, or rejected
 * memberships neither grant operational access nor restrict DONOR access.
 */
export function resolveEffectiveAccountCapabilities(
  memberships: readonly MembershipSummary[] = []
): EffectiveAccountCapabilities {
  const specialized = memberships.filter(
    (m) => m.status === "ACTIVE" && isSpecializedRole(m.role)
  );

  const activeSpecializedMemberships=specialized.filter(m=>!m.organisationSuspended);
  const roleSet = new Set<SpecializedRole>();
  for (const m of specialized) {
    if (isSpecializedRole(m.role)) {
      roleSet.add(m.role);
    }
  }

  const activeSpecializedRoles = [...roleSet].sort(
    (a, b) => ROLE_PRECEDENCE_ORDER[a] - ROLE_PRECEDENCE_ORDER[b]
  );
  const hasSpecializedRole = specialized.length > 0;
  const effectiveAccountRole: EffectiveAccountRole = hasSpecializedRole
    ? activeSpecializedRoles[0]!
    : "DONOR";

  let defaultWorkspaceHref = "/welcome";
  if (activeSpecializedMemberships.length === 1) {
    const only = activeSpecializedMemberships[0]!;
    defaultWorkspaceHref = resolveMembershipWorkspaceHref(
      only.role,
      only.organisationId,
      only.scopeId
    );
  } else if (activeSpecializedMemberships.length > 1) {
    defaultWorkspaceHref = "/workspaces";
  }

  return {
    effectiveAccountRole,
    activeSpecializedRoles,
    activeSpecializedMemberships,
    isMultiSpecializedRole: activeSpecializedMemberships.length > 1,
    hasSpecializedRole,
    canDonateMoney: !hasSpecializedRole,
    canDonateBlankets: !hasSpecializedRole,
    canViewPersonalDonations: !hasSpecializedRole,
    canApplyAsVolunteer: !hasSpecializedRole,
    canRegisterNgo: !hasSpecializedRole,
    canAcceptRoleInvitation: !hasSpecializedRole,
    defaultWorkspaceHref
  };
}
