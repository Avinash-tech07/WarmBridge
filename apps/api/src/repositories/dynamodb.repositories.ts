import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  BatchGetCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand
} from "@aws-sdk/lib-dynamodb";
import type {
  AllowedUploadContentType,
  AuditEventRecord,
  CentreRecord,
  DonationCategory,
  DonationRecord,
  DonationStatus,
  IdempotencyRecord,
  InventoryBalanceRecord,
  InventoryMovementRecord,
  InventoryMovementType,
  InvitableRole,
  InvitationRecord,
  InvitationStatus,
  MembershipRecord,
  MembershipScopeType,
  MembershipStatus,
  OrganisationContact,
  OrganisationRecord,
  OrganisationReviewDecision,
  OrganisationStatus,
  Role,
  ShelterRecord,
  UploadPurpose,
  UploadRecord,
  UploadStatus,
  UserProfile,
  VolunteerApplicationRecord,
  VolunteerApplicationStatus
} from "../domain/types.js";
import {
  auditEventKey,
  centreKey,
  donationGsi1Keys,
  donationGsi2Keys,
  donationKey,
  idempotencyRecordKey,
  inventoryBalanceKey,
  inventoryMovementGsi2Keys,
  inventoryMovementKey,
  invitationKey,
  inviteTokenLookupKey,
  membershipBaseKey,
  membershipGsi1Keys,
  membershipGsi2Keys,
  membershipLookupKey,
  organisationGsi1Keys,
  organisationGsi3Keys,
  organisationMetaKey,
  orgRegistrationUniqueKey,
  PLATFORM_ORGANISATION_ID,
  shelterKey,
  uploadRecordKey,
  userProfileKey,
  volunteerApplicationGsi1Keys,
  volunteerApplicationGsi2Keys,
  volunteerApplicationKey,
  volunteerAppLockKey
} from "../lib/dynamodbKeys.js";
import { AppError } from "../middleware/errorHandler.js";
import {
  applyAcceptedInventoryDelta,
  assertInventoryInvariant,
  createEmptyInventoryBalance
} from "../modules/donations/inventoryLedger.js";
import type {
  ApiRepositories,
  AuditRepository,
  CentreRepository,
  DonationInspectionResult,
  DonationMutationResult,
  DonationRepository,
  IdempotencyRepository,
  InventoryRepository,
  InvitationRepository,
  MembershipRepository,
  OrganisationRepository,
  ShelterRepository,
  UploadRepository,
  UpsertUserProfileInput,
  UserRepository,
  VolunteerApplicationRepository
} from "./contracts.js";

function isTransactionConflict(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("name" in error)) {
    return false;
  }
  const name = String((error as { name: unknown }).name);
  return (
    name === "ConditionalCheckFailedException" ||
    name === "TransactionCanceledException"
  );
}

function buildAuditPutItem(
  tableName: string,
  event: AuditEventRecord
): { Put: { TableName: string; Item: Record<string, unknown> } } {
  const keys = auditEventKey(event.orgScope, event.createdAt, event.eventId);
  return {
    Put: {
      TableName: tableName,
      Item: {
        ...keys,
        ...event
      }
    }
  };
}

function mapUserItem(item: Record<string, unknown>): UserProfile {
  return {
    userId: String(item.userId),
    email: String(item.email),
    emailVerified: Boolean(item.emailVerified),
    name: String(item.name),
    phone: typeof item.phone === "string" ? item.phone : null,
    createdAt: String(item.createdAt),
    updatedAt: String(item.updatedAt)
  };
}

function mapMembershipItem(item: Record<string, unknown>): MembershipRecord {
  const pk = String(item.PK ?? "");
  const organisationId = pk.startsWith("ORG#")
    ? pk.slice(4)
    : String(item.organisationId);

  return {
    membershipId: String(item.membershipId),
    organisationId,
    userId: String(item.userId),
    role: String(item.role) as Role,
    scopeType: String(item.scopeType) as MembershipScopeType,
    scopeId: String(item.scopeId),
    status: String(item.status) as MembershipStatus,
    ...(typeof item.invitedBy === "string" ? { invitedBy: item.invitedBy } : {}),
    ...(typeof item.approvedBy === "string"
      ? { approvedBy: item.approvedBy }
      : {}),
    createdAt: String(item.createdAt),
    updatedAt: String(item.updatedAt)
  };
}

function mapOrganisationItem(item: Record<string, unknown>): OrganisationRecord {
  const pk = String(item.PK ?? "");
  const organisationId = pk.startsWith("ORG#")
    ? pk.slice(4)
    : String(item.organisationId);
  const rawContact =
    typeof item.contact === "object" && item.contact !== null
      ? (item.contact as Record<string, unknown>)
      : {};

  return {
    organisationId,
    name: String(item.name),
    ...(typeof item.registrationType === "string"
      ? { registrationType: item.registrationType }
      : {}),
    ...(typeof item.registrationNumber === "string"
      ? { registrationNumber: item.registrationNumber }
      : {}),
    representative: String(item.representative ?? ""),
    contact: {
      email: String(rawContact.email ?? ""),
      phone: String(rawContact.phone ?? ""),
      ...(typeof rawContact.city === "string"
        ? { city: rawContact.city }
        : {}),
      ...(typeof rawContact.state === "string"
        ? { state: rawContact.state }
        : {}),
      ...(typeof rawContact.description === "string"
        ? { description: rawContact.description }
        : {})
    },
    address: String(item.address ?? ""),
    evidenceKeys: Array.isArray(item.evidenceKeys)
      ? item.evidenceKeys.map(String)
      : [],
    status: String(item.status) as OrganisationStatus,
    ...(typeof item.reviewReason === "string"
      ? { reviewReason: item.reviewReason }
      : {}),
    createdBy: String(item.createdBy ?? ""),
    ...(typeof item.approvedBy === "string"
      ? { approvedBy: item.approvedBy }
      : {}),
    createdAt: String(item.createdAt ?? ""),
    updatedAt: String(item.updatedAt ?? "")
  };
}

function mapUploadItem(item: Record<string, unknown>): UploadRecord {
  return {
    uploadId: String(item.uploadId),
    userId: String(item.userId),
    s3Key: String(item.s3Key),
    contentType: String(item.contentType) as AllowedUploadContentType,
    sizeBytes: Number(item.sizeBytes),
    purpose: String(item.purpose) as UploadPurpose,
    status: String(item.status) as UploadStatus,
    ...(typeof item.orgId === "string" ? { orgId: item.orgId } : {}),
    createdAt: String(item.createdAt),
    updatedAt: String(item.updatedAt)
  };
}

function mapCentreItem(item: Record<string, unknown>): CentreRecord {
  return {
    centreId: String(item.centreId),
    organisationId: String(item.organisationId),
    ...(typeof item.organisationName === "string"
      ? { organisationName: item.organisationName }
      : {}),
    name: String(item.name),
    address: String(item.address),
    city: String(item.city),
    status: String(item.status) as "ACTIVE" | "INACTIVE",
    createdAt: String(item.createdAt),
    updatedAt: String(item.updatedAt)
  };
}

function mapShelterItem(item: Record<string, unknown>): ShelterRecord {
  return {
    shelterId: String(item.shelterId),
    organisationId: String(item.organisationId),
    name: String(item.name),
    address: String(item.address),
    city: String(item.city),
    status: String(item.status) as "ACTIVE" | "INACTIVE",
    createdAt: String(item.createdAt),
    updatedAt: String(item.updatedAt)
  };
}

function mapInvitationItem(item: Record<string, unknown>): InvitationRecord {
  return {
    inviteId: String(item.inviteId),
    organisationId: String(item.organisationId),
    email: String(item.email),
    role: String(item.role) as InvitableRole,
    scopeType: String(item.scopeType) as Exclude<
      MembershipScopeType,
      "PLATFORM"
    >,
    scopeId: String(item.scopeId),
    expiresAt: String(item.expiresAt),
    status: String(item.status) as InvitationStatus,
    deliveryStatus: "PENDING_MANUAL_HANDOFF",
    invitedBy: String(item.invitedBy),
    ...(typeof item.acceptedBy === "string"
      ? { acceptedBy: item.acceptedBy }
      : {}),
    createdAt: String(item.createdAt),
    updatedAt: String(item.updatedAt)
  };
}

function mapVolunteerAppItem(
  item: Record<string, unknown>
): VolunteerApplicationRecord {
  return {
    applicationId: String(item.applicationId),
    organisationId: String(item.organisationId),
    userId: String(item.userId),
    availability: String(item.availability),
    ...(typeof item.transport === "string"
      ? { transport: item.transport }
      : {}),
    status: String(item.status) as VolunteerApplicationStatus,
    ...(typeof item.reviewReason === "string"
      ? { reviewReason: item.reviewReason }
      : {}),
    ...(typeof item.reviewedBy === "string"
      ? { reviewedBy: item.reviewedBy }
      : {}),
    createdAt: String(item.createdAt),
    updatedAt: String(item.updatedAt)
  };
}

async function batchGetAuthoritativeItems(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  keys: Array<{ PK: string; SK: string }>
): Promise<Record<string, unknown>[]> {
  if (keys.length === 0) return [];
  const results: Record<string, unknown>[] = [];
  for (let i = 0; i < keys.length; i += 100) {
    let remaining = keys.slice(i, i + 100);
    while (remaining.length > 0) {
      const batchRes = await docClient.send(
        new BatchGetCommand({
          RequestItems: {
            [tableName]: {
              Keys: remaining,
              ConsistentRead: true
            }
          }
        })
      );
      results.push(...(batchRes.Responses?.[tableName] ?? []));
      const unprocessed = batchRes.UnprocessedKeys?.[tableName]?.Keys ?? [];
      remaining = unprocessed.map((k) => ({
        PK: String(k.PK),
        SK: String(k.SK)
      }));
    }
  }
  return results;
}

export class DynamoUserRepository implements UserRepository {
  constructor(
    private readonly docClient: DynamoDBDocumentClient,
    private readonly tableName: string
  ) {}

  async getById(userId: string): Promise<UserProfile | null> {
    const res = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: userProfileKey(userId),
        ConsistentRead: true
      })
    );
    return res.Item ? mapUserItem(res.Item) : null;
  }

  async upsertFromCognito(
    input: UpsertUserProfileInput
  ): Promise<UserProfile> {
    const res = await this.docClient.send(
      new UpdateCommand({
        TableName: this.tableName,
        Key: userProfileKey(input.userId),
        UpdateExpression:
          "SET #userId = :userId, #email = :email, #emailVerified = :emailVerified, #name = :name, #phone = :phone, #updatedAt = :now, #createdAt = if_not_exists(#createdAt, :now)",
        ExpressionAttributeNames: {
          "#userId": "userId",
          "#email": "email",
          "#emailVerified": "emailVerified",
          "#name": "name",
          "#phone": "phone",
          "#updatedAt": "updatedAt",
          "#createdAt": "createdAt"
        },
        ExpressionAttributeValues: {
          ":userId": input.userId,
          ":email": input.email,
          ":emailVerified": input.emailVerified,
          ":name": input.name,
          ":phone": input.phone,
          ":now": input.nowIso
        },
        ReturnValues: "ALL_NEW"
      })
    );

    if (!res.Attributes) {
      throw new AppError(
        500,
        "INTERNAL_ERROR",
        "Failed to synchronize user profile."
      );
    }

    return mapUserItem(res.Attributes);
  }
}

export class DynamoMembershipRepository implements MembershipRepository {
  constructor(
    private readonly docClient: DynamoDBDocumentClient,
    private readonly tableName: string
  ) {}

  async listByUserId(userId: string): Promise<MembershipRecord[]> {
    const gsiKeys: Array<{ PK: string; SK: string }> = [];
    let exclusiveStartKey: Record<string, unknown> | undefined;

    do {
      const res = await this.docClient.send(
        new QueryCommand({
          TableName: this.tableName,
          IndexName: "GSI1",
          KeyConditionExpression:
            "GSI1PK = :pk AND begins_with(GSI1SK, :prefix)",
          ExpressionAttributeValues: {
            ":pk": `USER#${userId}`,
            ":prefix": "MEMBERSHIP#"
          },
          ExclusiveStartKey: exclusiveStartKey
        })
      );

      for (const item of res.Items ?? []) {
        if (typeof item.PK === "string" && typeof item.SK === "string") {
          gsiKeys.push({ PK: item.PK, SK: item.SK });
        }
      }
      exclusiveStartKey = res.LastEvaluatedKey;
    } while (exclusiveStartKey);

    const rows = await batchGetAuthoritativeItems(
      this.docClient,
      this.tableName,
      gsiKeys
    );
    return rows
      .map(mapMembershipItem)
      .filter((mapped) => mapped.userId === userId);
  }

  async getAuthoritativeMembership(params: {
    organisationId: string;
    userId: string;
    role: Role;
    scopeId: string;
  }): Promise<MembershipRecord | null> {
    const res = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: membershipBaseKey(
          params.organisationId,
          params.userId,
          params.role,
          params.scopeId
        ),
        ConsistentRead: true
      })
    );

    if (!res.Item) return null;
    const mapped = mapMembershipItem(res.Item);
    return mapped.userId === params.userId ? mapped : null;
  }

  async listByOrganisation(
    organisationId: string,
    filters?: { role?: Role; status?: MembershipStatus }
  ): Promise<MembershipRecord[]> {
    const rows: Record<string, unknown>[] = [];
    let exclusiveStartKey: Record<string, unknown> | undefined;

    do {
      const res = await this.docClient.send(
        new QueryCommand({
          TableName: this.tableName,
          KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
          ExpressionAttributeValues: {
            ":pk": `ORG#${organisationId}`,
            ":prefix": "MEMBER#"
          },
          ConsistentRead: true,
          ExclusiveStartKey: exclusiveStartKey
        })
      );
      rows.push(...(res.Items ?? []));
      exclusiveStartKey = res.LastEvaluatedKey;
    } while (exclusiveStartKey);

    return rows
      .map(mapMembershipItem)
      .filter((m) => {
        if (filters?.role && m.role !== filters.role) return false;
        if (filters?.status && m.status !== filters.status) return false;
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getByMembershipId(
    organisationId: string,
    membershipId: string
  ): Promise<MembershipRecord | null> {
    const lookupRes = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: membershipLookupKey(organisationId, membershipId),
        ConsistentRead: true
      })
    );
    if (!lookupRes.Item) return null;

    return this.getAuthoritativeMembership({
      organisationId,
      userId: String(lookupRes.Item.userId),
      role: String(lookupRes.Item.role) as Role,
      scopeId: String(lookupRes.Item.scopeId)
    });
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

    const baseKey = membershipBaseKey(
      existing.organisationId,
      existing.userId,
      existing.role,
      existing.scopeId
    );
    const gsi1 = membershipGsi1Keys({
      userId: existing.userId,
      status: params.nextStatus,
      orgId: existing.organisationId,
      role: existing.role,
      scopeId: existing.scopeId
    });
    const gsi2 = membershipGsi2Keys({
      orgId: existing.organisationId,
      scopeId: existing.scopeId,
      status: params.nextStatus,
      role: existing.role,
      userId: existing.userId
    });

    const updated: MembershipRecord = {
      ...existing,
      status: params.nextStatus,
      updatedAt: params.nowIso
    };

    try {
      await this.docClient.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: this.tableName,
                Key: baseKey,
                ConditionExpression:
                  "attribute_exists(PK) AND #status = :expectedStatus",
                UpdateExpression:
                  "SET #status = :nextStatus, #updatedAt = :now, GSI1SK = :gsi1sk, GSI2SK = :gsi2sk",
                ExpressionAttributeNames: {
                  "#status": "status",
                  "#updatedAt": "updatedAt"
                },
                ExpressionAttributeValues: {
                  ":expectedStatus": existing.status,
                  ":nextStatus": params.nextStatus,
                  ":now": params.nowIso,
                  ":gsi1sk": gsi1.GSI1SK,
                  ":gsi2sk": gsi2.GSI2SK
                }
              }
            },
            buildAuditPutItem(this.tableName, params.auditEvent)
          ]
        })
      );
    } catch (error) {
      if (isTransactionConflict(error)) {
        throw new AppError(
          409,
          "CONFLICT",
          "Membership status was modified concurrently."
        );
      }
      throw error;
    }

    return updated;
  }
}

export class DynamoUploadRepository implements UploadRepository {
  constructor(
    private readonly docClient: DynamoDBDocumentClient,
    private readonly tableName: string
  ) {}

  async create(record: UploadRecord): Promise<UploadRecord> {
    await this.docClient.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          ...uploadRecordKey(record.uploadId),
          GSI1PK: `S3KEY#${record.s3Key}`,
          GSI1SK: "UPLOAD",
          ...record
        },
        ConditionExpression: "attribute_not_exists(PK)"
      })
    );
    return { ...record };
  }

  async getById(uploadId: string): Promise<UploadRecord | null> {
    const res = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: uploadRecordKey(uploadId),
        ConsistentRead: true
      })
    );
    return res.Item ? mapUploadItem(res.Item) : null;
  }

  async findByS3Key(s3Key: string): Promise<UploadRecord | null> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: "GSI1",
        KeyConditionExpression: "GSI1PK = :pk AND GSI1SK = :sk",
        ExpressionAttributeValues: {
          ":pk": `S3KEY#${s3Key}`,
          ":sk": "UPLOAD"
        },
        Limit: 1
      })
    );
    const first = res.Items?.[0];
    if (!first) return null;
    return this.getById(String(first.uploadId));
  }
}

export class DynamoOrganisationRepository implements OrganisationRepository {
  constructor(
    private readonly docClient: DynamoDBDocumentClient,
    private readonly tableName: string
  ) {}

  async getById(organisationId: string): Promise<OrganisationRecord | null> {
    const res = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: organisationMetaKey(organisationId),
        ConsistentRead: true
      })
    );
    return res.Item ? mapOrganisationItem(res.Item) : null;
  }

  async createApplicationAtomic(params: {
    organisation: OrganisationRecord;
    uploadIdsToAttach: string[];
    auditEvent: AuditEventRecord;
  }): Promise<OrganisationRecord> {
    const existingApps = await this.listByCreator(params.organisation.createdBy);
    if (
      existingApps.some(
        (org) =>
          org.status === "PENDING_REVIEW" ||
          org.status === "NEEDS_INFO" ||
          org.status === "APPROVED"
      )
    ) {
      throw new AppError(
        409,
        "CONFLICT",
        "You already have an active or pending NGO application."
      );
    }

    const transactItems: NonNullable<
      ConstructorParameters<typeof TransactWriteCommand>[0]["TransactItems"]
    > = [
      {
        Put: {
          TableName: this.tableName,
          Item: {
            ...organisationMetaKey(params.organisation.organisationId),
            ...organisationGsi1Keys({
              createdBy: params.organisation.createdBy,
              createdAt: params.organisation.createdAt,
              orgId: params.organisation.organisationId
            }),
            ...organisationGsi3Keys({
              status: params.organisation.status,
              createdAt: params.organisation.createdAt,
              orgId: params.organisation.organisationId
            }),
            ...params.organisation
          },
          ConditionExpression: "attribute_not_exists(PK)"
        }
      },
      buildAuditPutItem(this.tableName, params.auditEvent)
    ];

    if (params.organisation.registrationNumber?.trim()) {
      const uniqueKey = orgRegistrationUniqueKey(
        params.organisation.registrationType || "UNSPECIFIED",
        params.organisation.registrationNumber
      );
      transactItems.push({
        Put: {
          TableName: this.tableName,
          Item: {
            ...uniqueKey,
            orgId: params.organisation.organisationId
          },
          ConditionExpression: "attribute_not_exists(PK)"
        }
      });
    }

    for (const uploadId of params.uploadIdsToAttach) {
      transactItems.push({
        Update: {
          TableName: this.tableName,
          Key: uploadRecordKey(uploadId),
          ConditionExpression:
            "attribute_exists(PK) AND #userId = :uid",
          UpdateExpression:
            "SET #status = :attached, orgId = :orgId, updatedAt = :now",
          ExpressionAttributeNames: {
            "#userId": "userId",
            "#status": "status"
          },
          ExpressionAttributeValues: {
            ":uid": params.organisation.createdBy,
            ":attached": "ATTACHED",
            ":orgId": params.organisation.organisationId,
            ":now": params.organisation.updatedAt
          }
        }
      });
    }

    try {
      await this.docClient.send(
        new TransactWriteCommand({ TransactItems: transactItems })
      );
    } catch (error) {
      if (isTransactionConflict(error)) {
        throw new AppError(
          409,
          "CONFLICT",
          "Organisation application conflicts with an existing registration record."
        );
      }
      throw error;
    }

    return { ...params.organisation };
  }

  async listByCreator(userId: string): Promise<OrganisationRecord[]> {
    const keys: Array<{ PK: string; SK: string }> = [];
    let exclusiveStartKey: Record<string, unknown> | undefined;

    do {
      const res = await this.docClient.send(
        new QueryCommand({
          TableName: this.tableName,
          IndexName: "GSI1",
          KeyConditionExpression:
            "GSI1PK = :pk AND begins_with(GSI1SK, :prefix)",
          ExpressionAttributeValues: {
            ":pk": `USER#${userId}`,
            ":prefix": "ORGAPP#"
          },
          ExclusiveStartKey: exclusiveStartKey
        })
      );
      for (const item of res.Items ?? []) {
        if (typeof item.PK === "string" && typeof item.SK === "string") {
          keys.push({ PK: item.PK, SK: item.SK });
        }
      }
      exclusiveStartKey = res.LastEvaluatedKey;
    } while (exclusiveStartKey);

    const rows = await batchGetAuthoritativeItems(
      this.docClient,
      this.tableName,
      keys
    );
    return rows
      .map(mapOrganisationItem)
      .filter((o) => o.createdBy === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async listForAdminQueue(
    status?: OrganisationStatus
  ): Promise<OrganisationRecord[]> {
    const keys: Array<{ PK: string; SK: string }> = [];
    let exclusiveStartKey: Record<string, unknown> | undefined;

    do {
      const res = await this.docClient.send(
        new QueryCommand({
          TableName: this.tableName,
          IndexName: "GSI3",
          KeyConditionExpression: status
            ? "GSI3PK = :pk AND begins_with(GSI3SK, :prefix)"
            : "GSI3PK = :pk",
          ExpressionAttributeValues: status
            ? {
                ":pk": "ADMIN_QUEUE#ORGANISATION",
                ":prefix": `${status}#`
              }
            : {
                ":pk": "ADMIN_QUEUE#ORGANISATION"
              },
          ExclusiveStartKey: exclusiveStartKey
        })
      );
      for (const item of res.Items ?? []) {
        if (typeof item.PK === "string" && typeof item.SK === "string") {
          keys.push({ PK: item.PK, SK: item.SK });
        }
      }
      exclusiveStartKey = res.LastEvaluatedKey;
    } while (exclusiveStartKey);

    const rows = await batchGetAuthoritativeItems(
      this.docClient,
      this.tableName,
      keys
    );
    return rows
      .map(mapOrganisationItem)
      .filter((o) => (!status ? true : o.status === status))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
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

    const gsi3 = organisationGsi3Keys({
      status: "PENDING_REVIEW",
      createdAt: updated.createdAt,
      orgId: updated.organisationId
    });

    const transactItems: NonNullable<
      ConstructorParameters<typeof TransactWriteCommand>[0]["TransactItems"]
    > = [
      {
        Update: {
          TableName: this.tableName,
          Key: organisationMetaKey(updated.organisationId),
          ConditionExpression:
            "attribute_exists(PK) AND #status = :needsInfo AND createdBy = :uid",
          UpdateExpression:
            "SET #name = :name, registrationType = :regType, registrationNumber = :regNum, representative = :rep, contact = :contact, address = :addr, evidenceKeys = :evidenceKeys, #status = :pendingReview, GSI3SK = :gsi3sk, updatedAt = :now REMOVE reviewReason",
          ExpressionAttributeNames: {
            "#name": "name",
            "#status": "status"
          },
          ExpressionAttributeValues: {
            ":needsInfo": "NEEDS_INFO",
            ":uid": params.applicantId,
            ":name": updated.name,
            ":regType": updated.registrationType ?? null,
            ":regNum": updated.registrationNumber ?? null,
            ":rep": updated.representative,
            ":contact": updated.contact,
            ":addr": updated.address,
            ":evidenceKeys": updated.evidenceKeys,
            ":pendingReview": "PENDING_REVIEW",
            ":gsi3sk": gsi3.GSI3SK,
            ":now": params.nowIso
          }
        }
      },
      buildAuditPutItem(this.tableName, params.auditEvent)
    ];

    for (const uploadId of params.uploadIdsToAttach) {
      transactItems.push({
        Update: {
          TableName: this.tableName,
          Key: uploadRecordKey(uploadId),
          ConditionExpression: "attribute_exists(PK) AND userId = :uid",
          UpdateExpression:
            "SET #status = :attached, orgId = :orgId, updatedAt = :now",
          ExpressionAttributeNames: { "#status": "status" },
          ExpressionAttributeValues: {
            ":uid": params.applicantId,
            ":attached": "ATTACHED",
            ":orgId": updated.organisationId,
            ":now": params.nowIso
          }
        }
      });
    }

    try {
      await this.docClient.send(
        new TransactWriteCommand({ TransactItems: transactItems })
      );
    } catch (error) {
      if (isTransactionConflict(error)) {
        throw new AppError(
          409,
          "CONFLICT",
          "Application status changed concurrently before resubmission."
        );
      }
      throw error;
    }

    return updated;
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

    const expectedCurrentStatus: OrganisationStatus =
      params.decision === "SUSPEND" ? "APPROVED" : "PENDING_REVIEW";
    if (existing.status !== expectedCurrentStatus) {
      throw new AppError(
        409,
        "CONFLICT",
        params.decision === "SUSPEND"
          ? "Only APPROVED organisations can be suspended."
          : "Organisation application is not awaiting initial review."
      );
    }

    const nextStatus: OrganisationStatus =
      params.decision === "APPROVE"
        ? "APPROVED"
        : params.decision === "NEEDS_INFO"
          ? "NEEDS_INFO"
          : params.decision === "REJECT"
            ? "REJECTED"
            : "SUSPENDED";

    const gsi3 = organisationGsi3Keys({
      status: nextStatus,
      createdAt: existing.createdAt,
      orgId: existing.organisationId
    });

    const transactItems: NonNullable<
      ConstructorParameters<typeof TransactWriteCommand>[0]["TransactItems"]
    > = [
      {
        Update: {
          TableName: this.tableName,
          Key: organisationMetaKey(existing.organisationId),
          ConditionExpression:
            "attribute_exists(PK) AND #status = :expectedStatus",
          UpdateExpression:
            params.decision === "APPROVE"
              ? "SET #status = :nextStatus, approvedBy = :reviewer, reviewReason = :reason, GSI3SK = :gsi3sk, updatedAt = :now"
              : "SET #status = :nextStatus, reviewReason = :reason, GSI3SK = :gsi3sk, updatedAt = :now",
          ExpressionAttributeNames: {
            "#status": "status"
          },
          ExpressionAttributeValues: {
            ":expectedStatus": expectedCurrentStatus,
            ":nextStatus": nextStatus,
            ":reason": params.reason ?? null,
            ":gsi3sk": gsi3.GSI3SK,
            ":now": params.nowIso,
            ...(params.decision === "APPROVE"
              ? { ":reviewer": params.reviewerId }
              : {})
          }
        }
      },
      buildAuditPutItem(this.tableName, params.auditEvent)
    ];

    if (params.decision === "APPROVE") {
      if (!params.firstAdminMembership) {
        throw new Error("firstAdminMembership is required for APPROVE.");
      }
      const m = params.firstAdminMembership;
      transactItems.push(
        {
          Put: {
            TableName: this.tableName,
            Item: {
              ...membershipBaseKey(
                m.organisationId,
                m.userId,
                m.role,
                m.scopeId
              ),
              ...membershipGsi1Keys({
                userId: m.userId,
                status: m.status,
                orgId: m.organisationId,
                role: m.role,
                scopeId: m.scopeId
              }),
              ...membershipGsi2Keys({
                orgId: m.organisationId,
                scopeId: m.scopeId,
                status: m.status,
                role: m.role,
                userId: m.userId
              }),
              ...m
            },
            ConditionExpression: "attribute_not_exists(PK)"
          }
        },
        {
          Put: {
            TableName: this.tableName,
            Item: {
              ...membershipLookupKey(m.organisationId, m.membershipId),
              userId: m.userId,
              role: m.role,
              scopeId: m.scopeId
            },
            ConditionExpression: "attribute_not_exists(PK)"
          }
        }
      );
    }

    try {
      await this.docClient.send(
        new TransactWriteCommand({ TransactItems: transactItems })
      );
    } catch (error) {
      if (isTransactionConflict(error)) {
        throw new AppError(
          409,
          "CONFLICT",
          "Organisation review conflicts with current state or existing membership."
        );
      }
      throw error;
    }

    return {
      organisation: {
        ...existing,
        status: nextStatus,
        ...(params.decision === "APPROVE"
          ? { approvedBy: params.reviewerId }
          : {}),
        reviewReason: params.reason,
        updatedAt: params.nowIso
      },
      ...(params.decision === "APPROVE" && params.firstAdminMembership
        ? { membership: { ...params.firstAdminMembership } }
        : {})
    };
  }
}

export class DynamoCentreRepository implements CentreRepository {
  constructor(
    private readonly docClient: DynamoDBDocumentClient,
    private readonly tableName: string,
    private readonly orgRepo: DynamoOrganisationRepository
  ) {}

  async create(
    centre: CentreRecord,
    auditEvent: AuditEventRecord
  ): Promise<CentreRecord> {
    await this.docClient.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Put: {
              TableName: this.tableName,
              Item: {
                ...centreKey(centre.organisationId, centre.centreId),
                GSI2PK: `SCOPE#${centre.organisationId}#ORGANISATION#CENTRE`,
                GSI2SK: `${centre.status}#${centre.createdAt}#${centre.centreId}`,
                GSI3PK: "PUBLIC#CENTRE#ACTIVE",
                GSI3SK: `${centre.createdAt}#${centre.organisationId}#${centre.centreId}`,
                ...centre
              },
              ConditionExpression: "attribute_not_exists(PK)"
            }
          },
          buildAuditPutItem(this.tableName, auditEvent)
        ]
      })
    );
    return { ...centre };
  }

  async getById(
    organisationId: string,
    centreId: string
  ): Promise<CentreRecord | null> {
    const res = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: centreKey(organisationId, centreId),
        ConsistentRead: true
      })
    );
    return res.Item ? mapCentreItem(res.Item) : null;
  }

  async listByOrganisation(organisationId: string): Promise<CentreRecord[]> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
        ExpressionAttributeValues: {
          ":pk": `ORG#${organisationId}`,
          ":prefix": "CENTRE#"
        },
        ConsistentRead: true
      })
    );
    return (res.Items ?? [])
      .map(mapCentreItem)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async listPublicActive(): Promise<CentreRecord[]> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: "GSI3",
        KeyConditionExpression: "GSI3PK = :pk",
        ExpressionAttributeValues: {
          ":pk": "PUBLIC#CENTRE#ACTIVE"
        }
      })
    );
    const items = (res.Items ?? []).map(mapCentreItem);
    const verified: CentreRecord[] = [];
    for (const centre of items) {
      if (centre.status !== "ACTIVE") continue;
      const org = await this.orgRepo.getById(centre.organisationId);
      if (org && org.status === "APPROVED") {
        verified.push({ ...centre, organisationName: org.name });
      }
    }
    return verified.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
}

export class DynamoShelterRepository implements ShelterRepository {
  constructor(
    private readonly docClient: DynamoDBDocumentClient,
    private readonly tableName: string
  ) {}

  async create(
    shelter: ShelterRecord,
    auditEvent: AuditEventRecord
  ): Promise<ShelterRecord> {
    await this.docClient.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Put: {
              TableName: this.tableName,
              Item: {
                ...shelterKey(shelter.organisationId, shelter.shelterId),
                GSI2PK: `SCOPE#${shelter.organisationId}#ORGANISATION#SHELTER`,
                GSI2SK: `${shelter.status}#${shelter.createdAt}#${shelter.shelterId}`,
                ...shelter
              },
              ConditionExpression: "attribute_not_exists(PK)"
            }
          },
          buildAuditPutItem(this.tableName, auditEvent)
        ]
      })
    );
    return { ...shelter };
  }

  async getById(
    organisationId: string,
    shelterId: string
  ): Promise<ShelterRecord | null> {
    const res = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: shelterKey(organisationId, shelterId),
        ConsistentRead: true
      })
    );
    return res.Item ? mapShelterItem(res.Item) : null;
  }

  async listByOrganisation(organisationId: string): Promise<ShelterRecord[]> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
        ExpressionAttributeValues: {
          ":pk": `ORG#${organisationId}`,
          ":prefix": "SHELTER#"
        },
        ConsistentRead: true
      })
    );
    return (res.Items ?? [])
      .map(mapShelterItem)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
}

export class DynamoInvitationRepository implements InvitationRepository {
  constructor(
    private readonly docClient: DynamoDBDocumentClient,
    private readonly tableName: string
  ) {}

  async createAtomic(params: {
    invitation: InvitationRecord;
    tokenHash: string;
    auditEvent: AuditEventRecord;
  }): Promise<InvitationRecord> {
    const inv = params.invitation;
    await this.docClient.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Put: {
              TableName: this.tableName,
              Item: {
                ...invitationKey(inv.organisationId, inv.inviteId),
                GSI2PK: `SCOPE#${inv.organisationId}#${inv.scopeId}#INVITE`,
                GSI2SK: `${inv.status}#${inv.createdAt}#${inv.inviteId}`,
                tokenHash: params.tokenHash,
                ...inv
              },
              ConditionExpression: "attribute_not_exists(PK)"
            }
          },
          {
            Put: {
              TableName: this.tableName,
              Item: {
                ...inviteTokenLookupKey(params.tokenHash),
                orgId: inv.organisationId,
                inviteId: inv.inviteId,
                expiresAt: inv.expiresAt,
                status: inv.status
              },
              ConditionExpression: "attribute_not_exists(PK)"
            }
          },
          buildAuditPutItem(this.tableName, params.auditEvent)
        ]
      })
    );
    return { ...inv };
  }

  async listByOrganisation(
    organisationId: string,
    status?: InvitationStatus
  ): Promise<InvitationRecord[]> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
        ExpressionAttributeValues: {
          ":pk": `ORG#${organisationId}`,
          ":prefix": "INVITE#"
        },
        ConsistentRead: true
      })
    );
    return (res.Items ?? [])
      .map(mapInvitationItem)
      .filter((inv) => (!status ? true : inv.status === status))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getByTokenHash(tokenHash: string): Promise<InvitationRecord | null> {
    const lookupRes = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: inviteTokenLookupKey(tokenHash),
        ConsistentRead: true
      })
    );
    if (!lookupRes.Item) return null;

    const invRes = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: invitationKey(
          String(lookupRes.Item.orgId),
          String(lookupRes.Item.inviteId)
        ),
        ConsistentRead: true
      })
    );
    return invRes.Item ? mapInvitationItem(invRes.Item) : null;
  }

  async acceptAtomic(params: {
    tokenHash: string;
    acceptorUserId: string;
    acceptorEmail: string;
    membership: MembershipRecord;
    auditEvent: AuditEventRecord;
    nowIso: string;
  }): Promise<MembershipRecord> {
    const invitation = await this.getByTokenHash(params.tokenHash);
    if (!invitation) {
      throw new AppError(404, "NOT_FOUND", "Invitation token is invalid.");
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

    const m = params.membership;
    try {
      await this.docClient.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: this.tableName,
                Key: invitationKey(invitation.organisationId, invitation.inviteId),
                ConditionExpression:
                  "attribute_exists(PK) AND #status = :invited AND expiresAt > :now",
                UpdateExpression:
                  "SET #status = :accepted, acceptedBy = :uid, updatedAt = :now",
                ExpressionAttributeNames: { "#status": "status" },
                ExpressionAttributeValues: {
                  ":invited": "INVITED",
                  ":accepted": "ACCEPTED",
                  ":uid": params.acceptorUserId,
                  ":now": params.nowIso
                }
              }
            },
            {
              Update: {
                TableName: this.tableName,
                Key: inviteTokenLookupKey(params.tokenHash),
                ConditionExpression:
                  "attribute_exists(PK) AND #status = :invited",
                UpdateExpression: "SET #status = :accepted",
                ExpressionAttributeNames: { "#status": "status" },
                ExpressionAttributeValues: {
                  ":invited": "INVITED",
                  ":accepted": "ACCEPTED"
                }
              }
            },
            {
              Put: {
                TableName: this.tableName,
                Item: {
                  ...membershipBaseKey(
                    m.organisationId,
                    m.userId,
                    m.role,
                    m.scopeId
                  ),
                  ...membershipGsi1Keys({
                    userId: m.userId,
                    status: m.status,
                    orgId: m.organisationId,
                    role: m.role,
                    scopeId: m.scopeId
                  }),
                  ...membershipGsi2Keys({
                    orgId: m.organisationId,
                    scopeId: m.scopeId,
                    status: m.status,
                    role: m.role,
                    userId: m.userId
                  }),
                  ...m
                },
                ConditionExpression: "attribute_not_exists(PK)"
              }
            },
            {
              Put: {
                TableName: this.tableName,
                Item: {
                  ...membershipLookupKey(m.organisationId, m.membershipId),
                  userId: m.userId,
                  role: m.role,
                  scopeId: m.scopeId
                },
                ConditionExpression: "attribute_not_exists(PK)"
              }
            },
            buildAuditPutItem(this.tableName, params.auditEvent)
          ]
        })
      );
    } catch (error) {
      if (isTransactionConflict(error)) {
        throw new AppError(
          409,
          "CONFLICT",
          "Invitation was already used or membership already exists."
        );
      }
      throw error;
    }

    return { ...m };
  }
}

export class DynamoVolunteerApplicationRepository
  implements VolunteerApplicationRepository
{
  constructor(
    private readonly docClient: DynamoDBDocumentClient,
    private readonly tableName: string
  ) {}

  async submitAtomic(params: {
    application: VolunteerApplicationRecord;
    auditEvent: AuditEventRecord;
  }): Promise<VolunteerApplicationRecord> {
    const app = params.application;
    try {
      await this.docClient.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Put: {
                TableName: this.tableName,
                Item: {
                  ...volunteerAppLockKey(app.organisationId, app.userId),
                  applicationId: app.applicationId,
                  status: app.status
                },
                ConditionExpression:
                  "attribute_not_exists(PK) OR #status = :rejected",
                ExpressionAttributeNames: { "#status": "status" },
                ExpressionAttributeValues: { ":rejected": "REJECTED" }
              }
            },
            {
              Put: {
                TableName: this.tableName,
                Item: {
                  ...volunteerApplicationKey(
                    app.organisationId,
                    app.applicationId
                  ),
                  ...volunteerApplicationGsi1Keys({
                    userId: app.userId,
                    createdAt: app.createdAt,
                    applicationId: app.applicationId
                  }),
                  ...volunteerApplicationGsi2Keys({
                    orgId: app.organisationId,
                    status: app.status,
                    createdAt: app.createdAt,
                    applicationId: app.applicationId
                  }),
                  ...app
                },
                ConditionExpression: "attribute_not_exists(PK)"
              }
            },
            buildAuditPutItem(this.tableName, params.auditEvent)
          ]
        })
      );
    } catch (error) {
      if (isTransactionConflict(error)) {
        throw new AppError(
          409,
          "CONFLICT",
          "You already have a pending or approved volunteer application with this NGO."
        );
      }
      throw error;
    }

    return { ...app };
  }

  async listByApplicant(userId: string): Promise<VolunteerApplicationRecord[]> {
    const keys: Array<{ PK: string; SK: string }> = [];
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: "GSI1",
        KeyConditionExpression: "GSI1PK = :pk AND begins_with(GSI1SK, :prefix)",
        ExpressionAttributeValues: {
          ":pk": `USER#${userId}`,
          ":prefix": "VOLAPP#"
        }
      })
    );
    for (const item of res.Items ?? []) {
      if (typeof item.PK === "string" && typeof item.SK === "string") {
        keys.push({ PK: item.PK, SK: item.SK });
      }
    }
    const rows = await batchGetAuthoritativeItems(
      this.docClient,
      this.tableName,
      keys
    );
    return rows
      .map(mapVolunteerAppItem)
      .filter((v) => v.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async listByOrganisation(
    organisationId: string,
    status?: VolunteerApplicationStatus
  ): Promise<VolunteerApplicationRecord[]> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
        ExpressionAttributeValues: {
          ":pk": `ORG#${organisationId}`,
          ":prefix": "VOLAPP#"
        },
        ConsistentRead: true
      })
    );
    return (res.Items ?? [])
      .map(mapVolunteerAppItem)
      .filter((v) => (!status ? true : v.status === status))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getById(
    organisationId: string,
    applicationId: string
  ): Promise<VolunteerApplicationRecord | null> {
    const res = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: volunteerApplicationKey(organisationId, applicationId),
        ConsistentRead: true
      })
    );
    return res.Item ? mapVolunteerAppItem(res.Item) : null;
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

    const nextStatus: VolunteerApplicationStatus =
      params.decision === "APPROVE" ? "APPROVED" : "REJECTED";
    const gsi2 = volunteerApplicationGsi2Keys({
      orgId: existing.organisationId,
      status: nextStatus,
      createdAt: existing.createdAt,
      applicationId: existing.applicationId
    });

    const transactItems: NonNullable<
      ConstructorParameters<typeof TransactWriteCommand>[0]["TransactItems"]
    > = [
      {
        Update: {
          TableName: this.tableName,
          Key: volunteerApplicationKey(
            existing.organisationId,
            existing.applicationId
          ),
          ConditionExpression: "attribute_exists(PK) AND #status = :pending",
          UpdateExpression:
            "SET #status = :nextStatus, reviewedBy = :reviewer, reviewReason = :reason, GSI2SK = :gsi2sk, updatedAt = :now",
          ExpressionAttributeNames: { "#status": "status" },
          ExpressionAttributeValues: {
            ":pending": "PENDING",
            ":nextStatus": nextStatus,
            ":reviewer": params.reviewerId,
            ":reason": params.reason ?? null,
            ":gsi2sk": gsi2.GSI2SK,
            ":now": params.nowIso
          }
        }
      },
      {
        Update: {
          TableName: this.tableName,
          Key: volunteerAppLockKey(existing.organisationId, existing.userId),
          ConditionExpression: "attribute_exists(PK)",
          UpdateExpression: "SET #status = :nextStatus",
          ExpressionAttributeNames: { "#status": "status" },
          ExpressionAttributeValues: { ":nextStatus": nextStatus }
        }
      },
      buildAuditPutItem(this.tableName, params.auditEvent)
    ];

    if (params.decision === "APPROVE") {
      if (!params.volunteerMembership) {
        throw new Error("volunteerMembership is required for APPROVE.");
      }
      const m = params.volunteerMembership;
      transactItems.push(
        {
          Put: {
            TableName: this.tableName,
            Item: {
              ...membershipBaseKey(
                m.organisationId,
                m.userId,
                m.role,
                m.scopeId
              ),
              ...membershipGsi1Keys({
                userId: m.userId,
                status: m.status,
                orgId: m.organisationId,
                role: m.role,
                scopeId: m.scopeId
              }),
              ...membershipGsi2Keys({
                orgId: m.organisationId,
                scopeId: m.scopeId,
                status: m.status,
                role: m.role,
                userId: m.userId
              }),
              ...m
            },
            ConditionExpression: "attribute_not_exists(PK)"
          }
        },
        {
          Put: {
            TableName: this.tableName,
            Item: {
              ...membershipLookupKey(m.organisationId, m.membershipId),
              userId: m.userId,
              role: m.role,
              scopeId: m.scopeId
            },
            ConditionExpression: "attribute_not_exists(PK)"
          }
        }
      );
    }

    try {
      await this.docClient.send(
        new TransactWriteCommand({ TransactItems: transactItems })
      );
    } catch (error) {
      if (isTransactionConflict(error)) {
        throw new AppError(
          409,
          "CONFLICT",
          "Volunteer review conflicts with current status or existing membership."
        );
      }
      throw error;
    }

    return {
      application: {
        ...existing,
        status: nextStatus,
        reviewedBy: params.reviewerId,
        reviewReason: params.reason,
        updatedAt: params.nowIso
      },
      ...(params.decision === "APPROVE" && params.volunteerMembership
        ? { membership: { ...params.volunteerMembership } }
        : {})
    };
  }
}

export class DynamoAuditRepository implements AuditRepository {
  constructor(
    private readonly docClient: DynamoDBDocumentClient,
    private readonly tableName: string
  ) {}

  async record(event: AuditEventRecord): Promise<void> {
    await this.docClient.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          ...auditEventKey(event.orgScope, event.createdAt, event.eventId),
          ...event
        }
      })
    );
  }

  async listByOrgScope(orgScope: string): Promise<AuditEventRecord[]> {
    const pk =
      orgScope === PLATFORM_ORGANISATION_ID
        ? PLATFORM_ORGANISATION_ID
        : `ORG#${orgScope}`;
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
        ExpressionAttributeValues: {
          ":pk": pk,
          ":prefix": "AUDIT#"
        },
        ScanIndexForward: false
      })
    );
    return (res.Items ?? []) as AuditEventRecord[];
  }
}

export class DynamoIdempotencyRepository implements IdempotencyRepository {
  constructor(
    private readonly docClient: DynamoDBDocumentClient,
    private readonly tableName: string
  ) {}

  async get(params: {
    actorId: string;
    orgScope: string;
    operation: string;
    idempotencyKey: string;
  }): Promise<IdempotencyRecord | null> {
    const res = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: idempotencyRecordKey(params),
        ConsistentRead: true
      })
    );
    if (!res.Item) return null;
    return {
      actorId: String(res.Item.actorId),
      orgScope: String(res.Item.orgScope),
      operation: String(res.Item.operation),
      idempotencyKey: String(res.Item.idempotencyKey),
      requestHash: String(res.Item.requestHash),
      statusCode: Number(res.Item.statusCode),
      responseBody: res.Item.responseBody,
      expiresAtEpochSec: Number(res.Item.expiresAtEpochSec)
    };
  }

  async put(record: IdempotencyRecord): Promise<void> {
    await this.docClient.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          ...idempotencyRecordKey(record),
          ...record,
          ttl: record.expiresAtEpochSec
        }
      })
    );
  }
}

function mapDonationItem(item: Record<string, unknown>): DonationRecord {
  return {
    donationId: String(item.donationId),
    organisationId: String(item.organisationId),
    organisationName:
      typeof item.organisationName === "string"
        ? item.organisationName
        : undefined,
    centreId: String(item.centreId),
    centreName:
      typeof item.centreName === "string" ? item.centreName : undefined,
    donorId: typeof item.donorId === "string" ? item.donorId : undefined,
    source: String(item.source) as DonationRecord["source"],
    category: String(item.category) as DonationCategory,
    pledgedQty: Number(item.pledgedQty),
    receivedQty:
      typeof item.receivedQty === "number" ? item.receivedQty : undefined,
    acceptedQty:
      typeof item.acceptedQty === "number" ? item.acceptedQty : undefined,
    rejectedQty:
      typeof item.rejectedQty === "number" ? item.rejectedQty : undefined,
    donorNote:
      typeof item.donorNote === "string" ? item.donorNote : undefined,
    rejectionReason:
      typeof item.rejectionReason === "string"
        ? item.rejectionReason
        : undefined,
    inspectionNotes:
      typeof item.inspectionNotes === "string"
        ? item.inspectionNotes
        : undefined,
    status: String(item.status) as DonationStatus,
    inspectedBy:
      typeof item.inspectedBy === "string" ? item.inspectedBy : undefined,
    inspectedAt:
      typeof item.inspectedAt === "string" ? item.inspectedAt : undefined,
    cancelledAt:
      typeof item.cancelledAt === "string" ? item.cancelledAt : undefined,
    createdAt: String(item.createdAt),
    updatedAt: String(item.updatedAt)
  };
}

function mapInventoryBalanceItem(
  item: Record<string, unknown>
): InventoryBalanceRecord {
  const record: InventoryBalanceRecord = {
    organisationId: String(item.organisationId),
    centreId: String(item.centreId),
    centreName:
      typeof item.centreName === "string" ? item.centreName : undefined,
    category: String(item.category) as DonationCategory,
    available: Number(item.available),
    reserved: Number(item.reserved),
    inTransit: Number(item.inTransit),
    delivered: Number(item.delivered),
    writtenOff: Number(item.writtenOff),
    acceptedTotal: Number(item.acceptedTotal),
    version: Number(item.version),
    updatedAt: String(item.updatedAt)
  };
  assertInventoryInvariant(record);
  return record;
}

function mapInventoryMovementItem(
  item: Record<string, unknown>
): InventoryMovementRecord {
  return {
    movementId: String(item.movementId),
    organisationId: String(item.organisationId),
    centreId: String(item.centreId),
    category: String(item.category) as DonationCategory,
    quantity: Number(item.quantity),
    movementType: String(item.movementType) as InventoryMovementType,
    linkedEntityId: String(item.linkedEntityId),
    actorId: String(item.actorId),
    note: typeof item.note === "string" ? item.note : undefined,
    timestamp: String(item.timestamp)
  };
}

function buildIdempotencyPutItem(
  tableName: string,
  record: IdempotencyRecord
) {
  return {
    Put: {
      TableName: tableName,
      Item: {
        ...idempotencyRecordKey(record),
        ...record,
        ttl: record.expiresAtEpochSec
      },
      ConditionExpression: "attribute_not_exists(PK)"
    }
  };
}

export class DynamoInventoryRepository implements InventoryRepository {
  constructor(
    private readonly docClient: DynamoDBDocumentClient,
    private readonly tableName: string
  ) {}

  async getBalance(
    organisationId: string,
    centreId: string,
    category: DonationCategory
  ): Promise<InventoryBalanceRecord | null> {
    const res = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: inventoryBalanceKey(organisationId, centreId, category),
        ConsistentRead: true
      })
    );
    return res.Item ? mapInventoryBalanceItem(res.Item) : null;
  }

  async listBalances(
    organisationId: string,
    filters?: { centreId?: string; category?: DonationCategory }
  ): Promise<InventoryBalanceRecord[]> {
    const prefix = filters?.centreId
      ? filters.category
        ? `STOCK#${filters.centreId}#${filters.category}`
        : `STOCK#${filters.centreId}#`
      : "STOCK#";
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
        ExpressionAttributeValues: {
          ":pk": `ORG#${organisationId}`,
          ":prefix": prefix
        },
        ConsistentRead: true
      })
    );
    return (res.Items ?? [])
      .map(mapInventoryBalanceItem)
      .filter((item) =>
        filters?.category ? item.category === filters.category : true
      );
  }

  async listMovements(
    organisationId: string,
    filters?: { centreId?: string; category?: DonationCategory }
  ): Promise<InventoryMovementRecord[]> {
    if (filters?.centreId) {
      const res = await this.docClient.send(
        new QueryCommand({
          TableName: this.tableName,
          IndexName: "GSI2",
          KeyConditionExpression: filters.category
            ? "GSI2PK = :gsi2pk AND begins_with(GSI2SK, :cat)"
            : "GSI2PK = :gsi2pk",
          ExpressionAttributeValues: {
            ":gsi2pk": `SCOPE#${organisationId}#${filters.centreId}#MOVEMENT`,
            ...(filters.category ? { ":cat": `${filters.category}#` } : {})
          },
          ScanIndexForward: false
        })
      );
      return (res.Items ?? []).map(mapInventoryMovementItem);
    }

    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
        ExpressionAttributeValues: {
          ":pk": `ORG#${organisationId}`,
          ":prefix": "MOVEMENT#"
        },
        ConsistentRead: true
      })
    );
    return (res.Items ?? [])
      .map(mapInventoryMovementItem)
      .filter((item) =>
        filters?.category ? item.category === filters.category : true
      )
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  }
}

export class DynamoDonationRepository implements DonationRepository {
  constructor(
    private readonly docClient: DynamoDBDocumentClient,
    private readonly tableName: string,
    private readonly inventoryRepo: DynamoInventoryRepository,
    private readonly idempotencyRepo: IdempotencyRepository
  ) {}

  private async resolveIdempotentReplay(
    idempotency: IdempotencyRecord
  ): Promise<{
    replayed: true;
    storedStatusCode: number;
    storedResponseBody: unknown;
  } | null> {
    const existing = await this.idempotencyRepo.get({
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
    const res = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: donationKey(organisationId, donationId),
        ConsistentRead: true
      })
    );
    return res.Item ? mapDonationItem(res.Item) : null;
  }

  async findOwnedById(
    donorId: string,
    donationId: string
  ): Promise<DonationRecord | null> {
    const owned = await this.listByDonor(donorId);
    return owned.find((d) => d.donationId === donationId) ?? null;
  }

  async listByDonor(
    donorId: string,
    filters?: { status?: DonationStatus; centreId?: string }
  ): Promise<DonationRecord[]> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: "GSI1",
        KeyConditionExpression:
          "GSI1PK = :gsi1pk AND begins_with(GSI1SK, :prefix)",
        ExpressionAttributeValues: {
          ":gsi1pk": `USER#${donorId}`,
          ":prefix": "DONATION#"
        },
        ScanIndexForward: false
      })
    );

    const keys = (res.Items ?? []).map((item) => ({
      PK: String(item.PK),
      SK: String(item.SK)
    }));
    if (keys.length === 0) return [];

    const batch = await this.docClient.send(
      new BatchGetCommand({
        RequestItems: {
          [this.tableName]: {
            Keys: keys,
            ConsistentRead: true
          }
        }
      })
    );

    return (batch.Responses?.[this.tableName] ?? [])
      .map(mapDonationItem)
      .filter((d) => d.donorId === donorId)
      .filter((d) => (filters?.status ? d.status === filters.status : true))
      .filter((d) =>
        filters?.centreId ? d.centreId === filters.centreId : true
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async listByOrganisation(
    organisationId: string,
    filters?: { centreId?: string; status?: DonationStatus }
  ): Promise<DonationRecord[]> {
    if (filters?.centreId) {
      const res = await this.docClient.send(
        new QueryCommand({
          TableName: this.tableName,
          IndexName: "GSI2",
          KeyConditionExpression: filters.status
            ? "GSI2PK = :gsi2pk AND begins_with(GSI2SK, :status)"
            : "GSI2PK = :gsi2pk",
          ExpressionAttributeValues: {
            ":gsi2pk": `SCOPE#${organisationId}#${filters.centreId}#DONATION`,
            ...(filters.status ? { ":status": `${filters.status}#` } : {})
          },
          ScanIndexForward: false
        })
      );
      const keys = (res.Items ?? []).map((item) => ({
        PK: String(item.PK),
        SK: String(item.SK)
      }));
      if (keys.length === 0) return [];

      const batch = await this.docClient.send(
        new BatchGetCommand({
          RequestItems: {
            [this.tableName]: {
              Keys: keys,
              ConsistentRead: true
            }
          }
        })
      );

      return (batch.Responses?.[this.tableName] ?? [])
        .map(mapDonationItem)
        .filter((d) => (filters.status ? d.status === filters.status : true))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }

    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
        ExpressionAttributeValues: {
          ":pk": `ORG#${organisationId}`,
          ":prefix": "DONATION#"
        },
        ConsistentRead: true
      })
    );

    return (res.Items ?? [])
      .map(mapDonationItem)
      .filter((d) => (filters?.status ? d.status === filters.status : true))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async createPledgeAtomic(params: {
    donation: DonationRecord;
    auditEvent: AuditEventRecord;
    idempotency: IdempotencyRecord;
  }): Promise<DonationMutationResult> {
    const replay = await this.resolveIdempotentReplay(params.idempotency);
    if (replay) {
      return { donation: params.donation, ...replay };
    }

    const { donation } = params;
    const gsi1 = donation.donorId
      ? donationGsi1Keys({
          donorId: donation.donorId,
          createdAt: donation.createdAt,
          donationId: donation.donationId
        })
      : {};
    const gsi2 = donationGsi2Keys({
      orgId: donation.organisationId,
      centreId: donation.centreId,
      status: donation.status,
      createdAt: donation.createdAt,
      donationId: donation.donationId
    });

    try {
      await this.docClient.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Put: {
                TableName: this.tableName,
                Item: {
                  ...donationKey(donation.organisationId, donation.donationId),
                  ...gsi1,
                  ...gsi2,
                  ...donation
                },
                ConditionExpression: "attribute_not_exists(PK)"
              }
            },
            buildAuditPutItem(this.tableName, params.auditEvent),
            buildIdempotencyPutItem(this.tableName, params.idempotency)
          ]
        })
      );
      return { donation };
    } catch (error) {
      if (isTransactionConflict(error)) {
        const concurrentReplay = await this.resolveIdempotentReplay(
          params.idempotency
        );
        if (concurrentReplay) {
          return { donation, ...concurrentReplay };
        }
        throw new AppError(
          409,
          "CONFLICT",
          "Donation pledge conflicted with an existing record."
        );
      }
      throw error;
    }
  }

  async cancelPledgeAtomic(params: {
    organisationId: string;
    donationId: string;
    donorId: string;
    cancelledAt: string;
    auditEvent: AuditEventRecord;
    idempotency: IdempotencyRecord;
  }): Promise<DonationMutationResult> {
    const replay = await this.resolveIdempotentReplay(params.idempotency);
    if (replay) {
      const existing = await this.getById(
        params.organisationId,
        params.donationId
      );
      return {
        donation: existing as DonationRecord,
        ...replay
      };
    }

    const current = await this.getById(params.organisationId, params.donationId);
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

    const nextGsi2 = donationGsi2Keys({
      orgId: current.organisationId,
      centreId: current.centreId,
      status: "CLOSED",
      createdAt: current.createdAt,
      donationId: current.donationId
    });
    const updated: DonationRecord = {
      ...current,
      status: "CLOSED",
      cancelledAt: params.cancelledAt,
      updatedAt: params.cancelledAt
    };
    const nextIdemp: IdempotencyRecord = {
      ...params.idempotency,
      responseBody: { data: { donation: updated } }
    };

    try {
      await this.docClient.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: this.tableName,
                Key: donationKey(params.organisationId, params.donationId),
                UpdateExpression:
                  "SET #status = :closed, cancelledAt = :cancelledAt, updatedAt = :cancelledAt, GSI2SK = :gsi2sk",
                ConditionExpression:
                  "attribute_exists(PK) AND #status = :pledged AND donorId = :donorId",
                ExpressionAttributeNames: { "#status": "status" },
                ExpressionAttributeValues: {
                  ":closed": "CLOSED",
                  ":pledged": "PLEDGED",
                  ":donorId": params.donorId,
                  ":cancelledAt": params.cancelledAt,
                  ":gsi2sk": nextGsi2.GSI2SK
                }
              }
            },
            buildAuditPutItem(this.tableName, params.auditEvent),
            buildIdempotencyPutItem(this.tableName, nextIdemp)
          ]
        })
      );
      return { donation: updated };
    } catch (error) {
      if (isTransactionConflict(error)) {
        const concurrentReplay = await this.resolveIdempotentReplay(
          params.idempotency
        );
        if (concurrentReplay) {
          return { donation: updated, ...concurrentReplay };
        }
        throw new AppError(
          409,
          "CONFLICT",
          "Donation cannot be cancelled because its status changed."
        );
      }
      throw error;
    }
  }

  async createWalkInAtomic(params: {
    donation: DonationRecord;
    acceptedQty: number;
    movement: InventoryMovementRecord | null;
    auditEvent: AuditEventRecord;
    idempotency: IdempotencyRecord;
  }): Promise<DonationInspectionResult> {
    const replay = await this.resolveIdempotentReplay(params.idempotency);
    if (replay) {
      const balance =
        (await this.inventoryRepo.getBalance(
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

    const { donation } = params;
    const existingBalance = await this.inventoryRepo.getBalance(
      donation.organisationId,
      donation.centreId,
      donation.category
    );
    const nextBalance = applyAcceptedInventoryDelta(existingBalance, {
      organisationId: donation.organisationId,
      centreId: donation.centreId,
      centreName: donation.centreName,
      category: donation.category,
      acceptedQty: params.acceptedQty,
      nowIso: donation.updatedAt
    });

    const gsi2 = donationGsi2Keys({
      orgId: donation.organisationId,
      centreId: donation.centreId,
      status: donation.status,
      createdAt: donation.createdAt,
      donationId: donation.donationId
    });

    const transactItems: Array<Record<string, unknown>> = [
      {
        Put: {
          TableName: this.tableName,
          Item: {
            ...donationKey(donation.organisationId, donation.donationId),
            ...gsi2,
            ...donation
          },
          ConditionExpression: "attribute_not_exists(PK)"
        }
      }
    ];

    if (params.acceptedQty > 0) {
      transactItems.push({
        Put: {
          TableName: this.tableName,
          Item: {
            ...inventoryBalanceKey(
              donation.organisationId,
              donation.centreId,
              donation.category
            ),
            ...nextBalance
          },
          ConditionExpression: existingBalance
            ? "attribute_exists(PK) AND #ver = :expectedVersion"
            : "attribute_not_exists(PK)",
          ...(existingBalance
            ? {
                ExpressionAttributeNames: { "#ver": "version" },
                ExpressionAttributeValues: {
                  ":expectedVersion": existingBalance.version
                }
              }
            : {})
        }
      });

      if (params.movement) {
        transactItems.push({
          Put: {
            TableName: this.tableName,
            Item: {
              ...inventoryMovementKey(
                params.movement.organisationId,
                params.movement.centreId,
                params.movement.category,
                params.movement.timestamp,
                params.movement.movementId
              ),
              ...inventoryMovementGsi2Keys({
                orgId: params.movement.organisationId,
                centreId: params.movement.centreId,
                category: params.movement.category,
                timestamp: params.movement.timestamp,
                movementId: params.movement.movementId
              }),
              ...params.movement
            },
            ConditionExpression: "attribute_not_exists(PK)"
          }
        });
      }
    }

    const nextIdemp: IdempotencyRecord = {
      ...params.idempotency,
      responseBody: { data: { donation, balance: nextBalance } }
    };
    transactItems.push(
      buildAuditPutItem(this.tableName, params.auditEvent),
      buildIdempotencyPutItem(this.tableName, nextIdemp)
    );

    try {
      await this.docClient.send(
        new TransactWriteCommand({
          TransactItems: transactItems as never
        })
      );
      return { donation, balance: nextBalance };
    } catch (error) {
      if (isTransactionConflict(error)) {
        const concurrentReplay = await this.resolveIdempotentReplay(
          params.idempotency
        );
        if (concurrentReplay) {
          return { donation, balance: nextBalance, ...concurrentReplay };
        }
        throw new AppError(
          409,
          "CONFLICT",
          "Concurrent inventory or donation conflict. Retry with the latest state."
        );
      }
      throw error;
    }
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
    const replay = await this.resolveIdempotentReplay(params.idempotency);
    if (replay) {
      const existing = await this.getById(
        params.organisationId,
        params.donationId
      );
      const centreId = existing?.centreId ?? params.expectedCentreId;
      const balance =
        (await this.inventoryRepo.getBalance(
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

    const current = await this.getById(params.organisationId, params.donationId);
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

    const existingBalance = await this.inventoryRepo.getBalance(
      params.organisationId,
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
    const nextGsi2 = donationGsi2Keys({
      orgId: current.organisationId,
      centreId: current.centreId,
      status: params.status,
      createdAt: current.createdAt,
      donationId: current.donationId
    });

    const setClauses = [
      "#status = :nextStatus",
      "receivedQty = :receivedQty",
      "acceptedQty = :acceptedQty",
      "rejectedQty = :rejectedQty",
      "inspectedBy = :inspectorId",
      "inspectedAt = :nowIso",
      "updatedAt = :nowIso",
      "GSI2SK = :gsi2sk"
    ];
    const exprValues: Record<string, unknown> = {
      ":pledged": "PLEDGED",
      ":expectedCentreId": params.expectedCentreId,
      ":nextStatus": params.status,
      ":receivedQty": params.receivedQty,
      ":acceptedQty": params.acceptedQty,
      ":rejectedQty": params.rejectedQty,
      ":inspectorId": params.inspectorId,
      ":nowIso": params.nowIso,
      ":gsi2sk": nextGsi2.GSI2SK
    };
    if (params.rejectionReason !== undefined) {
      setClauses.push("rejectionReason = :rejectionReason");
      exprValues[":rejectionReason"] = params.rejectionReason;
    }
    if (params.inspectionNotes !== undefined) {
      setClauses.push("inspectionNotes = :inspectionNotes");
      exprValues[":inspectionNotes"] = params.inspectionNotes;
    }

    const transactItems: Array<Record<string, unknown>> = [
      {
        Update: {
          TableName: this.tableName,
          Key: donationKey(params.organisationId, params.donationId),
          UpdateExpression: `SET ${setClauses.join(", ")}`,
          ConditionExpression:
            "attribute_exists(PK) AND #status = :pledged AND centreId = :expectedCentreId",
          ExpressionAttributeNames: { "#status": "status" },
          ExpressionAttributeValues: exprValues
        }
      }
    ];

    if (params.acceptedQty > 0) {
      transactItems.push({
        Put: {
          TableName: this.tableName,
          Item: {
            ...inventoryBalanceKey(
              current.organisationId,
              current.centreId,
              current.category
            ),
            ...nextBalance
          },
          ConditionExpression: existingBalance
            ? "attribute_exists(PK) AND #ver = :expectedVersion"
            : "attribute_not_exists(PK)",
          ...(existingBalance
            ? {
                ExpressionAttributeNames: { "#ver": "version" },
                ExpressionAttributeValues: {
                  ":expectedVersion": existingBalance.version
                }
              }
            : {})
        }
      });

      if (params.movement) {
        transactItems.push({
          Put: {
            TableName: this.tableName,
            Item: {
              ...inventoryMovementKey(
                params.movement.organisationId,
                params.movement.centreId,
                params.movement.category,
                params.movement.timestamp,
                params.movement.movementId
              ),
              ...inventoryMovementGsi2Keys({
                orgId: params.movement.organisationId,
                centreId: params.movement.centreId,
                category: params.movement.category,
                timestamp: params.movement.timestamp,
                movementId: params.movement.movementId
              }),
              ...params.movement
            },
            ConditionExpression: "attribute_not_exists(PK)"
          }
        });
      }
    }

    const nextIdemp: IdempotencyRecord = {
      ...params.idempotency,
      responseBody: {
        data: { donation: updatedDonation, balance: nextBalance }
      }
    };
    transactItems.push(
      buildAuditPutItem(this.tableName, params.auditEvent),
      buildIdempotencyPutItem(this.tableName, nextIdemp)
    );

    try {
      await this.docClient.send(
        new TransactWriteCommand({
          TransactItems: transactItems as never
        })
      );
      return { donation: updatedDonation, balance: nextBalance };
    } catch (error) {
      if (isTransactionConflict(error)) {
        const concurrentReplay = await this.resolveIdempotentReplay(
          params.idempotency
        );
        if (concurrentReplay) {
          return {
            donation: updatedDonation,
            balance: nextBalance,
            ...concurrentReplay
          };
        }
        throw new AppError(
          409,
          "CONFLICT",
          "Donation inspection conflicted with an already completed or concurrent update."
        );
      }
      throw error;
    }
  }
}

export function createDynamoRepositories(params: {
  region: string;
  tableName: string;
}): ApiRepositories {
  const client = new DynamoDBClient({ region: params.region });
  const docClient = DynamoDBDocumentClient.from(client, {
    marshallOptions: {
      removeUndefinedValues: true
    }
  });

  const organisations = new DynamoOrganisationRepository(
    docClient,
    params.tableName
  );
  const idempotency = new DynamoIdempotencyRepository(docClient, params.tableName);
  const inventory = new DynamoInventoryRepository(docClient, params.tableName);
  const donations = new DynamoDonationRepository(
    docClient,
    params.tableName,
    inventory,
    idempotency
  );
  return {
    users: new DynamoUserRepository(docClient, params.tableName),
    memberships: new DynamoMembershipRepository(docClient, params.tableName),
    organisations,
    uploads: new DynamoUploadRepository(docClient, params.tableName),
    centres: new DynamoCentreRepository(
      docClient,
      params.tableName,
      organisations
    ),
    shelters: new DynamoShelterRepository(docClient, params.tableName),
    invitations: new DynamoInvitationRepository(docClient, params.tableName),
    volunteerApplications: new DynamoVolunteerApplicationRepository(
      docClient,
      params.tableName
    ),
    donations,
    inventory,
    audits: new DynamoAuditRepository(docClient, params.tableName),
    idempotency
  };
}

function unconfiguredPersistenceError(): never {
  throw new AppError(
    500,
    "INTERNAL_ERROR",
    "Database persistence is not configured."
  );
}

/**
 * Fail-closed repository stub used only when DYNAMODB_TABLE_NAME is absent.
 * Never silently falls back to an in-memory store in runtime environments.
 */
export function createUnconfiguredRepositories(): ApiRepositories {
  const fail = unconfiguredPersistenceError;
  return {
    users: { getById: fail, upsertFromCognito: fail },
    memberships: {
      listByUserId: fail,
      getAuthoritativeMembership: fail,
      listByOrganisation: fail,
      getByMembershipId: fail,
      updateStatusAtomic: fail
    },
    organisations: {
      getById: fail,
      createApplicationAtomic: fail,
      listByCreator: fail,
      listForAdminQueue: fail,
      resubmitApplicationAtomic: fail,
      reviewApplicationAtomic: fail
    },
    uploads: { create: fail, getById: fail, findByS3Key: fail },
    centres: {
      create: fail,
      getById: fail,
      listByOrganisation: fail,
      listPublicActive: fail
    },
    shelters: { create: fail, getById: fail, listByOrganisation: fail },
    invitations: {
      createAtomic: fail,
      listByOrganisation: fail,
      getByTokenHash: fail,
      acceptAtomic: fail
    },
    volunteerApplications: {
      submitAtomic: fail,
      listByApplicant: fail,
      listByOrganisation: fail,
      getById: fail,
      reviewAtomic: fail
    },
    donations: {
      getById: fail,
      findOwnedById: fail,
      listByDonor: fail,
      listByOrganisation: fail,
      createPledgeAtomic: fail,
      cancelPledgeAtomic: fail,
      createWalkInAtomic: fail,
      inspectAndReceiveAtomic: fail
    },
    inventory: {
      getBalance: fail,
      listBalances: fail,
      listMovements: fail
    },
    audits: { record: fail, listByOrgScope: fail },
    idempotency: { get: fail, put: fail }
  };
}
