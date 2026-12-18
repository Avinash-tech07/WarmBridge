export const ROLES = [
  "DONOR",
  "APPLICANT",
  "NGO_ADMIN",
  "CENTRE_MANAGER",
  "SHELTER_MANAGER",
  "VOLUNTEER",
  "SUPER_ADMIN"
] as const;

export type Role = (typeof ROLES)[number];

export const MEMBERSHIP_SCOPE_TYPES = [
  "PLATFORM",
  "ORGANISATION",
  "CENTRE",
  "SHELTER"
] as const;

export type MembershipScopeType = (typeof MEMBERSHIP_SCOPE_TYPES)[number];

export const MEMBERSHIP_STATUSES = [
  "INVITED",
  "PENDING",
  "ACTIVE",
  "SUSPENDED",
  "REVOKED",
  "REJECTED"
] as const;

export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export const ORGANISATION_STATUSES = [
  "PENDING_REVIEW",
  "NEEDS_INFO",
  "APPROVED",
  "REJECTED",
  "SUSPENDED"
] as const;

export type OrganisationStatus = (typeof ORGANISATION_STATUSES)[number];

export interface UserProfile {
  userId: string;
  email: string;
  emailVerified: boolean;
  name: string;
  phone: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MembershipRecord {
  membershipId: string;
  organisationId: string;
  userId: string;
  role: Role;
  scopeType: MembershipScopeType;
  scopeId: string;
  status: MembershipStatus;
  invitedBy?: string;
  approvedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface OrganisationRecord {
  organisationId: string;
  name: string;
  status: OrganisationStatus;
  createdBy: string;
  approvedBy?: string;
  createdAt: string;
  updatedAt: string;
}
