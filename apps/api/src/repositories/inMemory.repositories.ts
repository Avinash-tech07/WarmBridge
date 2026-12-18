import type {
  AuditEventRecord,
  CentreRecord,
  IdempotencyRecord,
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
import {
  orgRegistrationUniqueKey,
  PLATFORM_ORGANISATION_ID
} from "../lib/dynamodbKeys.js";
import { AppError } from "../middleware/errorHandler.js";
import type {
  ApiRepositories,
  AuditRepository,
  CentreRepository,
  IdempotencyRepository,
  InvitationRepository,
  MembershipRepository,
  OrganisationRepository,
  ShelterRepository,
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
      name: input.name,
      phone: input.phone,
      createdAt: existing ? existing.createdAt : input.nowIso,
      updatedAt: input.nowIso
    };

    this.usersByKey.set(key, { ...record });
    return { ...record };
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

    // Prevent duplicate active or pending NGO application per creator.
    for (const existing of this.orgsByKey.values()) {
      if (
        existing.createdBy === params.organisation.createdBy &&
        (existing.status === "PENDING_REVIEW" ||
          existing.status === "NEEDS_INFO" ||
          existing.status === "APPROVED")
      ) {
        throw new AppError(
          409,
          "CONFLICT",
          "You already have an active or pending NGO application."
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

export interface InMemoryTestStore extends ApiRepositories {
  users: InMemoryUserRepository;
  memberships: InMemoryMembershipRepository;
  organisations: InMemoryOrganisationRepository;
  uploads: InMemoryUploadRepository;
  centres: InMemoryCentreRepository;
  shelters: InMemoryShelterRepository;
  invitations: InMemoryInvitationRepository;
  volunteerApplications: InMemoryVolunteerApplicationRepository;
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

  return {
    users,
    memberships,
    organisations,
    uploads,
    centres,
    shelters,
    invitations,
    volunteerApplications,
    audits,
    idempotency
  };
}
