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

export const INVITABLE_ROLES = [
  "NGO_ADMIN",
  "CENTRE_MANAGER",
  "SHELTER_MANAGER",
  "VOLUNTEER"
] as const;

export type InvitableRole = (typeof INVITABLE_ROLES)[number];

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

export const REVIEW_DECISIONS = [
  "APPROVE",
  "REJECT",
  "NEEDS_INFO",
  "SUSPEND"
] as const;

export type OrganisationReviewDecision = (typeof REVIEW_DECISIONS)[number];

export const UPLOAD_PURPOSES = ["NGO_EVIDENCE"] as const;
export type UploadPurpose = (typeof UPLOAD_PURPOSES)[number];

export const ALLOWED_UPLOAD_CONTENT_TYPES = [
  "image/jpeg",
  "image/png",
  "application/pdf"
] as const;
export type AllowedUploadContentType =
  (typeof ALLOWED_UPLOAD_CONTENT_TYPES)[number];

export type UploadStatus = "PRESIGNED" | "VERIFIED" | "ATTACHED";

export type InvitationStatus = "INVITED" | "ACCEPTED" | "REVOKED";

export type VolunteerApplicationStatus = "PENDING" | "APPROVED" | "REJECTED";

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

export interface OrganisationContact {
  email: string;
  phone: string;
  city?: string;
  state?: string;
  description?: string;
}

export interface OrganisationRecord {
  organisationId: string;
  name: string;
  registrationType?: string;
  registrationNumber?: string;
  representative: string;
  contact: OrganisationContact;
  address: string;
  evidenceKeys: string[];
  status: OrganisationStatus;
  reviewReason?: string;
  createdBy: string;
  approvedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CentreRecord {
  centreId: string;
  organisationId: string;
  organisationName?: string;
  name: string;
  address: string;
  city: string;
  status: "ACTIVE" | "INACTIVE";
  createdAt: string;
  updatedAt: string;
}

export interface ShelterRecord {
  shelterId: string;
  organisationId: string;
  name: string;
  address: string;
  city: string;
  status: "ACTIVE" | "INACTIVE";
  createdAt: string;
  updatedAt: string;
}

export interface UploadRecord {
  uploadId: string;
  userId: string;
  s3Key: string;
  contentType: AllowedUploadContentType;
  sizeBytes: number;
  purpose: UploadPurpose;
  status: UploadStatus;
  orgId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface InvitationRecord {
  inviteId: string;
  organisationId: string;
  email: string;
  role: InvitableRole;
  scopeType: Exclude<MembershipScopeType, "PLATFORM">;
  scopeId: string;
  expiresAt: string;
  status: InvitationStatus;
  deliveryStatus: "PENDING_MANUAL_HANDOFF";
  invitedBy: string;
  acceptedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface VolunteerApplicationRecord {
  applicationId: string;
  organisationId: string;
  userId: string;
  availability: string;
  transport?: string;
  status: VolunteerApplicationStatus;
  reviewReason?: string;
  reviewedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditEventRecord {
  eventId: string;
  orgScope: string;
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  metadata: Record<string, string | number | boolean | null>;
  requestId: string;
  createdAt: string;
}

export const DONATION_CATEGORIES = ["blankets"] as const;
export type DonationCategory = (typeof DONATION_CATEGORIES)[number];

export const DONATION_SOURCES = ["PLEDGE", "WALK_IN"] as const;
export type DonationSource = (typeof DONATION_SOURCES)[number];

export const DONATION_STATUSES = [
  "PLEDGED",
  "ACCEPTED",
  "PARTIALLY_ACCEPTED",
  "REJECTED",
  "CLOSED"
] as const;
export type DonationStatus = (typeof DONATION_STATUSES)[number];

export interface DonationRecord {
  donationId: string;
  organisationId: string;
  organisationName?: string;
  centreId: string;
  centreName?: string;
  donorId?: string;
  source: DonationSource;
  category: DonationCategory;
  pledgedQty: number;
  receivedQty?: number;
  acceptedQty?: number;
  rejectedQty?: number;
  donorNote?: string;
  rejectionReason?: string;
  inspectionNotes?: string;
  status: DonationStatus;
  inspectedBy?: string;
  inspectedAt?: string;
  cancelledAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface InventoryBalanceRecord {
  organisationId: string;
  centreId: string;
  centreName?: string;
  category: DonationCategory;
  available: number;
  reserved: number;
  inTransit: number;
  delivered: number;
  writtenOff: number;
  acceptedTotal: number;
  version: number;
  updatedAt: string;
}

export const INVENTORY_MOVEMENT_TYPES = [
  "RECEIVE_ACCEPTED",
  "RESERVE",
  "RELEASE",
  "HANDOVER",
  "DELIVER",
  "WRITE_OFF",
  "ADJUSTMENT"
] as const;
export type InventoryMovementType = (typeof INVENTORY_MOVEMENT_TYPES)[number];

export interface InventoryMovementRecord {
  movementId: string;
  organisationId: string;
  centreId: string;
  category: DonationCategory;
  quantity: number;
  movementType: InventoryMovementType;
  linkedEntityId: string;
  actorId: string;
  note?: string;
  timestamp: string;
}

export interface IdempotencyRecord {
  actorId: string;
  orgScope: string;
  operation: string;
  idempotencyKey: string;
  requestHash: string;
  statusCode: number;
  responseBody: unknown;
  expiresAtEpochSec: number;
}
