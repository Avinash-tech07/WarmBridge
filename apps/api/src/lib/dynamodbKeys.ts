import type {
  AllocationStatus,
  DonationCategory,
  DonationStatus,
  MembershipStatus,
  OrganisationStatus,
  PaymentStatus,
  PickupTaskStatus,
  Role,
  ShelterRequestStatus,
  VolunteerApplicationStatus
} from "../domain/types.js";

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

export function organisationGsi1Keys(params: {
  createdBy: string;
  createdAt: string;
  orgId: string;
}): { GSI1PK: string; GSI1SK: string } {
  return {
    GSI1PK: `USER#${params.createdBy}`,
    GSI1SK: `ORGAPP#${params.createdAt}#${params.orgId}`
  };
}

export function organisationGsi3Keys(params: {
  status: OrganisationStatus;
  createdAt: string;
  orgId: string;
}): { GSI3PK: string; GSI3SK: string } {
  return {
    GSI3PK: "ADMIN_QUEUE#ORGANISATION",
    GSI3SK: `${params.status}#${params.createdAt}#${params.orgId}`
  };
}

export function orgRegistrationUniqueKey(
  regType: string,
  regNumber: string
): { PK: string; SK: string } {
  const normType = regType.trim().toUpperCase().replace(/\s+/g, "_");
  const normNum = regNumber.trim().toUpperCase().replace(/\s+/g, "");
  return {
    PK: `UNIQUE#ORG_REG#${normType}#${normNum}`,
    SK: "META"
  };
}

export function orgCreatorOwnershipKey(userId: string): {
  PK: string;
  SK: string;
} {
  return {
    PK: `USER#${userId}`,
    SK: "ORG_OWNERSHIP"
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

export function uploadRecordKey(uploadId: string): { PK: string; SK: string } {
  return {
    PK: `UPLOAD#${uploadId}`,
    SK: "META"
  };
}

export function centreKey(
  orgId: string,
  centreId: string
): { PK: string; SK: string } {
  return {
    PK: `ORG#${orgId}`,
    SK: `CENTRE#${centreId}`
  };
}

export function shelterKey(
  orgId: string,
  shelterId: string
): { PK: string; SK: string } {
  return {
    PK: `ORG#${orgId}`,
    SK: `SHELTER#${shelterId}`
  };
}

export function invitationKey(
  orgId: string,
  inviteId: string
): { PK: string; SK: string } {
  return {
    PK: `ORG#${orgId}`,
    SK: `INVITE#${inviteId}`
  };
}

export function inviteTokenLookupKey(tokenHash: string): {
  PK: string;
  SK: string;
} {
  return {
    PK: `INVITE_TOKEN#${tokenHash}`,
    SK: "META"
  };
}

export function volunteerApplicationKey(
  orgId: string,
  applicationId: string
): { PK: string; SK: string } {
  return {
    PK: `ORG#${orgId}`,
    SK: `VOLAPP#${applicationId}`
  };
}

export function volunteerAppLockKey(
  orgId: string,
  userId: string
): { PK: string; SK: string } {
  return {
    PK: `ORG#${orgId}`,
    SK: `VOLAPP_USER#${userId}`
  };
}

export function volunteerApplicationGsi1Keys(params: {
  userId: string;
  createdAt: string;
  applicationId: string;
}): { GSI1PK: string; GSI1SK: string } {
  return {
    GSI1PK: `USER#${params.userId}`,
    GSI1SK: `VOLAPP#${params.createdAt}#${params.applicationId}`
  };
}

export function volunteerApplicationGsi2Keys(params: {
  orgId: string;
  status: VolunteerApplicationStatus;
  createdAt: string;
  applicationId: string;
}): { GSI2PK: string; GSI2SK: string } {
  return {
    GSI2PK: `SCOPE#${params.orgId}#ORGANISATION#VOLAPP`,
    GSI2SK: `${params.status}#${params.createdAt}#${params.applicationId}`
  };
}

export function auditEventKey(
  orgScope: string,
  timestamp: string,
  eventId: string
): { PK: string; SK: string } {
  return {
    PK: orgScope === PLATFORM_ORGANISATION_ID ? PLATFORM_ORGANISATION_ID : `ORG#${orgScope}`,
    SK: `AUDIT#${timestamp}#${eventId}`
  };
}

export function idempotencyRecordKey(params: {
  actorId: string;
  orgScope: string;
  operation: string;
  idempotencyKey: string;
}): { PK: string; SK: string } {
  return {
    PK: `IDEMP#${params.actorId}#${params.orgScope}#${params.operation}`,
    SK: `KEY#${params.idempotencyKey}`
  };
}

export function donationKey(
  orgId: string,
  donationId: string
): { PK: string; SK: string } {
  return {
    PK: `ORG#${orgId}`,
    SK: `DONATION#${donationId}`
  };
}

export function donationGsi1Keys(params: {
  donorId: string;
  createdAt: string;
  donationId: string;
}): { GSI1PK: string; GSI1SK: string } {
  return {
    GSI1PK: `USER#${params.donorId}`,
    GSI1SK: `DONATION#${params.createdAt}#${params.donationId}`
  };
}

export function donationGsi2Keys(params: {
  orgId: string;
  centreId: string;
  status: DonationStatus;
  createdAt: string;
  donationId: string;
}): { GSI2PK: string; GSI2SK: string } {
  return {
    GSI2PK: `SCOPE#${params.orgId}#${params.centreId}#DONATION`,
    GSI2SK: `${params.status}#${params.createdAt}#${params.donationId}`
  };
}

export function inventoryBalanceKey(
  orgId: string,
  centreId: string,
  category: DonationCategory
): { PK: string; SK: string } {
  return {
    PK: `ORG#${orgId}`,
    SK: `STOCK#${centreId}#${category}`
  };
}

export function inventoryMovementKey(
  orgId: string,
  centreId: string,
  category: DonationCategory,
  timestamp: string,
  movementId: string
): { PK: string; SK: string } {
  return {
    PK: `ORG#${orgId}`,
    SK: `MOVEMENT#${centreId}#${category}#${timestamp}#${movementId}`
  };
}

export function inventoryMovementGsi2Keys(params: {
  orgId: string;
  centreId: string;
  category: DonationCategory;
  timestamp: string;
  movementId: string;
}): { GSI2PK: string; GSI2SK: string } {
  return {
    GSI2PK: `SCOPE#${params.orgId}#${params.centreId}#MOVEMENT`,
    GSI2SK: `${params.category}#${params.timestamp}#${params.movementId}`
  };
}

export function shelterRequestKey(
  orgId: string,
  requestId: string
): { PK: string; SK: string } {
  return {
    PK: `ORG#${orgId}`,
    SK: `REQUEST#${requestId}`
  };
}

export function shelterRequestGsi2Keys(params: {
  orgId: string;
  shelterId: string;
  status: ShelterRequestStatus;
  createdAt: string;
  requestId: string;
}): { GSI2PK: string; GSI2SK: string } {
  return {
    GSI2PK: `SCOPE#${params.orgId}#${params.shelterId}#REQUEST`,
    GSI2SK: `${params.status}#${params.createdAt}#${params.requestId}`
  };
}

export function shelterRequestGsi3Keys(params: {
  orgId: string;
  status: ShelterRequestStatus;
  createdAt: string;
  requestId: string;
}): { GSI3PK: string; GSI3SK: string } {
  return {
    GSI3PK: `ORG_QUEUE#${params.orgId}#REQUEST`,
    GSI3SK: `${params.status}#${params.createdAt}#${params.requestId}`
  };
}

export function allocationKey(
  orgId: string,
  allocationId: string
): { PK: string; SK: string } {
  return {
    PK: `ORG#${orgId}`,
    SK: `ALLOCATION#${allocationId}`
  };
}

export function allocationGsi2Keys(params: {
  orgId: string;
  requestId: string;
  status: AllocationStatus;
  createdAt: string;
  allocationId: string;
}): { GSI2PK: string; GSI2SK: string } {
  return {
    GSI2PK: `SCOPE#${params.orgId}#${params.requestId}#ALLOCATION`,
    GSI2SK: `${params.status}#${params.createdAt}#${params.allocationId}`
  };
}

export function pickupTaskKey(
  orgId: string,
  taskId: string
): { PK: string; SK: string } {
  return {
    PK: `ORG#${orgId}`,
    SK: `TASK#${taskId}`
  };
}

export function pickupTaskGsi2Keys(params: {
  orgId: string;
  status: PickupTaskStatus;
  createdAt: string;
  taskId: string;
}): { GSI2PK: string; GSI2SK: string } {
  return {
    GSI2PK: `SCOPE#${params.orgId}#ORGANISATION#TASK`,
    GSI2SK: `${params.status}#${params.createdAt}#${params.taskId}`
  };
}

export function pickupTaskGsi1Keys(params: {
  volunteerId: string;
  status: PickupTaskStatus;
  createdAt: string;
  taskId: string;
}): { GSI1PK: string; GSI1SK: string } {
  return {
    GSI1PK: `USER#${params.volunteerId}`,
    GSI1SK: `TASK#${params.status}#${params.createdAt}#${params.taskId}`
  };
}

export function deliveryVerificationKey(
  orgId: string,
  taskId: string
): { PK: string; SK: string } {
  return {
    PK: `ORG#${orgId}`,
    SK: `VERIFY#${taskId}`
  };
}

export function paymentKey(
  orgId: string,
  paymentId: string
): { PK: string; SK: string } {
  return {
    PK: `ORG#${orgId}`,
    SK: `PAYMENT#${paymentId}`
  };
}

export function paymentGsi1Keys(params: {
  donorId: string;
  createdAt: string;
  paymentId: string;
}): { GSI1PK: string; GSI1SK: string } {
  return {
    GSI1PK: `USER#${params.donorId}`,
    GSI1SK: `PAYMENT#${params.createdAt}#${params.paymentId}`
  };
}

export function paymentGsi2Keys(params: {
  orgId: string;
  paymentStatus: PaymentStatus;
  createdAt: string;
  paymentId: string;
}): { GSI2PK: string; GSI2SK: string } {
  return {
    GSI2PK: `SCOPE#${params.orgId}#ORGANISATION#PAYMENT`,
    GSI2SK: `${params.paymentStatus}#${params.createdAt}#${params.paymentId}`
  };
}

export function paymentOrderLookupKey(providerOrderId: string): {
  PK: string;
  SK: string;
} {
  return {
    PK: `PAY_ORDER#${providerOrderId}`,
    SK: "META"
  };
}

export function paymentWebhookDedupKey(providerEventId: string): {
  PK: string;
  SK: string;
} {
  return {
    PK: `PAY_WEBHOOK#${providerEventId}`,
    SK: "META"
  };
}
