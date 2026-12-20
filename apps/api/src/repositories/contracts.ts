import type {
  AllocationRecord,
  AllocationStatus,
  AuditEventRecord,
  CentreRecord,
  DonationCategory,
  DonationRecord,
  DonationStatus,
  GeoAddress,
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
  PaymentRecord,
  PaymentSignatureStatus,
  PaymentStatus,
  PickupTaskRecord,
  PickupTaskStatus,
  DeliveryVerificationRecord,
  Role,
  ShelterRecord,
  ShelterRequestRecord,
  ShelterRequestReviewDecision,
  ShelterRequestStatus,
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

export interface UpdateUserProfileInput {
  userId: string;
  name?: string;
  phone?: string | null;
  phoneVerified?: boolean;
  avatarKey?: string | null;
  address?: GeoAddress | null;
  expectedVersion?: number;
  nowIso: string;
}

export interface UserRepository {
  getById(userId: string): Promise<UserProfile | null>;
  upsertFromCognito(input: UpsertUserProfileInput): Promise<UserProfile>;
  updateProfile(input: UpdateUserProfileInput): Promise<UserProfile>;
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
  saveLocation(record: CentreRecord, expected:string): Promise<void>;
  create(centre: CentreRecord, auditEvent: AuditEventRecord): Promise<CentreRecord>;
  getById(organisationId: string, centreId: string): Promise<CentreRecord | null>;
  listByOrganisation(organisationId: string): Promise<CentreRecord[]>;
  candidates(origin: import("../modules/realtime/geo.js").Point): Promise<CentreRecord[]>;
  listPublicActive(): Promise<CentreRecord[]>;
}

export interface ShelterRepository {
  saveLocation(record: ShelterRecord, expected:string): Promise<void>;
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
    centreUpdatedAt: string;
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

export interface ShelterRequestMutationResult {
  request: ShelterRequestRecord;
  replayed?: boolean;
  storedStatusCode?: number;
  storedResponseBody?: unknown;
}

export interface ShelterRequestRepository {
  getById(
    organisationId: string,
    requestId: string
  ): Promise<ShelterRequestRecord | null>;
  listByOrganisation(
    organisationId: string,
    filters?: { shelterId?: string; status?: ShelterRequestStatus }
  ): Promise<ShelterRequestRecord[]>;
  createAtomic(params: {
    request: ShelterRequestRecord;
    auditEvent: AuditEventRecord;
    idempotency: IdempotencyRecord;
  }): Promise<ShelterRequestMutationResult>;
  reviewAtomic(params: {
    organisationId: string;
    requestId: string;
    decision: ShelterRequestReviewDecision;
    approvedQty: number;
    reviewerId: string;
    reason?: string;
    nowIso: string;
    auditEvent: AuditEventRecord;
    idempotency: IdempotencyRecord;
  }): Promise<ShelterRequestMutationResult>;
  cancelUnallocatedAtomic(params: {
    organisationId: string;
    requestId: string;
    actorId: string;
    expectedShelterId?: string;
    reason?: string;
    nowIso: string;
    auditEvent: AuditEventRecord;
    idempotency: IdempotencyRecord;
  }): Promise<ShelterRequestMutationResult>;
}

export interface AllocationCommitResult {
  allocation: AllocationRecord;
  task: PickupTaskRecord;
  balance: InventoryBalanceRecord;
  request: ShelterRequestRecord;
  replayed?: boolean;
  storedStatusCode?: number;
  storedResponseBody?: unknown;
}

export interface AllocationRepository {
  getById(
    organisationId: string,
    allocationId: string
  ): Promise<AllocationRecord | null>;
  listByOrganisation(
    organisationId: string,
    filters?: { requestId?: string; centreId?: string; status?: AllocationStatus }
  ): Promise<AllocationRecord[]>;
  allocateAtomic(params: {
    allocation: AllocationRecord;
    task: PickupTaskRecord;
    movement: InventoryMovementRecord;
    auditEvent: AuditEventRecord;
    idempotency: IdempotencyRecord;
  }): Promise<AllocationCommitResult>;
  cancelPreHandoverAtomic(params: {
    organisationId: string;
    allocationId: string;
    actorId: string;
    reason?: string;
    nowIso: string;
    movement: InventoryMovementRecord;
    auditEvent: AuditEventRecord;
    idempotency: IdempotencyRecord;
  }): Promise<AllocationCommitResult>;
}

export interface PickupTaskMutationResult {
  task: PickupTaskRecord;
  replayed?: boolean;
  storedStatusCode?: number;
  storedResponseBody?: unknown;
}

export interface PickupHandoverResult {
  task: PickupTaskRecord;
  allocation: AllocationRecord;
  balance: InventoryBalanceRecord;
  replayed?: boolean;
  storedStatusCode?: number;
  storedResponseBody?: unknown;
}

export interface DeliveryVerifyResult {
  task: PickupTaskRecord;
  allocation: AllocationRecord;
  request: ShelterRequestRecord;
  balance: InventoryBalanceRecord;
  replayed?: boolean;
  storedStatusCode?: number;
  storedResponseBody?: unknown;
}

export interface PickupTaskRepository {
  getById(
    organisationId: string,
    taskId: string
  ): Promise<PickupTaskRecord | null>;
  listByOrganisation(
    organisationId: string,
    filters?: {
      status?: PickupTaskStatus;
      centreId?: string;
      shelterId?: string;
      volunteerId?: string;
    }
  ): Promise<PickupTaskRecord[]>;
  claimAtomic(params: {
    centreUpdatedAt: string;
    organisationId: string;
    taskId: string;
    volunteerId: string;
    nowIso: string;
    claimExpiresAt: string;
    auditEvent: AuditEventRecord;
    idempotency: IdempotencyRecord;
  }): Promise<PickupTaskMutationResult>;
  releaseAtomic(params: {
    organisationId: string;
    taskId: string;
    actorId: string;
    allowAnyClaimingVolunteer: boolean;
    reason?: string;
    nowIso: string;
    auditEvent: AuditEventRecord;
    idempotency: IdempotencyRecord;
  }): Promise<PickupTaskMutationResult>;
  confirmHandoverAtomic(params: {
    organisationId: string;
    taskId: string;
    expectedCentreId: string;
    actorId: string;
    handoverNotes?: string;
    nowIso: string;
    movement: InventoryMovementRecord;
    auditEvent: AuditEventRecord;
    idempotency: IdempotencyRecord;
  }): Promise<PickupHandoverResult>;
}

export interface DeliveryVerificationRepository {
  getByTaskId(
    organisationId: string,
    taskId: string
  ): Promise<DeliveryVerificationRecord | null>;
  requestOtpAtomic(params: {
    organisationId: string;
    taskId: string;
    volunteerId: string;
    nowIso: string;
    auditEvent: AuditEventRecord;
    idempotency: IdempotencyRecord;
  }): Promise<{
    verification: DeliveryVerificationRecord;
    replayed?: boolean;
    storedStatusCode?: number;
    storedResponseBody?: unknown;
  }>;
  generateOtpAtomic(params: {
    organisationId: string;
    taskId: string;
    shelterId: string;
    shelterManagerId: string;
    otpHash: string;
    nowIso: string;
    expiresAt: string;
    cooldownMs: number;
    regenerate?: boolean;
    auditEvent: AuditEventRecord;
    idempotency: IdempotencyRecord;
  }): Promise<{ verification: DeliveryVerificationRecord; regenerated: boolean }>;
  verifyOtpAndDeliverAtomic(params: {
    organisationId: string;
    taskId: string;
    expectedVolunteerId: string;
    actorId: string;
    candidateOtpHash: string;
    timingSafeMatch: (candidateHex: string, storedHex: string) => boolean;
    nowIso: string;
    movement: InventoryMovementRecord;
    verifiedAuditEvent: AuditEventRecord;
    failedAuditEvent: AuditEventRecord;
    idempotency: IdempotencyRecord;
  }): Promise<DeliveryVerifyResult>;
}

export interface PaymentMutationResult {
  payment: PaymentRecord;
  replayed?: boolean;
  storedStatusCode?: number;
  storedResponseBody?: unknown;
}

export interface PaymentWebhookResult {
  deduplicated: boolean;
  payment?: PaymentRecord;
}

export interface PaymentRepository {
  getById(organisationId: string, paymentId: string): Promise<PaymentRecord | null>;
  findByProviderOrderId(providerOrderId: string): Promise<PaymentRecord | null>;
  listByDonor(
    donorId: string,
    filters?: { paymentStatus?: PaymentStatus }
  ): Promise<PaymentRecord[]>;
  listByOrganisation(
    organisationId: string,
    filters?: { paymentStatus?: PaymentStatus }
  ): Promise<PaymentRecord[]>;
  createOrderAtomic(params: {
    payment: PaymentRecord;
    auditEvent: AuditEventRecord;
    idempotency: IdempotencyRecord;
  }): Promise<PaymentMutationResult>;
  verifyCheckoutAtomic(params: {
    organisationId: string;
    paymentId: string;
    donorId: string;
    providerPaymentId: string;
    signatureStatus: PaymentSignatureStatus;
    paymentStatus: PaymentStatus;
    failureReason?: string;
    nowIso: string;
    auditEvent: AuditEventRecord;
    idempotency: IdempotencyRecord;
  }): Promise<PaymentMutationResult>;
  applyWebhookEventAtomic(params: {
    providerEventId: string;
    providerOrderId: string;
    providerPaymentId?: string;
    targetStatus: PaymentStatus;
    failureReason?: string;
    nowIso: string;
    auditEventBuilder: (payment: PaymentRecord) => AuditEventRecord;
  }): Promise<PaymentWebhookResult>;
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
  shelterRequests: ShelterRequestRepository;
  allocations: AllocationRepository;
  pickupTasks: PickupTaskRepository;
  deliveryVerifications: DeliveryVerificationRepository;
  payments: PaymentRepository;
  audits: AuditRepository;
  idempotency: IdempotencyRepository;
}
