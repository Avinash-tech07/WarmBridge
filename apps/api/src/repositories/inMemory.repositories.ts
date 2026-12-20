import type {
  AllocationRecord,
  AllocationStatus,
  AuditEventRecord,
  CentreRecord,
  DeliveryVerificationRecord,
  DeliveryVerificationStatus,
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
  PaymentRecord,
  PaymentSignatureStatus,
  PaymentStatus,
  PickupTaskRecord,
  PickupTaskStatus,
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
import {
  orgRegistrationUniqueKey,
  PLATFORM_ORGANISATION_ID
} from "../lib/dynamodbKeys.js";
import { AppError } from "../middleware/errorHandler.js";
import {
  applyAcceptedInventoryDelta,
  applyDeliveryInventoryDelta,
  applyHandoverInventoryDelta,
  applyReleaseReservedInventoryDelta,
  applyReserveInventoryDelta,
  createEmptyInventoryBalance
} from "../modules/donations/inventoryLedger.js";
import type {
  AllocationCommitResult,
  AllocationRepository,
  ApiRepositories,
  AuditRepository,
  CentreRepository,
  DeliveryVerificationRepository,
  DeliveryVerifyResult,
  DonationInspectionResult,
  DonationMutationResult,
  DonationRepository,
  IdempotencyRepository,
  InventoryRepository,
  InvitationRepository,
  MembershipRepository,
  OrganisationRepository,
  PaymentMutationResult,
  PaymentRepository,
  PaymentWebhookResult,
  PickupHandoverResult,
  PickupTaskMutationResult,
  PickupTaskRepository,
  ShelterRepository,
  ShelterRequestMutationResult,
  ShelterRequestRepository,
  UpdateUserProfileInput,
  UploadRepository,
  UpsertUserProfileInput,
  UserRepository,
  VolunteerApplicationRepository
} from "./contracts.js";

/**
 * Deterministic in-memory test repositories matching the single-table
 * DynamoDB schema in docs/DATA_MODEL.md.
 * Intended strictly for automated unit and integration tests.
 */
export class InMemoryUserRepository implements UserRepository {
  private readonly usersByKey = new Map<string, UserProfile>();

  seed(user: UserProfile): void {
    this.usersByKey.set(`USER#${user.userId}#PROFILE`, { ...user });
  }

  async getById(userId: string): Promise<UserProfile | null> {
    const existing = this.usersByKey.get(`USER#${userId}#PROFILE`);
    return existing ? { ...existing } : null;
  }

  async upsertFromCognito(
    input: UpsertUserProfileInput
  ): Promise<UserProfile> {
    const key = `USER#${input.userId}#PROFILE`;
    const existing = this.usersByKey.get(key);

    const record: UserProfile = {
      userId: input.userId,
      email: input.email,
      emailVerified: input.emailVerified,
      name: existing?.name || input.name,
      phone: existing ? existing.phone : input.phone,
      phoneVerified: existing?.phoneVerified ?? false,
      avatarKey: existing?.avatarKey ?? null,
      address: existing?.address ? { ...existing.address } : null,
      version: existing?.version ?? 1,
      createdAt: existing ? existing.createdAt : input.nowIso,
      updatedAt: input.nowIso
    };

    this.usersByKey.set(key, { ...record });
    return { ...record };
  }

  async updateProfile(input: UpdateUserProfileInput): Promise<UserProfile> {
    const key = `USER#${input.userId}#PROFILE`;
    const existing = this.usersByKey.get(key);
    if (!existing) {
      throw new AppError(404, "NOT_FOUND", "User profile was not found.");
    }
    const currentVersion = existing.version ?? 1;
    if (
      input.expectedVersion !== undefined &&
      currentVersion !== input.expectedVersion
    ) {
      throw new AppError(
        409,
        "CONFLICT",
        "Profile was modified concurrently. Refresh and save your changes again."
      );
    }

    const updated: UserProfile = {
      ...existing,
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.phone !== undefined ? { phone: input.phone } : {}),
      ...(input.phoneVerified !== undefined
        ? { phoneVerified: input.phoneVerified }
        : {}),
      ...(input.avatarKey !== undefined
        ? { avatarKey: input.avatarKey }
        : {}),
      ...(input.address !== undefined
        ? { address: input.address ? { ...input.address } : null }
        : {}),
      version: currentVersion + 1,
      updatedAt: input.nowIso
    };

    this.usersByKey.set(key, {
      ...updated,
      ...(updated.address ? { address: { ...updated.address } } : {})
    });
    return {
      ...updated,
      ...(updated.address ? { address: { ...updated.address } } : {})
    };
  }
}

export class InMemoryMembershipRepository implements MembershipRepository {
  private readonly itemsByKey = new Map<string, MembershipRecord>();
  private readonly auditRepo: InMemoryAuditRepository;

  constructor(auditRepo: InMemoryAuditRepository) {
    this.auditRepo = auditRepo;
  }

  seed(record: MembershipRecord): void {
    const key = `ORG#${record.organisationId}#MEMBER#${record.userId}#${record.role}#${record.scopeId}`;
    this.itemsByKey.set(key, { ...record });
  }

  async listByUserId(userId: string): Promise<MembershipRecord[]> {
    const result: MembershipRecord[] = [];
    for (const item of this.itemsByKey.values()) {
      if (item.userId === userId) {
        result.push({ ...item });
      }
    }
    return result;
  }

  async getAuthoritativeMembership(params: {
    organisationId: string;
    userId: string;
    role: Role;
    scopeId: string;
  }): Promise<MembershipRecord | null> {
    const key = `ORG#${params.organisationId}#MEMBER#${params.userId}#${params.role}#${params.scopeId}`;
    const item = this.itemsByKey.get(key);
    return item ? { ...item } : null;
  }

  async listByOrganisation(
    organisationId: string,
    filters?: { role?: Role; status?: MembershipStatus }
  ): Promise<MembershipRecord[]> {
    const result: MembershipRecord[] = [];
    for (const item of this.itemsByKey.values()) {
      if (item.organisationId !== organisationId) continue;
      if (filters?.role && item.role !== filters.role) continue;
      if (filters?.status && item.status !== filters.status) continue;
      result.push({ ...item });
    }
    return result.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getByMembershipId(
    organisationId: string,
    membershipId: string
  ): Promise<MembershipRecord | null> {
    for (const item of this.itemsByKey.values()) {
      if (
        item.organisationId === organisationId &&
        item.membershipId === membershipId
      ) {
        return { ...item };
      }
    }
    return null;
  }

  async updateStatusAtomic(params: {
    organisationId: string;
    membershipId: string;
    nextStatus: "ACTIVE" | "SUSPENDED" | "REVOKED";
    actorId: string;
    reason?: string;
    auditEvent: AuditEventRecord;
    nowIso: string;
  }): Promise<MembershipRecord> {
    const existing = await this.getByMembershipId(
      params.organisationId,
      params.membershipId
    );
    if (!existing) {
      throw new AppError(404, "NOT_FOUND", "Membership was not found.");
    }

    if (
      existing.role === "SUPER_ADMIN" ||
      existing.organisationId === PLATFORM_ORGANISATION_ID
    ) {
      throw new AppError(
        403,
        "FORBIDDEN",
        "Platform administrator memberships cannot be modified via organisation routes."
      );
    }

    if (existing.status === "REVOKED" && params.nextStatus === "ACTIVE") {
      throw new AppError(
        409,
        "CONFLICT",
        "Revoked memberships cannot be reactivated; issue a fresh invitation."
      );
    }

    if (
      existing.role === "NGO_ADMIN" &&
      existing.status === "ACTIVE" &&
      params.nextStatus !== "ACTIVE"
    ) {
      const activeAdmins = (
        await this.listByOrganisation(params.organisationId, {
          role: "NGO_ADMIN",
          status: "ACTIVE"
        })
      ).length;
      if (activeAdmins <= 1) {
        throw new AppError(
          409,
          "CONFLICT",
          "Cannot suspend or revoke the last active NGO Admin in an organisation."
        );
      }
    }

    const updated: MembershipRecord = {
      ...existing,
      status: params.nextStatus,
      updatedAt: params.nowIso
    };
    this.seed(updated);
    await this.auditRepo.record(params.auditEvent);
    return { ...updated };
  }
}

export class InMemoryUploadRepository implements UploadRepository {
  private readonly byId = new Map<string, UploadRecord>();
  private readonly byKey = new Map<string, UploadRecord>();

  seed(record: UploadRecord): void {
    this.byId.set(record.uploadId, { ...record });
    this.byKey.set(record.s3Key, { ...record });
  }

  async create(record: UploadRecord): Promise<UploadRecord> {
    this.seed(record);
    return { ...record };
  }

  async getById(uploadId: string): Promise<UploadRecord | null> {
    const item = this.byId.get(uploadId);
    return item ? { ...item } : null;
  }

  async findByS3Key(s3Key: string): Promise<UploadRecord | null> {
    const item = this.byKey.get(s3Key);
    return item ? { ...item } : null;
  }

  markAttached(s3Key: string, orgId: string, nowIso: string): void {
    const item = this.byKey.get(s3Key);
    if (!item) return;
    this.seed({
      ...item,
      status: "ATTACHED",
      orgId,
      updatedAt: nowIso
    });
  }
}

export class InMemoryOrganisationRepository implements OrganisationRepository {
  private readonly orgsByKey = new Map<string, OrganisationRecord>();
  private readonly regUniqueKeys = new Set<string>();

  constructor(
    private readonly membershipRepo: InMemoryMembershipRepository,
    private readonly uploadRepo: InMemoryUploadRepository,
    private readonly auditRepo: InMemoryAuditRepository
  ) {}

  seed(org: OrganisationRecord): void {
    this.orgsByKey.set(`ORG#${org.organisationId}#META`, { ...org });
    if (org.registrationNumber?.trim()) {
      const unique = orgRegistrationUniqueKey(
        org.registrationType || "UNSPECIFIED",
        org.registrationNumber
      );
      this.regUniqueKeys.add(unique.PK);
    }
  }

  async getById(organisationId: string): Promise<OrganisationRecord | null> {
    const item = this.orgsByKey.get(`ORG#${organisationId}#META`);
    return item ? { ...item } : null;
  }

  async createApplicationAtomic(params: {
    organisation: OrganisationRecord;
    uploadIdsToAttach: string[];
    auditEvent: AuditEventRecord;
  }): Promise<OrganisationRecord> {
    const metaKey = `ORG#${params.organisation.organisationId}#META`;
    if (this.orgsByKey.has(metaKey)) {
      throw new AppError(409, "CONFLICT", "Organisation already exists.");
    }

    // Prevent duplicate or concurrent active/pending/suspended NGO registration per creator.
    // Re-application is permitted ONLY if prior application(s) were REJECTED.
    for (const existing of this.orgsByKey.values()) {
      if (
        existing.createdBy === params.organisation.createdBy &&
        (existing.status === "PENDING_REVIEW" ||
          existing.status === "NEEDS_INFO" ||
          existing.status === "APPROVED" ||
          existing.status === "SUSPENDED")
      ) {
        throw new AppError(
          409,
          "CONFLICT",
          existing.status === "NEEDS_INFO"
            ? "Your existing NGO application requires updates. Resubmit that application instead of registering a second NGO."
            : existing.status === "PENDING_REVIEW"
              ? "You already have an NGO application pending Super Admin review."
              : "This account already owns an NGO. One account may own only one NGO."
        );
      }
    }

    if (params.organisation.registrationNumber?.trim()) {
      const unique = orgRegistrationUniqueKey(
        params.organisation.registrationType || "UNSPECIFIED",
        params.organisation.registrationNumber
      );
      if (this.regUniqueKeys.has(unique.PK)) {
        throw new AppError(
          409,
          "CONFLICT",
          "An organisation with this registration number already exists."
        );
      }
      this.regUniqueKeys.add(unique.PK);
    }

    const stored = { ...params.organisation };
    this.orgsByKey.set(metaKey, stored);

    for (const key of params.organisation.evidenceKeys) {
      this.uploadRepo.markAttached(
        key,
        params.organisation.organisationId,
        params.organisation.updatedAt
      );
    }

    await this.auditRepo.record(params.auditEvent);
    return { ...stored };
  }

  async listByCreator(userId: string): Promise<OrganisationRecord[]> {
    const items: OrganisationRecord[] = [];
    for (const org of this.orgsByKey.values()) {
      if (org.createdBy === userId) {
        items.push({ ...org });
      }
    }
    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async listForAdminQueue(
    status?: OrganisationStatus
  ): Promise<OrganisationRecord[]> {
    const items: OrganisationRecord[] = [];
    for (const org of this.orgsByKey.values()) {
      if (status && org.status !== status) continue;
      items.push({ ...org });
    }
    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async resubmitApplicationAtomic(params: {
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
  }): Promise<OrganisationRecord> {
    const existing = await this.getById(params.organisationId);
    if (!existing) {
      throw new AppError(404, "NOT_FOUND", "Organisation application not found.");
    }
    if (existing.createdBy !== params.applicantId) {
      throw new AppError(
        403,
        "FORBIDDEN",
        "Only the owning applicant can resubmit this NGO application."
      );
    }
    if (existing.status !== "NEEDS_INFO") {
      throw new AppError(
        409,
        "CONFLICT",
        "Only applications in NEEDS_INFO status can be resubmitted."
      );
    }

    const updated: OrganisationRecord = {
      ...existing,
      name: params.patch.name ?? existing.name,
      registrationType:
        params.patch.registrationType ?? existing.registrationType,
      registrationNumber:
        params.patch.registrationNumber ?? existing.registrationNumber,
      representative: params.patch.representative ?? existing.representative,
      contact: {
        ...existing.contact,
        ...(params.patch.contact ?? {})
      },
      address: params.patch.address ?? existing.address,
      evidenceKeys: params.patch.evidenceKeys ?? existing.evidenceKeys,
      status: "PENDING_REVIEW",
      reviewReason: undefined,
      updatedAt: params.nowIso
    };

    this.orgsByKey.set(`ORG#${existing.organisationId}#META`, { ...updated });
    for (const key of updated.evidenceKeys) {
      this.uploadRepo.markAttached(key, updated.organisationId, params.nowIso);
    }
    await this.auditRepo.record(params.auditEvent);
    return { ...updated };
  }

  async reviewApplicationAtomic(params: {
    organisationId: string;
    decision: OrganisationReviewDecision;
    reviewerId: string;
    reason?: string;
    firstAdminMembership?: MembershipRecord;
    auditEvent: AuditEventRecord;
    nowIso: string;
  }): Promise<{ organisation: OrganisationRecord; membership?: MembershipRecord }> {
    const existing = await this.getById(params.organisationId);
    if (!existing) {
      throw new AppError(404, "NOT_FOUND", "Organisation was not found.");
    }

    if (params.decision === "SUSPEND") {
      if (existing.status !== "APPROVED") {
        throw new AppError(
          409,
          "CONFLICT",
          "Only APPROVED organisations can be suspended."
        );
      }
      const suspended: OrganisationRecord = {
        ...existing,
        status: "SUSPENDED",
        reviewReason: params.reason,
        updatedAt: params.nowIso
      };
      this.orgsByKey.set(`ORG#${existing.organisationId}#META`, suspended);
      await this.auditRepo.record(params.auditEvent);
      return { organisation: { ...suspended } };
    }

    if (existing.status !== "PENDING_REVIEW") {
      throw new AppError(
        409,
        "CONFLICT",
        "Organisation application is not awaiting initial review."
      );
    }

    if (params.decision === "APPROVE") {
      if (!params.firstAdminMembership) {
        throw new Error("firstAdminMembership is required for APPROVE.");
      }

      const existingMember =
        await this.membershipRepo.getAuthoritativeMembership({
          organisationId: existing.organisationId,
          userId: params.firstAdminMembership.userId,
          role: "NGO_ADMIN",
          scopeId: "ORGANISATION"
        });
      if (existingMember) {
        throw new AppError(
          409,
          "CONFLICT",
          "First NGO Admin membership already exists."
        );
      }

      const approved: OrganisationRecord = {
        ...existing,
        status: "APPROVED",
        approvedBy: params.reviewerId,
        reviewReason: params.reason,
        updatedAt: params.nowIso
      };

      this.orgsByKey.set(`ORG#${existing.organisationId}#META`, approved);
      this.membershipRepo.seed(params.firstAdminMembership);
      await this.auditRepo.record(params.auditEvent);
      return {
        organisation: { ...approved },
        membership: { ...params.firstAdminMembership }
      };
    }

    const nextStatus: OrganisationStatus =
      params.decision === "NEEDS_INFO" ? "NEEDS_INFO" : "REJECTED";
    const reviewed: OrganisationRecord = {
      ...existing,
      status: nextStatus,
      reviewReason: params.reason,
      updatedAt: params.nowIso
    };
    this.orgsByKey.set(`ORG#${existing.organisationId}#META`, reviewed);
    await this.auditRepo.record(params.auditEvent);
    return { organisation: { ...reviewed } };
  }
}

export class InMemoryCentreRepository implements CentreRepository {
  async saveLocation(record: CentreRecord, expected:string){const key="ORG#"+record.organisationId+"#CENTRE#"+record.centreId; if(this.items.get(key)?.updatedAt!==expected)throw new AppError(409,"CONFLICT","Reload the facility.");this.items.set(key,record)}
  private readonly items = new Map<string, CentreRecord>();

  constructor(
    private readonly orgRepo: InMemoryOrganisationRepository,
    private readonly auditRepo: InMemoryAuditRepository
  ) {}

  async create(
    centre: CentreRecord,
    auditEvent: AuditEventRecord
  ): Promise<CentreRecord> {
    this.items.set(`ORG#${centre.organisationId}#CENTRE#${centre.centreId}`, {
      ...centre
    });
    await this.auditRepo.record(auditEvent);
    return { ...centre };
  }

  async getById(
    organisationId: string,
    centreId: string
  ): Promise<CentreRecord | null> {
    const item = this.items.get(`ORG#${organisationId}#CENTRE#${centreId}`);
    return item ? { ...item } : null;
  }

  async listByOrganisation(organisationId: string): Promise<CentreRecord[]> {
    const result: CentreRecord[] = [];
    for (const item of this.items.values()) {
      if (item.organisationId === organisationId) {
        result.push({ ...item });
      }
    }
    return result.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  candidates(){return this.listPublicActive()}
  async listPublicActive(): Promise<CentreRecord[]> {
    const result: CentreRecord[] = [];
    for (const item of this.items.values()) {
      if (item.status !== "ACTIVE") continue;
      const org = await this.orgRepo.getById(item.organisationId);
      if (!org || org.status !== "APPROVED") continue;
      result.push({
        ...item,
        organisationName: org.name
      });
    }
    return result.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
}

export class InMemoryShelterRepository implements ShelterRepository {
  async saveLocation(record: ShelterRecord, expected:string){const key="ORG#"+record.organisationId+"#SHELTER#"+record.shelterId; if(this.items.get(key)?.updatedAt!==expected)throw new AppError(409,"CONFLICT","Reload the facility.");this.items.set(key,record)}
  private readonly items = new Map<string, ShelterRecord>();

  constructor(private readonly auditRepo: InMemoryAuditRepository) {}

  async create(
    shelter: ShelterRecord,
    auditEvent: AuditEventRecord
  ): Promise<ShelterRecord> {
    this.items.set(
      `ORG#${shelter.organisationId}#SHELTER#${shelter.shelterId}`,
      { ...shelter }
    );
    await this.auditRepo.record(auditEvent);
    return { ...shelter };
  }

  async getById(
    organisationId: string,
    shelterId: string
  ): Promise<ShelterRecord | null> {
    const item = this.items.get(`ORG#${organisationId}#SHELTER#${shelterId}`);
    return item ? { ...item } : null;
  }

  async listByOrganisation(organisationId: string): Promise<ShelterRecord[]> {
    const result: ShelterRecord[] = [];
    for (const item of this.items.values()) {
      if (item.organisationId === organisationId) {
        result.push({ ...item });
      }
    }
    return result.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
}

export class InMemoryInvitationRepository implements InvitationRepository {
  private readonly byInviteKey = new Map<string, InvitationRecord>();
  private readonly inviteKeyByTokenHash = new Map<string, string>();

  constructor(
    private readonly membershipRepo: InMemoryMembershipRepository,
    private readonly auditRepo: InMemoryAuditRepository
  ) {}

  async createAtomic(params: {
    invitation: InvitationRecord;
    tokenHash: string;
    auditEvent: AuditEventRecord;
  }): Promise<InvitationRecord> {
    const inviteKey = `ORG#${params.invitation.organisationId}#INVITE#${params.invitation.inviteId}`;
    this.byInviteKey.set(inviteKey, { ...params.invitation });
    this.inviteKeyByTokenHash.set(params.tokenHash, inviteKey);
    await this.auditRepo.record(params.auditEvent);
    return { ...params.invitation };
  }

  async listByOrganisation(
    organisationId: string,
    status?: InvitationStatus
  ): Promise<InvitationRecord[]> {
    const result: InvitationRecord[] = [];
    for (const item of this.byInviteKey.values()) {
      if (item.organisationId !== organisationId) continue;
      if (status && item.status !== status) continue;
      result.push({ ...item });
    }
    return result.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getByTokenHash(tokenHash: string): Promise<InvitationRecord | null> {
    const inviteKey = this.inviteKeyByTokenHash.get(tokenHash);
    if (!inviteKey) return null;
    const item = this.byInviteKey.get(inviteKey);
    return item ? { ...item } : null;
  }

  async acceptAtomic(params: {
    tokenHash: string;
    acceptorUserId: string;
    acceptorEmail: string;
    membership: MembershipRecord;
    auditEvent: AuditEventRecord;
    nowIso: string;
  }): Promise<MembershipRecord> {
    const inviteKey = this.inviteKeyByTokenHash.get(params.tokenHash);
    if (!inviteKey) {
      throw new AppError(404, "NOT_FOUND", "Invitation token is invalid.");
    }

    const invitation = this.byInviteKey.get(inviteKey);
    if (!invitation) {
      throw new AppError(404, "NOT_FOUND", "Invitation was not found.");
    }

    if (invitation.status !== "INVITED") {
      throw new AppError(
        409,
        "CONFLICT",
        "Invitation has already been accepted or revoked."
      );
    }

    if (Date.parse(invitation.expiresAt) <= Date.parse(params.nowIso)) {
      throw new AppError(400, "VALIDATION_ERROR", "Invitation has expired.");
    }

    if (
      invitation.email.trim().toLowerCase() !==
      params.acceptorEmail.trim().toLowerCase()
    ) {
      throw new AppError(
        403,
        "FORBIDDEN",
        "Verified account email does not match this invitation."
      );
    }

    const existingMembership =
      await this.membershipRepo.getAuthoritativeMembership({
        organisationId: invitation.organisationId,
        userId: params.acceptorUserId,
        role: invitation.role,
        scopeId: invitation.scopeId
      });
    if (existingMembership && existingMembership.status === "ACTIVE") {
      throw new AppError(
        409,
        "CONFLICT",
        "User already holds an active membership for this role and scope."
      );
    }

    this.byInviteKey.set(inviteKey, {
      ...invitation,
      status: "ACCEPTED",
      acceptedBy: params.acceptorUserId,
      updatedAt: params.nowIso
    });
    this.membershipRepo.seed(params.membership);
    await this.auditRepo.record(params.auditEvent);
    return { ...params.membership };
  }
}

export class InMemoryVolunteerApplicationRepository
  implements VolunteerApplicationRepository
{
  private readonly appsByKey = new Map<string, VolunteerApplicationRecord>();

  constructor(
    private readonly membershipRepo: InMemoryMembershipRepository,
    private readonly auditRepo: InMemoryAuditRepository
  ) {}

  async submitAtomic(params: {
    application: VolunteerApplicationRecord;
    auditEvent: AuditEventRecord;
  }): Promise<VolunteerApplicationRecord> {
    for (const existing of this.appsByKey.values()) {
      if (
        existing.organisationId === params.application.organisationId &&
        existing.userId === params.application.userId &&
        (existing.status === "PENDING" || existing.status === "APPROVED")
      ) {
        throw new AppError(
          409,
          "CONFLICT",
          "You already have a pending or approved volunteer application with this NGO."
        );
      }
    }

    this.appsByKey.set(
      `ORG#${params.application.organisationId}#VOLAPP#${params.application.applicationId}`,
      { ...params.application }
    );
    await this.auditRepo.record(params.auditEvent);
    return { ...params.application };
  }

  async listByApplicant(userId: string): Promise<VolunteerApplicationRecord[]> {
    const result: VolunteerApplicationRecord[] = [];
    for (const item of this.appsByKey.values()) {
      if (item.userId === userId) result.push({ ...item });
    }
    return result.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async listByOrganisation(
    organisationId: string,
    status?: VolunteerApplicationStatus
  ): Promise<VolunteerApplicationRecord[]> {
    const result: VolunteerApplicationRecord[] = [];
    for (const item of this.appsByKey.values()) {
      if (item.organisationId !== organisationId) continue;
      if (status && item.status !== status) continue;
      result.push({ ...item });
    }
    return result.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getById(
    organisationId: string,
    applicationId: string
  ): Promise<VolunteerApplicationRecord | null> {
    const item = this.appsByKey.get(
      `ORG#${organisationId}#VOLAPP#${applicationId}`
    );
    return item ? { ...item } : null;
  }

  async reviewAtomic(params: {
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
  }> {
    const existing = await this.getById(
      params.organisationId,
      params.applicationId
    );
    if (!existing) {
      throw new AppError(
        404,
        "NOT_FOUND",
        "Volunteer application was not found."
      );
    }

    if (existing.userId === params.reviewerId) {
      throw new AppError(
        403,
        "FORBIDDEN",
        "Users cannot approve or review their own volunteer application."
      );
    }

    if (existing.status !== "PENDING") {
      throw new AppError(
        409,
        "CONFLICT",
        "Volunteer application has already been reviewed."
      );
    }

    if (params.decision === "APPROVE") {
      if (!params.volunteerMembership) {
        throw new Error("volunteerMembership required for APPROVE");
      }
      const existingMem =
        await this.membershipRepo.getAuthoritativeMembership({
          organisationId: existing.organisationId,
          userId: existing.userId,
          role: "VOLUNTEER",
          scopeId: "ORGANISATION"
        });
      if (existingMem && existingMem.status === "ACTIVE") {
        throw new AppError(
          409,
          "CONFLICT",
          "User already holds an active volunteer membership."
        );
      }

      const updated: VolunteerApplicationRecord = {
        ...existing,
        status: "APPROVED",
        reviewedBy: params.reviewerId,
        reviewReason: params.reason,
        updatedAt: params.nowIso
      };
      this.appsByKey.set(
        `ORG#${existing.organisationId}#VOLAPP#${existing.applicationId}`,
        updated
      );
      this.membershipRepo.seed(params.volunteerMembership);
      await this.auditRepo.record(params.auditEvent);
      return {
        application: { ...updated },
        membership: { ...params.volunteerMembership }
      };
    }

    const rejected: VolunteerApplicationRecord = {
      ...existing,
      status: "REJECTED",
      reviewedBy: params.reviewerId,
      reviewReason: params.reason,
      updatedAt: params.nowIso
    };
    this.appsByKey.set(
      `ORG#${existing.organisationId}#VOLAPP#${existing.applicationId}`,
      rejected
    );
    await this.auditRepo.record(params.auditEvent);
    return { application: { ...rejected } };
  }
}

export class InMemoryAuditRepository implements AuditRepository {
  private readonly events: AuditEventRecord[] = [];

  async record(event: AuditEventRecord): Promise<void> {
    this.events.push({ ...event });
  }

  async listByOrgScope(orgScope: string): Promise<AuditEventRecord[]> {
    return this.events
      .filter((e) => e.orgScope === orgScope)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
}

export class InMemoryIdempotencyRepository implements IdempotencyRepository {
  private readonly records = new Map<string, IdempotencyRecord>();

  private keyFor(p: {
    actorId: string;
    orgScope: string;
    operation: string;
    idempotencyKey: string;
  }): string {
    return `${p.actorId}#${p.orgScope}#${p.operation}#${p.idempotencyKey}`;
  }

  async get(params: {
    actorId: string;
    orgScope: string;
    operation: string;
    idempotencyKey: string;
  }): Promise<IdempotencyRecord | null> {
    const item = this.records.get(this.keyFor(params));
    return item ? { ...item } : null;
  }

  async put(record: IdempotencyRecord): Promise<void> {
    this.records.set(this.keyFor(record), { ...record });
  }
}

export class InMemoryInventoryRepository implements InventoryRepository {
  readonly balances = new Map<string, InventoryBalanceRecord>();
  readonly movements: InventoryMovementRecord[] = [];

  private static balanceKey(
    organisationId: string,
    centreId: string,
    category: DonationCategory
  ): string {
    return `${organisationId}#${centreId}#${category}`;
  }

  async getBalance(
    organisationId: string,
    centreId: string,
    category: DonationCategory
  ): Promise<InventoryBalanceRecord | null> {
    const found = this.balances.get(
      InMemoryInventoryRepository.balanceKey(organisationId, centreId, category)
    );
    return found ? { ...found } : null;
  }

  setBalance(balance: InventoryBalanceRecord): void {
    this.balances.set(
      InMemoryInventoryRepository.balanceKey(
        balance.organisationId,
        balance.centreId,
        balance.category
      ),
      { ...balance }
    );
  }

  async listBalances(
    organisationId: string,
    filters?: { centreId?: string; category?: DonationCategory }
  ): Promise<InventoryBalanceRecord[]> {
    return [...this.balances.values()]
      .filter((b) => b.organisationId === organisationId)
      .filter((b) => (filters?.centreId ? b.centreId === filters.centreId : true))
      .filter((b) => (filters?.category ? b.category === filters.category : true))
      .map((b) => ({ ...b }));
  }

  async listMovements(
    organisationId: string,
    filters?: { centreId?: string; category?: DonationCategory }
  ): Promise<InventoryMovementRecord[]> {
    return this.movements
      .filter((m) => m.organisationId === organisationId)
      .filter((m) => (filters?.centreId ? m.centreId === filters.centreId : true))
      .filter((m) => (filters?.category ? m.category === filters.category : true))
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
      .map((m) => ({ ...m }));
  }
}

export class InMemoryDonationRepository implements DonationRepository {
  readonly donations = new Map<string, DonationRecord>();

  constructor(
    private readonly inventory: InMemoryInventoryRepository,
    private readonly audits: InMemoryAuditRepository,
    private readonly idempotency: InMemoryIdempotencyRepository
  ) {}

  private static key(organisationId: string, donationId: string): string {
    return `${organisationId}#${donationId}`;
  }

  private async checkIdempotencyReplay(idempotency: IdempotencyRecord): Promise<{
    replayed: true;
    storedStatusCode: number;
    storedResponseBody: unknown;
  } | null> {
    const existing = await this.idempotency.get({
      actorId: idempotency.actorId,
      orgScope: idempotency.orgScope,
      operation: idempotency.operation,
      idempotencyKey: idempotency.idempotencyKey
    });
    if (!existing) return null;
    if (existing.requestHash !== idempotency.requestHash) {
      throw new AppError(
        409,
        "IDEMPOTENCY_CONFLICT",
        "Idempotency-Key was reused with a different request payload."
      );
    }
    return {
      replayed: true,
      storedStatusCode: existing.statusCode,
      storedResponseBody: existing.responseBody
    };
  }

  async getById(
    organisationId: string,
    donationId: string
  ): Promise<DonationRecord | null> {
    const found = this.donations.get(
      InMemoryDonationRepository.key(organisationId, donationId)
    );
    return found ? { ...found } : null;
  }

  async findOwnedById(
    donorId: string,
    donationId: string
  ): Promise<DonationRecord | null> {
    for (const donation of this.donations.values()) {
      if (donation.donorId === donorId && donation.donationId === donationId) {
        return { ...donation };
      }
    }
    return null;
  }

  async listByDonor(
    donorId: string,
    filters?: { status?: DonationStatus; centreId?: string }
  ): Promise<DonationRecord[]> {
    return [...this.donations.values()]
      .filter((d) => d.donorId === donorId)
      .filter((d) => (filters?.status ? d.status === filters.status : true))
      .filter((d) =>
        filters?.centreId ? d.centreId === filters.centreId : true
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((d) => ({ ...d }));
  }

  async listByOrganisation(
    organisationId: string,
    filters?: { centreId?: string; status?: DonationStatus }
  ): Promise<DonationRecord[]> {
    return [...this.donations.values()]
      .filter((d) => d.organisationId === organisationId)
      .filter((d) => (filters?.centreId ? d.centreId === filters.centreId : true))
      .filter((d) => (filters?.status ? d.status === filters.status : true))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((d) => ({ ...d }));
  }

  async createPledgeAtomic(params: {
    donation: DonationRecord;
    auditEvent: AuditEventRecord;
    idempotency: IdempotencyRecord;
  }): Promise<DonationMutationResult> {
    const replay = await this.checkIdempotencyReplay(params.idempotency);
    if (replay) {
      return { donation: params.donation, ...replay };
    }
    const key = InMemoryDonationRepository.key(
      params.donation.organisationId,
      params.donation.donationId
    );
    if (this.donations.has(key)) {
      throw new AppError(409, "CONFLICT", "Duplicate donationId.");
    }
    this.donations.set(key, { ...params.donation });
    await this.audits.record(params.auditEvent);
    await this.idempotency.put(params.idempotency);
    return { donation: { ...params.donation } };
  }

  async cancelPledgeAtomic(params: {
    organisationId: string;
    donationId: string;
    donorId: string;
    cancelledAt: string;
    auditEvent: AuditEventRecord;
    idempotency: IdempotencyRecord;
  }): Promise<DonationMutationResult> {
    const replay = await this.checkIdempotencyReplay(params.idempotency);
    if (replay) {
      const existing = await this.getById(
        params.organisationId,
        params.donationId
      );
      return { donation: existing as DonationRecord, ...replay };
    }
    const key = InMemoryDonationRepository.key(
      params.organisationId,
      params.donationId
    );
    const current = this.donations.get(key);
    if (!current || current.donorId !== params.donorId) {
      throw new AppError(404, "NOT_FOUND", "Donation pledge not found.");
    }
    if (current.status !== "PLEDGED") {
      throw new AppError(
        409,
        "CONFLICT",
        "Only PLEDGED donations can be cancelled before physical receipt."
      );
    }
    const updated: DonationRecord = {
      ...current,
      status: "CLOSED",
      cancelledAt: params.cancelledAt,
      updatedAt: params.cancelledAt
    };
    this.donations.set(key, updated);
    await this.audits.record(params.auditEvent);
    await this.idempotency.put({
      ...params.idempotency,
      responseBody: { data: { donation: updated } }
    });
    return { donation: { ...updated } };
  }

  async createWalkInAtomic(params: {
    donation: DonationRecord;
    acceptedQty: number;
    movement: InventoryMovementRecord | null;
    auditEvent: AuditEventRecord;
    idempotency: IdempotencyRecord;
  }): Promise<DonationInspectionResult> {
    const replay = await this.checkIdempotencyReplay(params.idempotency);
    if (replay) {
      const balance =
        (await this.inventory.getBalance(
          params.donation.organisationId,
          params.donation.centreId,
          params.donation.category
        )) ??
        createEmptyInventoryBalance(
          params.donation.organisationId,
          params.donation.centreId,
          params.donation.category,
          params.donation.updatedAt,
          params.donation.centreName
        );
      return { donation: params.donation, balance, ...replay };
    }

    const key = InMemoryDonationRepository.key(
      params.donation.organisationId,
      params.donation.donationId
    );
    if (this.donations.has(key)) {
      throw new AppError(409, "CONFLICT", "Duplicate donationId.");
    }

    const existingBalance = await this.inventory.getBalance(
      params.donation.organisationId,
      params.donation.centreId,
      params.donation.category
    );
    const nextBalance = applyAcceptedInventoryDelta(existingBalance, {
      organisationId: params.donation.organisationId,
      centreId: params.donation.centreId,
      centreName: params.donation.centreName,
      category: params.donation.category,
      acceptedQty: params.acceptedQty,
      nowIso: params.donation.updatedAt
    });

    this.donations.set(key, { ...params.donation });
    if (params.acceptedQty > 0) {
      this.inventory.setBalance(nextBalance);
      if (params.movement) {
        this.inventory.movements.push({ ...params.movement });
      }
    }
    await this.audits.record(params.auditEvent);
    await this.idempotency.put({
      ...params.idempotency,
      responseBody: { data: { donation: params.donation, balance: nextBalance } }
    });
    return {
      donation: { ...params.donation },
      balance: { ...nextBalance }
    };
  }

  async inspectAndReceiveAtomic(params: {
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
  }): Promise<DonationInspectionResult> {
    const replay = await this.checkIdempotencyReplay(params.idempotency);
    if (replay) {
      const existing = await this.getById(
        params.organisationId,
        params.donationId
      );
      const centreId = existing?.centreId ?? params.expectedCentreId;
      const balance =
        (await this.inventory.getBalance(
          params.organisationId,
          centreId,
          "blankets"
        )) ??
        createEmptyInventoryBalance(
          params.organisationId,
          centreId,
          "blankets",
          params.nowIso
        );
      return { donation: existing as DonationRecord, balance, ...replay };
    }

    const key = InMemoryDonationRepository.key(
      params.organisationId,
      params.donationId
    );
    const current = this.donations.get(key);
    if (!current) {
      throw new AppError(404, "NOT_FOUND", "Donation not found.");
    }
    if (current.centreId !== params.expectedCentreId) {
      throw new AppError(
        403,
        "FORBIDDEN",
        "Donation does not belong to your assigned collection centre."
      );
    }
    if (current.status !== "PLEDGED") {
      throw new AppError(
        409,
        "CONFLICT",
        "Only PLEDGED donations can be inspected and received."
      );
    }

    const existingBalance = await this.inventory.getBalance(
      current.organisationId,
      current.centreId,
      current.category
    );
    const nextBalance = applyAcceptedInventoryDelta(existingBalance, {
      organisationId: current.organisationId,
      centreId: current.centreId,
      centreName: current.centreName,
      category: current.category,
      acceptedQty: params.acceptedQty,
      nowIso: params.nowIso
    });

    const updatedDonation: DonationRecord = {
      ...current,
      receivedQty: params.receivedQty,
      acceptedQty: params.acceptedQty,
      rejectedQty: params.rejectedQty,
      rejectionReason: params.rejectionReason,
      inspectionNotes: params.inspectionNotes,
      status: params.status,
      inspectedBy: params.inspectorId,
      inspectedAt: params.nowIso,
      updatedAt: params.nowIso
    };

    this.donations.set(key, updatedDonation);
    if (params.acceptedQty > 0) {
      this.inventory.setBalance(nextBalance);
      if (params.movement) {
        this.inventory.movements.push({ ...params.movement });
      }
    }
    await this.audits.record(params.auditEvent);
    await this.idempotency.put({
      ...params.idempotency,
      responseBody: {
        data: { donation: updatedDonation, balance: nextBalance }
      }
    });

    return {
      donation: { ...updatedDonation },
      balance: { ...nextBalance }
    };
  }
}

export class InMemoryShelterRequestRepository
  implements ShelterRequestRepository
{
  readonly requests = new Map<string, ShelterRequestRecord>();

  constructor(
    private readonly audits: InMemoryAuditRepository,
    private readonly idempotency: InMemoryIdempotencyRepository
  ) {}

  private static key(orgId: string, requestId: string): string {
    return `${orgId}#${requestId}`;
  }

  private async checkReplay(idempotency: IdempotencyRecord): Promise<{
    replayed: true;
    storedStatusCode: number;
    storedResponseBody: unknown;
  } | null> {
    const existing = await this.idempotency.get({
      actorId: idempotency.actorId,
      orgScope: idempotency.orgScope,
      operation: idempotency.operation,
      idempotencyKey: idempotency.idempotencyKey
    });
    if (!existing) return null;
    if (existing.requestHash !== idempotency.requestHash) {
      throw new AppError(
        409,
        "IDEMPOTENCY_CONFLICT",
        "Idempotency-Key was reused with a different payload."
      );
    }
    return {
      replayed: true,
      storedStatusCode: existing.statusCode,
      storedResponseBody: existing.responseBody
    };
  }

  async getById(
    organisationId: string,
    requestId: string
  ): Promise<ShelterRequestRecord | null> {
    const found = this.requests.get(
      InMemoryShelterRequestRepository.key(organisationId, requestId)
    );
    return found ? { ...found } : null;
  }

  async listByOrganisation(
    organisationId: string,
    filters?: { shelterId?: string; status?: ShelterRequestStatus }
  ): Promise<ShelterRequestRecord[]> {
    return [...this.requests.values()]
      .filter((r) => r.organisationId === organisationId)
      .filter((r) =>
        filters?.shelterId ? r.shelterId === filters.shelterId : true
      )
      .filter((r) => (filters?.status ? r.status === filters.status : true))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((r) => ({ ...r }));
  }

  async createAtomic(params: {
    request: ShelterRequestRecord;
    auditEvent: AuditEventRecord;
    idempotency: IdempotencyRecord;
  }): Promise<ShelterRequestMutationResult> {
    const replay = await this.checkReplay(params.idempotency);
    if (replay) return { request: params.request, ...replay };

    const key = InMemoryShelterRequestRepository.key(
      params.request.organisationId,
      params.request.requestId
    );
    if (this.requests.has(key)) {
      throw new AppError(409, "CONFLICT", "Duplicate shelter request.");
    }
    this.requests.set(key, { ...params.request });
    await this.audits.record(params.auditEvent);
    await this.idempotency.put(params.idempotency);
    return { request: { ...params.request } };
  }

  async reviewAtomic(params: {
    organisationId: string;
    requestId: string;
    decision: ShelterRequestReviewDecision;
    approvedQty: number;
    reviewerId: string;
    reason?: string;
    nowIso: string;
    auditEvent: AuditEventRecord;
    idempotency: IdempotencyRecord;
  }): Promise<ShelterRequestMutationResult> {
    const replay = await this.checkReplay(params.idempotency);
    if (replay) {
      const existing = await this.getById(
        params.organisationId,
        params.requestId
      );
      return { request: existing as ShelterRequestRecord, ...replay };
    }

    const key = InMemoryShelterRequestRepository.key(
      params.organisationId,
      params.requestId
    );
    const current = this.requests.get(key);
    if (!current) {
      throw new AppError(404, "NOT_FOUND", "Shelter request not found.");
    }
    if (current.status !== "SUBMITTED") {
      throw new AppError(
        409,
        "CONFLICT",
        "Only SUBMITTED shelter requests can be reviewed."
      );
    }

    const nextStatus: ShelterRequestStatus =
      params.decision === "APPROVE"
        ? "APPROVED"
        : params.decision === "PARTIALLY_APPROVE"
          ? "PARTIALLY_APPROVED"
          : "REJECTED";
    const updated: ShelterRequestRecord = {
      ...current,
      approvedQty: params.decision === "REJECT" ? 0 : params.approvedQty,
      status: nextStatus,
      reason: params.reason ?? current.reason,
      reviewedBy: params.reviewerId,
      reviewedAt: params.nowIso,
      updatedAt: params.nowIso
    };
    this.requests.set(key, updated);
    await this.audits.record(params.auditEvent);
    await this.idempotency.put({
      ...params.idempotency,
      responseBody: { data: { request: updated } }
    });
    return { request: { ...updated } };
  }

  async cancelUnallocatedAtomic(params: {
    organisationId: string;
    requestId: string;
    actorId: string;
    expectedShelterId?: string;
    reason?: string;
    nowIso: string;
    auditEvent: AuditEventRecord;
    idempotency: IdempotencyRecord;
  }): Promise<ShelterRequestMutationResult> {
    const replay = await this.checkReplay(params.idempotency);
    if (replay) {
      const existing = await this.getById(
        params.organisationId,
        params.requestId
      );
      return { request: existing as ShelterRequestRecord, ...replay };
    }

    const key = InMemoryShelterRequestRepository.key(
      params.organisationId,
      params.requestId
    );
    const current = this.requests.get(key);
    if (!current) {
      throw new AppError(404, "NOT_FOUND", "Shelter request not found.");
    }
    if (
      params.expectedShelterId &&
      current.shelterId !== params.expectedShelterId
    ) {
      throw new AppError(
        403,
        "FORBIDDEN",
        "Shelter request does not belong to your assigned shelter."
      );
    }
    if (
      current.status !== "SUBMITTED" &&
      current.status !== "APPROVED" &&
      current.status !== "PARTIALLY_APPROVED"
    ) {
      throw new AppError(
        409,
        "CONFLICT",
        "Only SUBMITTED, APPROVED, or PARTIALLY_APPROVED requests can be cancelled."
      );
    }
    if (current.allocatedQty > 0 && current.approvedQty <= current.allocatedQty) {
      throw new AppError(
        409,
        "CONFLICT",
        "Request has no unallocated remaining quantity; cancel eligible pre-handover allocations first."
      );
    }

    const cancellingRemainderOnly = current.allocatedQty > 0;
    const nextStatus: ShelterRequestStatus = cancellingRemainderOnly
      ? current.fulfilledQty >= current.allocatedQty
        ? "FULFILLED"
        : "PARTIALLY_APPROVED"
      : "CANCELLED";

    const updated: ShelterRequestRecord = {
      ...current,
      approvedQty: cancellingRemainderOnly ? current.allocatedQty : 0,
      status: nextStatus,
      reason: params.reason ?? current.reason,
      cancelledBy: params.actorId,
      cancelledAt: params.nowIso,
      updatedAt: params.nowIso
    };
    this.requests.set(key, updated);
    await this.audits.record(params.auditEvent);
    await this.idempotency.put({
      ...params.idempotency,
      responseBody: { data: { request: updated } }
    });
    return { request: { ...updated } };
  }
}

export class InMemoryPickupTaskRepository implements PickupTaskRepository {
  readonly tasks = new Map<string, PickupTaskRecord>();
  private allocationsRef?: InMemoryAllocationRepository;

  constructor(
    private readonly inventory: InMemoryInventoryRepository,
    private readonly audits: InMemoryAuditRepository,
    private readonly idempotency: InMemoryIdempotencyRepository
  ) {}

  bindAllocations(allocations: InMemoryAllocationRepository): void {
    this.allocationsRef = allocations;
  }

  static key(orgId: string, taskId: string): string {
    return `${orgId}#${taskId}`;
  }

  private async checkReplay(idempotency: IdempotencyRecord): Promise<{
    replayed: true;
    storedStatusCode: number;
    storedResponseBody: unknown;
  } | null> {
    const existing = await this.idempotency.get({
      actorId: idempotency.actorId,
      orgScope: idempotency.orgScope,
      operation: idempotency.operation,
      idempotencyKey: idempotency.idempotencyKey
    });
    if (!existing) return null;
    if (existing.requestHash !== idempotency.requestHash) {
      throw new AppError(
        409,
        "IDEMPOTENCY_CONFLICT",
        "Idempotency-Key was reused with a different request payload."
      );
    }
    return {
      replayed: true,
      storedStatusCode: existing.statusCode,
      storedResponseBody: existing.responseBody
    };
  }

  async getById(
    organisationId: string,
    taskId: string
  ): Promise<PickupTaskRecord | null> {
    const found = this.tasks.get(
      InMemoryPickupTaskRepository.key(organisationId, taskId)
    );
    return found ? { ...found } : null;
  }

  async listByOrganisation(
    organisationId: string,
    filters?: {
      status?: PickupTaskStatus;
      centreId?: string;
      shelterId?: string;
      volunteerId?: string;
    }
  ): Promise<PickupTaskRecord[]> {
    return [...this.tasks.values()]
      .filter((t) => t.organisationId === organisationId)
      .filter((t) => (filters?.status ? t.status === filters.status : true))
      .filter((t) =>
        filters?.centreId ? t.centreId === filters.centreId : true
      )
      .filter((t) =>
        filters?.shelterId ? t.shelterId === filters.shelterId : true
      )
      .filter((t) =>
        filters?.volunteerId ? t.volunteerId === filters.volunteerId : true
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((t) => ({ ...t }));
  }

  async claimAtomic(params: {
    organisationId: string;
    taskId: string;
    volunteerId: string;
    nowIso: string;
    claimExpiresAt: string;
    auditEvent: AuditEventRecord;
    idempotency: IdempotencyRecord;
  }): Promise<PickupTaskMutationResult> {
    const replay = await this.checkReplay(params.idempotency);
    if (replay) {
      return { task: {} as PickupTaskRecord, ...replay };
    }

    const key = InMemoryPickupTaskRepository.key(
      params.organisationId,
      params.taskId
    );
    const current = this.tasks.get(key);
    if (!current) {
      throw new AppError(404, "NOT_FOUND", "Pickup task not found.");
    }

    const claimExpired =
      current.status === "CLAIMED" &&
      current.claimExpiresAt !== undefined &&
      current.claimExpiresAt <= params.nowIso;

    if (current.status !== "AVAILABLE" && !claimExpired) {
      throw new AppError(
        409,
        "CONFLICT",
        current.status === "CLAIMED"
          ? "Pickup task is already claimed by another volunteer."
          : `Pickup task cannot be claimed while in status ${current.status}.`
      );
    }

    const nextTask: PickupTaskRecord = {
      ...current,
      status: "CLAIMED",
      volunteerId: params.volunteerId,
      claimedAt: params.nowIso,
      claimExpiresAt: params.claimExpiresAt,
      updatedAt: params.nowIso
    };
    this.tasks.set(key, nextTask);
    await this.audits.record(params.auditEvent);
    await this.idempotency.put({
      ...params.idempotency,
      responseBody: { data: { task: nextTask } }
    });
    return { task: { ...nextTask } };
  }

  async releaseAtomic(params: {
    organisationId: string;
    taskId: string;
    actorId: string;
    allowAnyClaimingVolunteer: boolean;
    reason?: string;
    nowIso: string;
    auditEvent: AuditEventRecord;
    idempotency: IdempotencyRecord;
  }): Promise<PickupTaskMutationResult> {
    const replay = await this.checkReplay(params.idempotency);
    if (replay) {
      return { task: {} as PickupTaskRecord, ...replay };
    }

    const key = InMemoryPickupTaskRepository.key(
      params.organisationId,
      params.taskId
    );
    const current = this.tasks.get(key);
    if (!current) {
      throw new AppError(404, "NOT_FOUND", "Pickup task not found.");
    }
    if (current.status !== "CLAIMED") {
      throw new AppError(
        409,
        "CONFLICT",
        "Only CLAIMED tasks prior to physical handover can be released."
      );
    }
    if (
      !params.allowAnyClaimingVolunteer &&
      current.volunteerId !== params.actorId
    ) {
      throw new AppError(
        403,
        "FORBIDDEN",
        "Only the claiming volunteer or an NGO Admin can release this task."
      );
    }

    const nextTask: PickupTaskRecord = {
      ...current,
      status: "AVAILABLE",
      volunteerId: undefined,
      claimedAt: undefined,
      claimExpiresAt: undefined,
      updatedAt: params.nowIso
    };
    this.tasks.set(key, nextTask);
    await this.audits.record(params.auditEvent);
    await this.idempotency.put({
      ...params.idempotency,
      responseBody: { data: { task: nextTask } }
    });
    return { task: { ...nextTask } };
  }

  async confirmHandoverAtomic(params: {
    organisationId: string;
    taskId: string;
    expectedCentreId: string;
    actorId: string;
    handoverNotes?: string;
    nowIso: string;
    movement: InventoryMovementRecord;
    auditEvent: AuditEventRecord;
    idempotency: IdempotencyRecord;
  }): Promise<PickupHandoverResult> {
    const replay = await this.checkReplay(params.idempotency);
    if (replay) {
      return {
        task: {} as PickupTaskRecord,
        allocation: {} as AllocationRecord,
        balance: {} as InventoryBalanceRecord,
        ...replay
      };
    }

    const key = InMemoryPickupTaskRepository.key(
      params.organisationId,
      params.taskId
    );
    const currentTask = this.tasks.get(key);
    if (!currentTask) {
      throw new AppError(404, "NOT_FOUND", "Pickup task not found.");
    }
    if (currentTask.centreId !== params.expectedCentreId) {
      throw new AppError(
        403,
        "FORBIDDEN",
        "You can only confirm handover for pickup tasks at your assigned centre."
      );
    }
    if (
      currentTask.status === "IN_TRANSIT" ||
      currentTask.status === "DELIVERED"
    ) {
      throw new AppError(
        409,
        "CONFLICT",
        "Physical handover has already been confirmed for this task."
      );
    }
    if (currentTask.status !== "CLAIMED" || !currentTask.volunteerId) {
      throw new AppError(
        409,
        "CONFLICT",
        "Pickup task must be actively claimed by a volunteer before handover."
      );
    }
    if (
      !currentTask.claimExpiresAt ||
      currentTask.claimExpiresAt <= params.nowIso
    ) {
      throw new AppError(
        409,
        "CONFLICT",
        "Volunteer claim has expired. A volunteer must hold an active claim before physical handover."
      );
    }

    const allocKey = `${params.organisationId}#${currentTask.allocationId}`;
    const currentAlloc = this.allocationsRef?.allocations.get(allocKey);
    if (!currentAlloc) {
      throw new AppError(404, "NOT_FOUND", "Associated allocation not found.");
    }
    if (currentAlloc.status !== "RESERVED") {
      throw new AppError(
        409,
        "CONFLICT",
        "Associated allocation is no longer in RESERVED state."
      );
    }

    const balance = await this.inventory.getBalance(
      params.organisationId,
      currentTask.centreId,
      currentTask.category
    );
    const nextBalance = applyHandoverInventoryDelta(balance, {
      qty: currentTask.quantity,
      nowIso: params.nowIso
    });

    const nextTask: PickupTaskRecord = {
      ...currentTask,
      status: "IN_TRANSIT",
      claimExpiresAt: undefined,
      pickedUpAt: params.nowIso,
      handoverConfirmedBy: params.actorId,
      ...(params.handoverNotes !== undefined
        ? { handoverNotes: params.handoverNotes }
        : {}),
      updatedAt: params.nowIso
    };
    const nextAlloc: AllocationRecord = {
      ...currentAlloc,
      status: "PICKUP_IN_PROGRESS",
      updatedAt: params.nowIso
    };

    this.inventory.setBalance(nextBalance);
    this.tasks.set(key, nextTask);
    this.allocationsRef!.allocations.set(allocKey, nextAlloc);
    this.inventory.movements.push({ ...params.movement });
    await this.audits.record(params.auditEvent);
    await this.idempotency.put({
      ...params.idempotency,
      responseBody: {
        data: {
          task: nextTask,
          allocation: nextAlloc,
          balance: nextBalance
        }
      }
    });

    return {
      task: { ...nextTask },
      allocation: { ...nextAlloc },
      balance: { ...nextBalance }
    };
  }
}

export class InMemoryDeliveryVerificationRepository
  implements DeliveryVerificationRepository
{
  readonly verifications = new Map<string, DeliveryVerificationRecord>();

  constructor(
    private readonly tasks: InMemoryPickupTaskRepository,
    private readonly allocations: InMemoryAllocationRepository,
    private readonly requests: InMemoryShelterRequestRepository,
    private readonly inventory: InMemoryInventoryRepository,
    private readonly audits: InMemoryAuditRepository,
    private readonly idempotency: InMemoryIdempotencyRepository
  ) {}

  static key(orgId: string, taskId: string): string {
    return `${orgId}#${taskId}`;
  }

  async getByTaskId(
    organisationId: string,
    taskId: string
  ): Promise<DeliveryVerificationRecord | null> {
    const found = this.verifications.get(
      InMemoryDeliveryVerificationRepository.key(organisationId, taskId)
    );
    return found ? { ...found } : null;
  }

  async requestOtpAtomic(params: {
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
  }> {
    const priorIdemp = await this.idempotency.get({
      actorId: params.idempotency.actorId,
      orgScope: params.idempotency.orgScope,
      operation: params.idempotency.operation,
      idempotencyKey: params.idempotency.idempotencyKey
    });
    if (priorIdemp) {
      if (priorIdemp.requestHash !== params.idempotency.requestHash) {
        throw new AppError(
          409,
          "IDEMPOTENCY_CONFLICT",
          "Idempotency-Key was reused with a different request payload."
        );
      }
      return {
        verification: {} as DeliveryVerificationRecord,
        replayed: true,
        storedStatusCode: priorIdemp.statusCode,
        storedResponseBody: priorIdemp.responseBody
      };
    }

    const task = await this.tasks.getById(params.organisationId, params.taskId);
    if (!task) {
      throw new AppError(404, "NOT_FOUND", "Delivery task not found.");
    }
    if (task.volunteerId !== params.volunteerId) {
      throw new AppError(
        403,
        "FORBIDDEN",
        "Only the assigned volunteer can request a delivery OTP."
      );
    }
    if (task.status === "DELIVERED") {
      throw new AppError(
        409,
        "CONFLICT",
        "Delivery has already been completed."
      );
    }
    if (task.status !== "IN_TRANSIT") {
      throw new AppError(
        409,
        "CONFLICT",
        "Delivery OTP can only be requested after physical centre handover (IN_TRANSIT)."
      );
    }

    const key = InMemoryDeliveryVerificationRepository.key(
      params.organisationId,
      params.taskId
    );
    const existing = this.verifications.get(key);
    if (existing) {
      if (existing.status === "VERIFIED") {
        throw new AppError(
          409,
          "CONFLICT",
          "Delivery has already been verified."
        );
      }
      if (
        existing.status === "LOCKED" ||
        existing.attemptCount >= existing.maxAttempts
      ) {
        throw new AppError(
          429,
          "OTP_LOCKED",
          "Delivery verification is locked after maximum failed attempts."
        );
      }
    }

    const hasUnexpiredActive =
      existing?.status === "ACTIVE" &&
      Boolean(existing.expiresAt) &&
      params.nowIso <= existing.expiresAt!;

    if (existing && (existing.status === "REQUESTED" || hasUnexpiredActive)) {
      await this.idempotency.put({
        ...params.idempotency,
        statusCode: 200,
        responseBody: {
          data: {
            taskId: existing.taskId,
            status: existing.status,
            requestedBy: existing.requestedBy ?? params.volunteerId,
            requestedAt: existing.requestedAt ?? existing.updatedAt,
            ...(hasUnexpiredActive && existing.expiresAt
              ? { expiresAt: existing.expiresAt }
              : {})
          }
        }
      });
      return { verification: { ...existing } };
    }

    const nextVerification: DeliveryVerificationRecord = {
      taskId: params.taskId,
      organisationId: params.organisationId,
      shelterId: task.shelterId,
      requestedBy: params.volunteerId,
      requestedAt: params.nowIso,
      attemptCount: 0,
      maxAttempts: 5,
      status: "REQUESTED",
      updatedAt: params.nowIso
    };
    this.verifications.set(key, nextVerification);
    await this.audits.record(params.auditEvent);
    await this.idempotency.put({
      ...params.idempotency,
      statusCode: 200,
      responseBody: {
        data: {
          taskId: nextVerification.taskId,
          status: nextVerification.status,
          requestedBy: nextVerification.requestedBy,
          requestedAt: nextVerification.requestedAt
        }
      }
    });
    return { verification: { ...nextVerification } };
  }

  async generateOtpAtomic(params: {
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
  }): Promise<{ verification: DeliveryVerificationRecord; regenerated: boolean }> {
    const priorIdemp = await this.idempotency.get({
      actorId: params.idempotency.actorId,
      orgScope: params.idempotency.orgScope,
      operation: params.idempotency.operation,
      idempotencyKey: params.idempotency.idempotencyKey
    });
    if (priorIdemp) {
      if (priorIdemp.requestHash !== params.idempotency.requestHash) {
        throw new AppError(
          409,
          "IDEMPOTENCY_CONFLICT",
          "Idempotency-Key was reused with a different request payload."
        );
      }
      throw new AppError(
        409,
        "CONFLICT",
        "One-time delivery OTP was already generated for this request key; use a fresh Idempotency-Key to regenerate."
      );
    }

    const task = await this.tasks.getById(params.organisationId, params.taskId);
    if (!task) {
      throw new AppError(404, "NOT_FOUND", "Delivery task not found.");
    }
    if (task.shelterId !== params.shelterId) {
      throw new AppError(
        403,
        "FORBIDDEN",
        "Only an active manager of the destination shelter can generate a delivery OTP."
      );
    }
    if (task.status === "DELIVERED") {
      throw new AppError(
        409,
        "CONFLICT",
        "Delivery has already been completed."
      );
    }
    if (task.status !== "IN_TRANSIT" || !task.volunteerId) {
      throw new AppError(
        409,
        "CONFLICT",
        "Delivery OTP can only be generated after physical centre handover (IN_TRANSIT)."
      );
    }

    const key = InMemoryDeliveryVerificationRepository.key(
      params.organisationId,
      params.taskId
    );
    const existing = this.verifications.get(key);
    if (!existing) {
      throw new AppError(
        409,
        "OTP_NOT_REQUESTED",
        "The assigned volunteer must arrive and request a delivery OTP before you can generate one."
      );
    }
    if (existing.status === "VERIFIED") {
      throw new AppError(
        409,
        "CONFLICT",
        "Delivery has already been verified."
      );
    }
    if (
      existing.status === "LOCKED" ||
      existing.attemptCount >= existing.maxAttempts
    ) {
      throw new AppError(
        429,
        "OTP_LOCKED",
        "Delivery verification is locked after maximum failed attempts."
      );
    }

    const wasActive = existing.status === "ACTIVE";
    if (wasActive && existing.expiresAt) {
      const nowMs = Date.parse(params.nowIso);
      const expMs = Date.parse(existing.expiresAt);
      if (nowMs <= expMs && !params.regenerate) {
        throw new AppError(
          409,
          "OTP_ALREADY_ACTIVE",
          "An active delivery OTP was already generated and is awaiting volunteer entry. Use Regenerate OTP to replace it."
        );
      }
      if (params.regenerate && nowMs <= expMs && existing.issuedAt) {
        const issuedMs = Date.parse(existing.issuedAt);
        if (nowMs - issuedMs < params.cooldownMs) {
          throw new AppError(
            429,
            "RATE_LIMITED",
            "A delivery OTP was recently generated. Please wait 30 seconds before regenerating."
          );
        }
      }
    }

    const nextVerification: DeliveryVerificationRecord = {
      taskId: params.taskId,
      organisationId: params.organisationId,
      shelterId: task.shelterId,
      otpHash: params.otpHash,
      requestedBy: existing.requestedBy ?? task.volunteerId,
      requestedAt: existing.requestedAt ?? existing.updatedAt,
      issuedBy: params.shelterManagerId,
      issuedAt: params.nowIso,
      expiresAt: params.expiresAt,
      attemptCount: 0,
      maxAttempts: 5,
      status: "ACTIVE",
      updatedAt: params.nowIso
    };
    this.verifications.set(key, nextVerification);
    await this.audits.record(params.auditEvent);
    await this.idempotency.put({
      ...params.idempotency,
      responseBody: {
        data: {
          taskId: params.taskId,
          expiresAt: params.expiresAt,
          regenerated: wasActive,
          redacted: true
        }
      }
    });
    return { verification: { ...nextVerification }, regenerated: wasActive };
  }

  async verifyOtpAndDeliverAtomic(params: {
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
  }): Promise<DeliveryVerifyResult> {
    const existingIdemp = await this.idempotency.get({
      actorId: params.idempotency.actorId,
      orgScope: params.idempotency.orgScope,
      operation: params.idempotency.operation,
      idempotencyKey: params.idempotency.idempotencyKey
    });
    if (existingIdemp) {
      if (existingIdemp.requestHash !== params.idempotency.requestHash) {
        throw new AppError(
          409,
          "IDEMPOTENCY_CONFLICT",
          "Idempotency-Key was reused with a different request payload."
        );
      }
      return {
        task: {} as PickupTaskRecord,
        allocation: {} as AllocationRecord,
        request: {} as ShelterRequestRecord,
        balance: {} as InventoryBalanceRecord,
        replayed: true,
        storedStatusCode: existingIdemp.statusCode,
        storedResponseBody: existingIdemp.responseBody
      };
    }

    const taskKey = InMemoryPickupTaskRepository.key(
      params.organisationId,
      params.taskId
    );
    const currentTask = this.tasks.tasks.get(taskKey);
    if (!currentTask) {
      throw new AppError(404, "NOT_FOUND", "Delivery task not found.");
    }
    if (currentTask.volunteerId !== params.expectedVolunteerId) {
      throw new AppError(
        403,
        "FORBIDDEN",
        "Only the assigned volunteer can submit the delivery OTP to complete this delivery."
      );
    }
    if (currentTask.status === "DELIVERED") {
      throw new AppError(
        409,
        "CONFLICT",
        "This delivery has already been verified and completed."
      );
    }
    if (currentTask.status !== "IN_TRANSIT" || !currentTask.volunteerId) {
      throw new AppError(
        409,
        "CONFLICT",
        "Delivery verification is only permitted while the task is IN_TRANSIT."
      );
    }

    const vKey = InMemoryDeliveryVerificationRepository.key(
      params.organisationId,
      params.taskId
    );
    const verification = this.verifications.get(vKey);
    if (
      !verification ||
      verification.status === "REQUESTED" ||
      !verification.otpHash ||
      !verification.expiresAt
    ) {
      throw new AppError(
        400,
        "OTP_INVALID",
        "No active delivery OTP has been generated yet. Ask the destination shelter manager to generate and share the 6-digit code."
      );
    }
    if (verification.status === "VERIFIED") {
      throw new AppError(
        409,
        "CONFLICT",
        "This delivery verification code has already been used."
      );
    }
    if (
      verification.status === "LOCKED" ||
      verification.attemptCount >= verification.maxAttempts
    ) {
      throw new AppError(
        429,
        "OTP_LOCKED",
        "Maximum 5 verification attempts exceeded. Contact your NGO administrator."
      );
    }
    if (params.nowIso > verification.expiresAt) {
      throw new AppError(
        400,
        "OTP_EXPIRED",
        "This delivery verification code has expired after 10 minutes. Ask the shelter manager to regenerate a fresh code."
      );
    }

    const matched = params.timingSafeMatch(
      params.candidateOtpHash,
      verification.otpHash
    );
    if (!matched) {
      const nextAttempts = verification.attemptCount + 1;
      const locked = nextAttempts >= verification.maxAttempts;
      const nextStatus: DeliveryVerificationStatus = locked
        ? "LOCKED"
        : "ACTIVE";
      this.verifications.set(vKey, {
        ...verification,
        attemptCount: nextAttempts,
        status: nextStatus,
        ...(locked ? { lockedAt: params.nowIso } : {}),
        updatedAt: params.nowIso
      });
      await this.audits.record(params.failedAuditEvent);

      if (locked) {
        throw new AppError(
          429,
          "OTP_LOCKED",
          "Incorrect verification code. Maximum 5 attempts reached; verification is now locked."
        );
      }
      throw new AppError(
        400,
        "OTP_INVALID",
        `Incorrect verification code. ${verification.maxAttempts - nextAttempts} attempt(s) remaining.`
      );
    }

    const allocKey = `${params.organisationId}#${currentTask.allocationId}`;
    const currentAlloc = this.allocations.allocations.get(allocKey);
    if (!currentAlloc || currentAlloc.status !== "PICKUP_IN_PROGRESS") {
      throw new AppError(
        409,
        "CONFLICT",
        "Associated allocation is not ready for delivery completion."
      );
    }
    const reqKey = `${params.organisationId}#${currentTask.requestId}`;
    const request = this.requests.requests.get(reqKey);
    if (!request) {
      throw new AppError(404, "NOT_FOUND", "Associated shelter request not found.");
    }

    const balance = await this.inventory.getBalance(
      params.organisationId,
      currentTask.centreId,
      currentTask.category
    );
    const nextBalance = applyDeliveryInventoryDelta(balance, {
      qty: currentTask.quantity,
      nowIso: params.nowIso
    });
    const nextFulfilled = request.fulfilledQty + currentTask.quantity;
    const nextReqStatus: ShelterRequestStatus =
      nextFulfilled >= request.approvedQty &&
      (request.status === "APPROVED" ||
        request.status === "PARTIALLY_APPROVED")
        ? "FULFILLED"
        : request.status;

    const nextTask: PickupTaskRecord = {
      ...currentTask,
      status: "DELIVERED",
      deliveredAt: params.nowIso,
      verifiedBy: params.actorId,
      updatedAt: params.nowIso
    };
    const nextAlloc: AllocationRecord = {
      ...currentAlloc,
      status: "DELIVERED",
      updatedAt: params.nowIso
    };
    const nextRequest: ShelterRequestRecord = {
      ...request,
      fulfilledQty: nextFulfilled,
      status: nextReqStatus,
      updatedAt: params.nowIso
    };

    this.verifications.set(vKey, {
      ...verification,
      status: "VERIFIED",
      verifiedBy: params.actorId,
      verifiedAt: params.nowIso,
      updatedAt: params.nowIso
    });
    this.tasks.tasks.set(taskKey, nextTask);
    this.allocations.allocations.set(allocKey, nextAlloc);
    this.requests.requests.set(reqKey, nextRequest);
    this.inventory.setBalance(nextBalance);
    this.inventory.movements.push({ ...params.movement });
    await this.audits.record(params.verifiedAuditEvent);
    await this.idempotency.put({
      ...params.idempotency,
      responseBody: {
        data: {
          task: nextTask,
          allocation: nextAlloc,
          request: nextRequest,
          balance: nextBalance
        }
      }
    });

    return {
      task: { ...nextTask },
      allocation: { ...nextAlloc },
      request: { ...nextRequest },
      balance: { ...nextBalance }
    };
  }
}

export class InMemoryAllocationRepository implements AllocationRepository {
  readonly allocations = new Map<string, AllocationRecord>();

  constructor(
    private readonly requests: InMemoryShelterRequestRepository,
    private readonly inventory: InMemoryInventoryRepository,
    private readonly tasks: InMemoryPickupTaskRepository,
    private readonly audits: InMemoryAuditRepository,
    private readonly idempotency: InMemoryIdempotencyRepository
  ) {}

  private static key(orgId: string, allocationId: string): string {
    return `${orgId}#${allocationId}`;
  }

  private async checkReplay(idempotency: IdempotencyRecord): Promise<{
    replayed: true;
    storedStatusCode: number;
    storedResponseBody: unknown;
  } | null> {
    const existing = await this.idempotency.get({
      actorId: idempotency.actorId,
      orgScope: idempotency.orgScope,
      operation: idempotency.operation,
      idempotencyKey: idempotency.idempotencyKey
    });
    if (!existing) return null;
    if (existing.requestHash !== idempotency.requestHash) {
      throw new AppError(
        409,
        "IDEMPOTENCY_CONFLICT",
        "Idempotency-Key was reused with a different payload."
      );
    }
    return {
      replayed: true,
      storedStatusCode: existing.statusCode,
      storedResponseBody: existing.responseBody
    };
  }

  async getById(
    organisationId: string,
    allocationId: string
  ): Promise<AllocationRecord | null> {
    const found = this.allocations.get(
      InMemoryAllocationRepository.key(organisationId, allocationId)
    );
    return found ? { ...found } : null;
  }

  async listByOrganisation(
    organisationId: string,
    filters?: { requestId?: string; centreId?: string; status?: AllocationStatus }
  ): Promise<AllocationRecord[]> {
    return [...this.allocations.values()]
      .filter((a) => a.organisationId === organisationId)
      .filter((a) =>
        filters?.requestId ? a.requestId === filters.requestId : true
      )
      .filter((a) => (filters?.centreId ? a.centreId === filters.centreId : true))
      .filter((a) => (filters?.status ? a.status === filters.status : true))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((a) => ({ ...a }));
  }

  async allocateAtomic(params: {
    allocation: AllocationRecord;
    task: PickupTaskRecord;
    movement: InventoryMovementRecord;
    auditEvent: AuditEventRecord;
    idempotency: IdempotencyRecord;
  }): Promise<AllocationCommitResult> {
    const replay = await this.checkReplay(params.idempotency);
    if (replay) {
      return {
        allocation: params.allocation,
        task: params.task,
        balance: {} as InventoryBalanceRecord,
        request: {} as ShelterRequestRecord,
        ...replay
      };
    }

    const { allocation, task } = params;
    const reqKey = `${allocation.organisationId}#${allocation.requestId}`;
    const request = this.requests.requests.get(reqKey);
    if (!request) {
      throw new AppError(404, "NOT_FOUND", "Shelter request not found.");
    }
    if (
      request.status !== "APPROVED" &&
      request.status !== "PARTIALLY_APPROVED"
    ) {
      throw new AppError(
        409,
        "CONFLICT",
        "Only APPROVED or PARTIALLY_APPROVED requests may be allocated."
      );
    }
    if (request.allocatedQty + allocation.quantity > request.approvedQty) {
      throw new AppError(
        409,
        "CONFLICT",
        `Allocation quantity (${allocation.quantity}) exceeds remaining approved request demand (${request.approvedQty - request.allocatedQty}).`
      );
    }

    const balance = await this.inventory.getBalance(
      allocation.organisationId,
      allocation.centreId,
      allocation.category
    );
    const nextBalance = applyReserveInventoryDelta(balance, {
      qty: allocation.quantity,
      nowIso: allocation.updatedAt
    });
    const nextRequest: ShelterRequestRecord = {
      ...request,
      allocatedQty: request.allocatedQty + allocation.quantity,
      updatedAt: allocation.updatedAt
    };

    this.inventory.setBalance(nextBalance);
    this.requests.requests.set(reqKey, nextRequest);
    this.allocations.set(
      InMemoryAllocationRepository.key(
        allocation.organisationId,
        allocation.allocationId
      ),
      { ...allocation }
    );
    this.tasks.tasks.set(
      InMemoryPickupTaskRepository.key(task.organisationId, task.taskId),
      { ...task }
    );
    this.inventory.movements.push({ ...params.movement });
    await this.audits.record(params.auditEvent);
    await this.idempotency.put({
      ...params.idempotency,
      responseBody: {
        data: {
          allocation,
          task,
          balance: nextBalance,
          request: nextRequest
        }
      }
    });

    return {
      allocation: { ...allocation },
      task: { ...task },
      balance: { ...nextBalance },
      request: { ...nextRequest }
    };
  }

  async cancelPreHandoverAtomic(params: {
    organisationId: string;
    allocationId: string;
    actorId: string;
    reason?: string;
    nowIso: string;
    movement: InventoryMovementRecord;
    auditEvent: AuditEventRecord;
    idempotency: IdempotencyRecord;
  }): Promise<AllocationCommitResult> {
    const replay = await this.checkReplay(params.idempotency);
    if (replay) {
      return {
        allocation: {} as AllocationRecord,
        task: {} as PickupTaskRecord,
        balance: {} as InventoryBalanceRecord,
        request: {} as ShelterRequestRecord,
        ...replay
      };
    }

    const allocKey = InMemoryAllocationRepository.key(
      params.organisationId,
      params.allocationId
    );
    const currentAlloc = this.allocations.get(allocKey);
    if (!currentAlloc) {
      throw new AppError(404, "NOT_FOUND", "Allocation not found.");
    }
    const taskKey = InMemoryPickupTaskRepository.key(
      params.organisationId,
      currentAlloc.taskId
    );
    const currentTask = this.tasks.tasks.get(taskKey);
    if (!currentTask) {
      throw new AppError(404, "NOT_FOUND", "Associated pickup task not found.");
    }

    if (
      currentAlloc.status === "PICKUP_IN_PROGRESS" ||
      currentTask.status === "IN_TRANSIT"
    ) {
      throw new AppError(
        409,
        "CONFLICT",
        "Cannot cancel an allocation after handover or while IN_TRANSIT."
      );
    }
    if (currentAlloc.status !== "RESERVED") {
      throw new AppError(
        409,
        "CONFLICT",
        "Only RESERVED allocations prior to handover can be cancelled."
      );
    }
    if (currentTask.status !== "AVAILABLE" && currentTask.status !== "CLAIMED") {
      throw new AppError(
        409,
        "CONFLICT",
        "Pickup task state does not allow cancellation."
      );
    }

    const reqKey = `${params.organisationId}#${currentAlloc.requestId}`;
    const currentRequest = this.requests.requests.get(reqKey);
    if (!currentRequest) {
      throw new AppError(404, "NOT_FOUND", "Associated shelter request not found.");
    }

    const balance = await this.inventory.getBalance(
      params.organisationId,
      currentAlloc.centreId,
      currentAlloc.category
    );
    const nextBalance = applyReleaseReservedInventoryDelta(balance, {
      qty: currentAlloc.quantity,
      nowIso: params.nowIso
    });

    const nextAllocation: AllocationRecord = {
      ...currentAlloc,
      status: "CANCELLED",
      cancelReason: params.reason ?? currentAlloc.cancelReason,
      cancelledBy: params.actorId,
      cancelledAt: params.nowIso,
      updatedAt: params.nowIso
    };
    const nextTask: PickupTaskRecord = {
      ...currentTask,
      status: "CANCELLED",
      volunteerId: undefined,
      claimedAt: undefined,
      claimExpiresAt: undefined,
      cancelledAt: params.nowIso,
      updatedAt: params.nowIso
    };
    const nextRequest: ShelterRequestRecord = {
      ...currentRequest,
      allocatedQty: Math.max(
        0,
        currentRequest.allocatedQty - currentAlloc.quantity
      ),
      updatedAt: params.nowIso
    };

    this.inventory.setBalance(nextBalance);
    this.allocations.set(allocKey, nextAllocation);
    this.tasks.tasks.set(taskKey, nextTask);
    this.requests.requests.set(reqKey, nextRequest);
    this.inventory.movements.push({ ...params.movement });
    await this.audits.record(params.auditEvent);
    await this.idempotency.put({
      ...params.idempotency,
      responseBody: {
        data: {
          allocation: nextAllocation,
          task: nextTask,
          balance: nextBalance,
          request: nextRequest
        }
      }
    });

    return {
      allocation: { ...nextAllocation },
      task: { ...nextTask },
      balance: { ...nextBalance },
      request: { ...nextRequest }
    };
  }
}

function shouldAdvanceInMemoryWebhookStatus(
  current: PaymentStatus,
  target: PaymentStatus
): boolean {
  if (current === "REFUNDED") return false;
  if (current === "SUCCESS") return target === "REFUNDED";
  if (current === "FAILED") return target === "SUCCESS";
  if (current === "PENDING") {
    return target === "SUCCESS" || target === "FAILED";
  }
  return target === "PENDING" || target === "SUCCESS" || target === "FAILED";
}

export class InMemoryPaymentRepository implements PaymentRepository {
  readonly payments = new Map<string, PaymentRecord>();
  readonly orderLookup = new Map<
    string,
    { organisationId: string; paymentId: string }
  >();
  readonly webhookDedup = new Set<string>();

  constructor(
    private readonly audits: InMemoryAuditRepository,
    private readonly idempotency: InMemoryIdempotencyRepository
  ) {}

  static key(orgId: string, paymentId: string): string {
    return `${orgId}#${paymentId}`;
  }

  async getById(
    organisationId: string,
    paymentId: string
  ): Promise<PaymentRecord | null> {
    const found = this.payments.get(
      InMemoryPaymentRepository.key(organisationId, paymentId)
    );
    return found ? { ...found } : null;
  }

  async findByProviderOrderId(
    providerOrderId: string
  ): Promise<PaymentRecord | null> {
    const ref = this.orderLookup.get(providerOrderId);
    if (!ref) return null;
    return this.getById(ref.organisationId, ref.paymentId);
  }

  async listByDonor(
    donorId: string,
    filters?: { paymentStatus?: PaymentStatus }
  ): Promise<PaymentRecord[]> {
    return [...this.payments.values()]
      .filter((p) => p.donorId === donorId)
      .filter((p) =>
        filters?.paymentStatus ? p.paymentStatus === filters.paymentStatus : true
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((p) => ({ ...p }));
  }

  async listByOrganisation(
    organisationId: string,
    filters?: { paymentStatus?: PaymentStatus }
  ): Promise<PaymentRecord[]> {
    return [...this.payments.values()]
      .filter((p) => p.organisationId === organisationId)
      .filter((p) =>
        filters?.paymentStatus ? p.paymentStatus === filters.paymentStatus : true
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((p) => ({ ...p }));
  }

  async createOrderAtomic(params: {
    payment: PaymentRecord;
    auditEvent: AuditEventRecord;
    idempotency: IdempotencyRecord;
  }): Promise<PaymentMutationResult> {
    const existing = await this.idempotency.get({
      actorId: params.idempotency.actorId,
      orgScope: params.idempotency.orgScope,
      operation: params.idempotency.operation,
      idempotencyKey: params.idempotency.idempotencyKey
    });
    if (existing) {
      if (existing.requestHash !== params.idempotency.requestHash) {
        throw new AppError(
          409,
          "IDEMPOTENCY_CONFLICT",
          "Idempotency-Key was reused with a different request payload."
        );
      }
      return {
        payment: params.payment,
        replayed: true,
        storedStatusCode: existing.statusCode,
        storedResponseBody: existing.responseBody
      };
    }

    const p = params.payment;
    const key = InMemoryPaymentRepository.key(p.organisationId, p.paymentId);
    if (this.payments.has(key) || this.orderLookup.has(p.providerOrderId)) {
      throw new AppError(409, "CONFLICT", "Duplicate payment order record.");
    }
    this.payments.set(key, { ...p });
    this.orderLookup.set(p.providerOrderId, {
      organisationId: p.organisationId,
      paymentId: p.paymentId
    });
    await this.audits.record(params.auditEvent);
    await this.idempotency.put({
      ...params.idempotency,
      responseBody: params.idempotency.responseBody ?? {
        data: {
          payment: p,
          providerOrder: {
            id: p.providerOrderId,
            amount: p.amount,
            currency: p.currency
          }
        }
      }
    });
    return { payment: { ...p } };
  }

  async verifyCheckoutAtomic(params: {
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
  }): Promise<PaymentMutationResult> {
    const existing = await this.idempotency.get({
      actorId: params.idempotency.actorId,
      orgScope: params.idempotency.orgScope,
      operation: params.idempotency.operation,
      idempotencyKey: params.idempotency.idempotencyKey
    });
    if (existing) {
      if (existing.requestHash !== params.idempotency.requestHash) {
        throw new AppError(
          409,
          "IDEMPOTENCY_CONFLICT",
          "Idempotency-Key was reused with a different request payload."
        );
      }
      return {
        payment: {} as PaymentRecord,
        replayed: true,
        storedStatusCode: existing.statusCode,
        storedResponseBody: existing.responseBody
      };
    }

    const key = InMemoryPaymentRepository.key(
      params.organisationId,
      params.paymentId
    );
    const current = this.payments.get(key);
    if (!current) {
      throw new AppError(404, "NOT_FOUND", "Payment order was not found.");
    }
    if (current.donorId !== params.donorId) {
      throw new AppError(
        403,
        "FORBIDDEN",
        "Only the originating donor can verify this payment."
      );
    }
    if (
      current.paymentStatus === "SUCCESS" ||
      current.paymentStatus === "REFUNDED"
    ) {
      return { payment: { ...current } };
    }

    const updated: PaymentRecord = {
      ...current,
      providerPaymentId: params.providerPaymentId,
      signatureStatus: params.signatureStatus,
      paymentStatus: params.paymentStatus,
      ...(params.failureReason !== undefined
        ? { failureReason: params.failureReason }
        : {}),
      ...(params.paymentStatus === "SUCCESS"
        ? { verifiedAt: params.nowIso }
        : {}),
      updatedAt: params.nowIso
    };
    this.payments.set(key, updated);
    await this.audits.record(params.auditEvent);
    await this.idempotency.put({
      ...params.idempotency,
      responseBody: { data: { payment: updated } }
    });
    return { payment: { ...updated } };
  }

  async applyWebhookEventAtomic(params: {
    providerEventId: string;
    providerOrderId: string;
    providerPaymentId?: string;
    targetStatus: PaymentStatus;
    failureReason?: string;
    nowIso: string;
    auditEventBuilder: (payment: PaymentRecord) => AuditEventRecord;
  }): Promise<PaymentWebhookResult> {
    if (this.webhookDedup.has(params.providerEventId)) {
      return { deduplicated: true };
    }

    const ref = this.orderLookup.get(params.providerOrderId);
    if (!ref) {
      return { deduplicated: false };
    }
    const key = InMemoryPaymentRepository.key(ref.organisationId, ref.paymentId);
    const current = this.payments.get(key);
    if (!current) {
      return { deduplicated: false };
    }

    this.webhookDedup.add(params.providerEventId);

    const advance = shouldAdvanceInMemoryWebhookStatus(
      current.paymentStatus,
      params.targetStatus
    );
    if (!advance) {
      return { deduplicated: false, payment: { ...current } };
    }

    const updated: PaymentRecord = {
      ...current,
      ...(params.providerPaymentId
        ? { providerPaymentId: params.providerPaymentId }
        : {}),
      signatureStatus:
        params.targetStatus === "SUCCESS"
          ? "VERIFIED"
          : current.signatureStatus,
      paymentStatus: params.targetStatus,
      ...(params.failureReason !== undefined
        ? { failureReason: params.failureReason }
        : {}),
      ...(params.targetStatus === "SUCCESS" && !current.verifiedAt
        ? { verifiedAt: params.nowIso }
        : {}),
      lastWebhookEventId: params.providerEventId,
      updatedAt: params.nowIso
    };
    this.payments.set(key, updated);
    await this.audits.record(params.auditEventBuilder(updated));
    return { deduplicated: false, payment: { ...updated } };
  }
}

export interface InMemoryTestStore extends ApiRepositories {
  users: InMemoryUserRepository;
  memberships: InMemoryMembershipRepository;
  organisations: InMemoryOrganisationRepository;
  uploads: InMemoryUploadRepository;
  centres: InMemoryCentreRepository;
  shelters: InMemoryShelterRepository;
  invitations: InMemoryInvitationRepository;
  volunteerApplications: InMemoryVolunteerApplicationRepository;
  donations: InMemoryDonationRepository;
  inventory: InMemoryInventoryRepository;
  shelterRequests: InMemoryShelterRequestRepository;
  allocations: InMemoryAllocationRepository;
  pickupTasks: InMemoryPickupTaskRepository;
  deliveryVerifications: InMemoryDeliveryVerificationRepository;
  payments: InMemoryPaymentRepository;
  audits: InMemoryAuditRepository;
  idempotency: InMemoryIdempotencyRepository;
}

export function createInMemoryTestRepositories(): InMemoryTestStore {
  const audits = new InMemoryAuditRepository();
  const users = new InMemoryUserRepository();
  const memberships = new InMemoryMembershipRepository(audits);
  const uploads = new InMemoryUploadRepository();
  const organisations = new InMemoryOrganisationRepository(
    memberships,
    uploads,
    audits
  );
  const centres = new InMemoryCentreRepository(organisations, audits);
  const shelters = new InMemoryShelterRepository(audits);
  const invitations = new InMemoryInvitationRepository(memberships, audits);
  const volunteerApplications = new InMemoryVolunteerApplicationRepository(
    memberships,
    audits
  );
  const idempotency = new InMemoryIdempotencyRepository();
  const inventory = new InMemoryInventoryRepository();
  const donations = new InMemoryDonationRepository(
    inventory,
    audits,
    idempotency
  );
  const shelterRequests = new InMemoryShelterRequestRepository(
    audits,
    idempotency
  );
  const pickupTasks = new InMemoryPickupTaskRepository(
    inventory,
    audits,
    idempotency
  );
  const allocations = new InMemoryAllocationRepository(
    shelterRequests,
    inventory,
    pickupTasks,
    audits,
    idempotency
  );
  pickupTasks.bindAllocations(allocations);
  const deliveryVerifications = new InMemoryDeliveryVerificationRepository(
    pickupTasks,
    allocations,
    shelterRequests,
    inventory,
    audits,
    idempotency
  );
  const payments = new InMemoryPaymentRepository(audits, idempotency);

  return {
    users,
    memberships,
    organisations,
    uploads,
    centres,
    shelters,
    invitations,
    volunteerApplications,
    donations,
    inventory,
    shelterRequests,
    allocations,
    pickupTasks,
    deliveryVerifications,
    payments,
    audits,
    idempotency
  };
}
