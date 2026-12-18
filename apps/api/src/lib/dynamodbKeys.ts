import type { MembershipStatus, Role } from "../domain/types.js";

export const PLATFORM_ORGANISATION_ID = "PLATFORM";
export const PLATFORM_SCOPE_ID = "PLATFORM";

export function userProfileKey(userId: string): { PK: string; SK: string } {
  return {
    PK: `USER#${userId}`,
    SK: "PROFILE"
  };
}

export function organisationMetaKey(orgId: string): { PK: string; SK: string } {
  return {
    PK: `ORG#${orgId}`,
    SK: "META"
  };
}

export function membershipBaseKey(
  orgId: string,
  userId: string,
  role: Role,
  scopeId: string
): { PK: string; SK: string } {
  return {
    PK: `ORG#${orgId}`,
    SK: `MEMBER#${userId}#${role}#${scopeId}`
  };
}

export function membershipLookupKey(
  orgId: string,
  membershipId: string
): { PK: string; SK: string } {
  return {
    PK: `ORG#${orgId}`,
    SK: `MEMBER_ID#${membershipId}`
  };
}

export function membershipGsi1Keys(params: {
  userId: string;
  status: MembershipStatus;
  orgId: string;
  role: Role;
  scopeId: string;
}): { GSI1PK: string; GSI1SK: string } {
  return {
    GSI1PK: `USER#${params.userId}`,
    GSI1SK: `MEMBERSHIP#${params.status}#${params.orgId}#${params.role}#${params.scopeId}`
  };
}

export function membershipGsi2Keys(params: {
  orgId: string;
  scopeId: string;
  status: MembershipStatus;
  role: Role;
  userId: string;
}): { GSI2PK: string; GSI2SK: string } {
  return {
    GSI2PK: `SCOPE#${params.orgId}#${params.scopeId}#MEMBER`,
    GSI2SK: `${params.status}#${params.role}#${params.userId}`
  };
}
