import type {
  AuditEventRecord,
  CentreRecord,
  DonationCategory,
  DonationRecord,
  DonationStatus,
  IdempotencyRecord,
  InventoryBalanceRecord,
  InventoryMovementRecord,
  InvitationRecord,
  InvitationStatus,
  MembershipRecord,
  MembershipStatus,
  OrganisationContact,
  OrganisationRecord,
  OrganisationReviewDecision,
  OrganisationStatus,
  Role,
  ShelterRecord,
  UploadRecord,
  UserProfile,
  VolunteerApplicationRecord,
  VolunteerApplicationStatus
} from "../domain/types.js";

export interface UpsertUserProfileInput {
  userId: string;
  email: string;
  emailVerified: boolean;
  name: string;
  phone: string | null;
  nowIso: string;
}

export interface UserRepository {
  getById(userId: string): Promise<UserProfile | null>;
  upsertFromCognito(input: UpsertUserProfileInput): Promise<UserProfile>;
}

export interface MembershipRepository {
  listByUserId(userId: string): Promise<MembershipRecord[]>;
  getAuthoritativeMembership(params: {
    organisationId: string;
    userId: string;
    role: Role;
    scopeId: string;
  }): Promise<MembershipRecord | null>;
  listByOrganisation(
    organisationId: string,
    filters?: { role?: Role; status?: MembershipStatus }
  ): Promise<MembershipRecord[]>;
  getByMembershipId(
    organisationId: string,
    membershipId: string
  ): Promise<MembershipRecord | null>;
  updateStatusAtomic(params: {
    organisationId: string;
    membershipId: string;
    nextStatus: "ACTIVE" | "SUSPENDED" | "REVOKED";
    actorId: string;
    reason?: string;
    auditEvent: AuditEventRecord;
    nowIso: string;
  }): Promise<MembershipRecord>;
}

export interface OrganisationRepository {
  getById(organisationId: string): Promise<OrganisationRecord | null>;
  createApplicationAtomic(params: {
    organisation: OrganisationRecord;
    uploadIdsToAttach: string[];
    auditEvent: AuditEventRecord;
  }): Promise<OrganisationRecord>;
  listByCreator(userId: string): Promise<OrganisationRecord[]>;
  listForAdminQueue(status?: OrganisationStatus): Promise<OrganisationRecord[]>;
  resubmitApplicationAtomic(params: {
    organisationId: string;
    applicantId: string;
    patch: {
      name?: string;
      registrationType?: string;
      registrationNumber?: string;
      representative?: string;
      contact?: Partial<OrganisationContact>;
      address?: string;
      evidenceKeys?: string[];
    };
    uploadIdsToAttach: string[];
    auditEvent: AuditEventRecord;
    nowIso: string;
  }): Promise<OrganisationRecord>;
  reviewApplicationAtomic(params: {
    organisationId: string;
    decision: OrganisationReviewDecision;
    reviewerId: string;
    reason?: string;
    firstAdminMembership?: MembershipRecord;
    auditEvent: AuditEventRecord;
    nowIso: string;
  }): Promise<{ organisation: OrganisationRecord; membership?: MembershipRecord }>;
}

export interface UploadRepository {
  create(record: UploadRecord): Promise<UploadRecord>;
  getById(uploadId: string): Promise<UploadRecord | null>;
  findByS3Key(s3Key: string): Promise<UploadRecord | null>;
}

export interface CentreRepository {
  create(centre: CentreRecord, auditEvent: AuditEventRecord): Promise<CentreRecord>;
  getById(organisationId: string, centreId: string): Promise<CentreRecord | null>;
  listByOrganisation(organisationId: string): Promise<CentreRecord[]>;
  listPublicActive(): Promise<CentreRecord[]>;
}

export interface ShelterRepository {
  create(shelter: ShelterRecord, auditEvent: AuditEventRecord): Promise<ShelterRecord>;
  getById(organisationId: string, shelterId: string): Promise<ShelterRecord | null>;
  listByOrganisation(organisationId: string): Promise<ShelterRecord[]>;
}

export interface InvitationRepository {
  createAtomic(params: {
    invitation: InvitationRecord;
    tokenHash: string;
    auditEvent: AuditEventRecord;
  }): Promise<InvitationRecord>;
  listByOrganisation(
    organisationId: string,
    status?: InvitationStatus
  ): Promise<InvitationRecord[]>;
  getByTokenHash(tokenHash: string): Promise<InvitationRecord | null>;
  acceptAtomic(params: {
    tokenHash: string;
    acceptorUserId: string;
    acceptorEmail: string;
    membership: MembershipRecord;
    auditEvent: AuditEventRecord;
    nowIso: string;
  }): Promise<MembershipRecord>;
}

export interface VolunteerApplicationRepository {
  submitAtomic(params: {
    application: VolunteerApplicationRecord;
    auditEvent: AuditEventRecord;
  }): Promise<VolunteerApplicationRecord>;
  listByApplicant(userId: string): Promise<VolunteerApplicationRecord[]>;
  listByOrganisation(
    organisationId: string,
    status?: VolunteerApplicationStatus
  ): Promise<VolunteerApplicationRecord[]>;
  getById(
    organisationId: string,
    applicationId: string
  ): Promise<VolunteerApplicationRecord | null>;
  reviewAtomic(params: {
    organisationId: string;
    applicationId: string;
    decision: "APPROVE" | "REJECT";
    reviewerId: string;
    reason?: string;
    volunteerMembership?: MembershipRecord;
    auditEvent: AuditEventRecord;
    nowIso: string;
  }): Promise<{
    application: VolunteerApplicationRecord;
    membership?: MembershipRecord;
  }>;
}

export interface AuditRepository {
  record(event: AuditEventRecord): Promise<void>;
  listByOrgScope(orgScope: string): Promise<AuditEventRecord[]>;
}

export interface IdempotencyRepository {
  get(params: {
    actorId: string;
    orgScope: string;
    operation: string;
    idempotencyKey: string;
  }): Promise<IdempotencyRecord | null>;
  put(record: IdempotencyRecord): Promise<void>;
}

export interface DonationMutationResult {
  donation: DonationRecord;
  replayed?: boolean;
  storedStatusCode?: number;
  storedResponseBody?: unknown;
}

export interface DonationInspectionResult {
  donation: DonationRecord;
  balance: InventoryBalanceRecord;
  replayed?: boolean;
  storedStatusCode?: number;
  storedResponseBody?: unknown;
}

export interface DonationRepository {
  getById(
    organisationId: string,
    donationId: string
  ): Promise<DonationRecord | null>;
  findOwnedById(
    donorId: string,
    donationId: string
  ): Promise<DonationRecord | null>;
  listByDonor(
    donorId: string,
    filters?: { status?: DonationStatus; centreId?: string }
  ): Promise<DonationRecord[]>;
  listByOrganisation(
    organisationId: string,
    filters?: { centreId?: string; status?: DonationStatus }
  ): Promise<DonationRecord[]>;
  createPledgeAtomic(params: {
    donation: DonationRecord;
    auditEvent: AuditEventRecord;
    idempotency: IdempotencyRecord;
  }): Promise<DonationMutationResult>;
  cancelPledgeAtomic(params: {
    organisationId: string;
    donationId: string;
    donorId: string;
    cancelledAt: string;
    auditEvent: AuditEventRecord;
    idempotency: IdempotencyRecord;
  }): Promise<DonationMutationResult>;
  createWalkInAtomic(params: {
    donation: DonationRecord;
    acceptedQty: number;
    movement: InventoryMovementRecord | null;
    auditEvent: AuditEventRecord;
    idempotency: IdempotencyRecord;
  }): Promise<DonationInspectionResult>;
  inspectAndReceiveAtomic(params: {
    organisationId: string;
    donationId: string;
    expectedCentreId: string;
    receivedQty: number;
    acceptedQty: number;
    rejectedQty: number;
    status: Extract<
      DonationStatus,
      "ACCEPTED" | "PARTIALLY_ACCEPTED" | "REJECTED"
    >;
    rejectionReason?: string;
    inspectionNotes?: string;
    inspectorId: string;
    nowIso: string;
    movement: InventoryMovementRecord | null;
    auditEvent: AuditEventRecord;
    idempotency: IdempotencyRecord;
  }): Promise<DonationInspectionResult>;
}

export interface InventoryRepository {
  getBalance(
    organisationId: string,
    centreId: string,
    category: DonationCategory
  ): Promise<InventoryBalanceRecord | null>;
  listBalances(
    organisationId: string,
    filters?: { centreId?: string; category?: DonationCategory }
  ): Promise<InventoryBalanceRecord[]>;
  listMovements(
    organisationId: string,
    filters?: { centreId?: string; category?: DonationCategory }
  ): Promise<InventoryMovementRecord[]>;
}

export interface ApiRepositories {
  users: UserRepository;
  memberships: MembershipRepository;
  organisations: OrganisationRepository;
  uploads: UploadRepository;
  centres: CentreRepository;
  shelters: ShelterRepository;
  invitations: InvitationRepository;
  volunteerApplications: VolunteerApplicationRepository;
  donations: DonationRepository;
  inventory: InventoryRepository;
  audits: AuditRepository;
  idempotency: IdempotencyRepository;
}
