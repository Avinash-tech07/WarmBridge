import {createHash} from "node:crypto";
import {cells,geoIndex,type Point} from "../modules/realtime/geo.js";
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
  AddressValidationStatus,
  AllocationRecord,
  AllocationStatus,
  AllowedAvatarContentType,
  AllowedUploadContentType,
  AuditEventRecord,
  CentreRecord,
  DeliveryVerificationRecord,
  DeliveryVerificationStatus,
  DonationCategory,
  DonationRecord,
  DonationStatus,
  GeoAddress,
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
  ShelterRequestUrgency,
  UploadPurpose,
  UploadRecord,
  UploadStatus,
  UserProfile,
  VolunteerApplicationRecord,
  VolunteerApplicationStatus
} from "../domain/types.js";
import {
  allocationGsi2Keys,
  allocationKey,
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
  orgCreatorOwnershipKey,
  orgRegistrationUniqueKey,
  paymentGsi1Keys,
  paymentGsi2Keys,
  paymentKey,
  paymentOrderLookupKey,
  paymentWebhookDedupKey,
  pickupTaskGsi1Keys,
  pickupTaskGsi2Keys,
  pickupTaskKey,
  deliveryVerificationKey,
  PLATFORM_ORGANISATION_ID,
  shelterKey,
  shelterRequestGsi2Keys,
  shelterRequestGsi3Keys,
  shelterRequestKey,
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
  applyDeliveryInventoryDelta,
  applyHandoverInventoryDelta,
  applyReleaseReservedInventoryDelta,
  applyReserveInventoryDelta,
  assertInventoryInvariant,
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

function mapGeoAddress(raw: unknown): GeoAddress | null {
  if (typeof raw !== "object" || raw === null) return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.formattedAddress !== "string" || typeof obj.countryCode !== "string") {
    return null;
  }
  const status = String(obj.validationStatus ?? "MANUAL_UNVERIFIED") as AddressValidationStatus;
  return {
    formattedAddress: obj.formattedAddress,
    ...(typeof obj.addressLine1 === "string" ? { addressLine1: obj.addressLine1 } : {}),
    ...(typeof obj.addressLine2 === "string" ? { addressLine2: obj.addressLine2 } : {}),
    ...(typeof obj.landmark === "string" ? { landmark: obj.landmark } : {}),
    ...(typeof obj.locality === "string" ? { locality: obj.locality } : {}),
    ...(typeof obj.city === "string" ? { city: obj.city } : {}),
    ...(typeof obj.district === "string" ? { district: obj.district } : {}),
    ...(typeof obj.state === "string" ? { state: obj.state } : {}),
    ...(typeof obj.postalCode === "string" ? { postalCode: obj.postalCode } : {}),
    countryCode: obj.countryCode,
    ...(typeof obj.latitude === "number" ? { latitude: obj.latitude } : {}),
    ...(typeof obj.longitude === "number" ? { longitude: obj.longitude } : {}),
    ...(obj.provider === "AWS_LOCATION_PLACES_V2"
      ? { provider: "AWS_LOCATION_PLACES_V2" as const }
      : {}),
    ...(typeof obj.providerPlaceId === "string"
      ? { providerPlaceId: obj.providerPlaceId }
      : {}),
    ...(typeof obj.accuracy === "string" ? { accuracy: obj.accuracy } : {}),
    validationStatus: status,
    ...(typeof obj.confirmedByUserAt === "string"
      ? { confirmedByUserAt: obj.confirmedByUserAt }
      : {}),
    ...(typeof obj.geocodedAt === "string" ? { geocodedAt: obj.geocodedAt } : {})
  };
}

function mapUserItem(item: Record<string, unknown>): UserProfile {
  return {
    userId: String(item.userId),
    email: String(item.email),
    emailVerified: Boolean(item.emailVerified),
    name: String(item.name),
    phone: typeof item.phone === "string" ? item.phone : null,
    phoneVerified: typeof item.phoneVerified === "boolean" ? item.phoneVerified : false,
    avatarKey: typeof item.avatarKey === "string" ? item.avatarKey : null,
    address: mapGeoAddress(item.address),
    version: typeof item.version === "number" ? item.version : 1,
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
    contentType: String(item.contentType) as
      | AllowedUploadContentType
      | AllowedAvatarContentType,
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
    location: item.location as CentreRecord["location"],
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
    location: item.location as CentreRecord["location"],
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
          "SET GSI1PK = :lookup, GSI1SK = :owner, #userId = :userId, #email = :email, #emailVerified = :emailVerified, #name = if_not_exists(#name, :name), #phone = if_not_exists(#phone, :phone), #version = if_not_exists(#version, :one), #updatedAt = :now, #createdAt = if_not_exists(#createdAt, :now)",
        ExpressionAttributeNames: {
          "#userId": "userId",
          "#email": "email",
          "#emailVerified": "emailVerified",
          "#name": "name",
          "#phone": "phone",
          "#version": "version",
          "#updatedAt": "updatedAt",
          "#createdAt": "createdAt"
        },
        ExpressionAttributeValues: {
          ":userId": input.userId,
          ":email": input.email,
          ":emailVerified": input.emailVerified,
          ":lookup":"EMAIL#"+createHash("sha256").update(input.email.trim().toLowerCase()).digest("hex"), ":owner":"USER#"+input.userId,
          ":name": input.name,
          ":phone": input.phone,
          ":one": 1,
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

  async updateProfile(input: UpdateUserProfileInput): Promise<UserProfile> {
    const setClauses: string[] = [
      "#updatedAt = :now",
      "#version = if_not_exists(#version, :zero) + :one"
    ];
    const removeClauses: string[] = [];
    const names: Record<string, string> = {
      "#updatedAt": "updatedAt",
      "#version": "version"
    };
    const values: Record<string, unknown> = {
      ":now": input.nowIso,
      ":zero": 0,
      ":one": 1
    };

    if (input.name !== undefined) {
      names["#name"] = "name";
      values[":name"] = input.name;
      setClauses.push("#name = :name");
    }
    if (input.phone !== undefined) {
      names["#phone"] = "phone";
      values[":phone"] = input.phone;
      setClauses.push("#phone = :phone");
    }
    if (input.phoneVerified !== undefined) {
      names["#phoneVerified"] = "phoneVerified";
      values[":phoneVerified"] = input.phoneVerified;
      setClauses.push("#phoneVerified = :phoneVerified");
    }
    if (input.avatarKey !== undefined) {
      names["#avatarKey"] = "avatarKey";
      if (input.avatarKey === null) {
        removeClauses.push("#avatarKey");
      } else {
        values[":avatarKey"] = input.avatarKey;
        setClauses.push("#avatarKey = :avatarKey");
      }
    }
    if (input.address !== undefined) {
      names["#address"] = "address";
      if (input.address === null) {
        removeClauses.push("#address");
      } else {
        values[":address"] = input.address;
        setClauses.push("#address = :address");
      }
    }

    const updateParts: string[] = [`SET ${setClauses.join(", ")}`];
    if (removeClauses.length > 0) {
      updateParts.push(`REMOVE ${removeClauses.join(", ")}`);
    }

    let condition = "attribute_exists(PK)";
    if (input.expectedVersion !== undefined) {
      condition =
        input.expectedVersion === 1
          ? "attribute_exists(PK) AND (attribute_not_exists(#version) OR #version = :expectedVersion)"
          : "attribute_exists(PK) AND #version = :expectedVersion";
      values[":expectedVersion"] = input.expectedVersion;
    }

    try {
      const res = await this.docClient.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: userProfileKey(input.userId),
          ConditionExpression: condition,
          UpdateExpression: updateParts.join(" "),
          ExpressionAttributeNames: names,
          ExpressionAttributeValues: values,
          ReturnValues: "ALL_NEW"
        })
      );
      if (!res.Attributes) {
        throw new AppError(404, "NOT_FOUND", "User profile was not found.");
      }
      return mapUserItem(res.Attributes);
    } catch (error) {
      if (isTransactionConflict(error)) {
        const current = await this.getById(input.userId);
        if (!current) {
          throw new AppError(404, "NOT_FOUND", "User profile was not found.");
        }
        throw new AppError(
          409,
          "CONFLICT",
          "Profile was modified concurrently. Refresh and save your changes again."
        );
      }
      throw error;
    }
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

  private formatOwnershipConflictMessage(status: string): string {
    if (status === "NEEDS_INFO") {
      return "Your existing NGO application requires updates. Resubmit that application instead of registering a second NGO.";
    }
    if (status === "PENDING_REVIEW") {
      return "You already have an NGO application pending Super Admin review.";
    }
    return "This account already owns an NGO. One account may own only one NGO.";
  }

  async createApplicationAtomic(params: {
    organisation: OrganisationRecord;
    uploadIdsToAttach: string[];
    auditEvent: AuditEventRecord;
  }): Promise<OrganisationRecord> {
    const ownershipKey = orgCreatorOwnershipKey(params.organisation.createdBy);
    const ownershipRes = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: ownershipKey,
        ConsistentRead: true
      })
    );
    if (
      ownershipRes.Item &&
      String(ownershipRes.Item.status) !== "REJECTED"
    ) {
      throw new AppError(
        409,
        "CONFLICT",
        this.formatOwnershipConflictMessage(String(ownershipRes.Item.status))
      );
    }

    const existingApps = await this.listByCreator(params.organisation.createdBy);
    const activeOrBlocking = existingApps.find(
      (org) =>
        org.status === "PENDING_REVIEW" ||
        org.status === "NEEDS_INFO" ||
        org.status === "APPROVED" ||
        org.status === "SUSPENDED"
    );
    if (activeOrBlocking) {
      // Backfill missing ORG_OWNERSHIP lock lazily for pre-existing legacy NGOs.
      if (!ownershipRes.Item) {
        try {
          await this.docClient.send(
            new PutCommand({
              TableName: this.tableName,
              Item: {
                ...ownershipKey,
                organisationId: activeOrBlocking.organisationId,
                status: activeOrBlocking.status,
                updatedAt: activeOrBlocking.updatedAt
              },
              ConditionExpression: "attribute_not_exists(PK)"
            })
          );
        } catch (err) {
          if (!isTransactionConflict(err)) throw err;
        }
      }
      throw new AppError(
        409,
        "CONFLICT",
        this.formatOwnershipConflictMessage(activeOrBlocking.status)
      );
    }

    const transactItems: NonNullable<
      ConstructorParameters<typeof TransactWriteCommand>[0]["TransactItems"]
    > = [
      {
        Put: {
          TableName: this.tableName,
          Item: {
            ...orgCreatorOwnershipKey(params.organisation.createdBy),
            organisationId: params.organisation.organisationId,
            status: params.organisation.status,
            updatedAt: params.organisation.updatedAt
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
      {
        Put: {
          TableName: this.tableName,
          Item: {
            ...orgCreatorOwnershipKey(params.applicantId),
            organisationId: updated.organisationId,
            status: "PENDING_REVIEW",
            updatedAt: params.nowIso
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

    let ownershipLockOrgId = existing.organisationId;
    let ownershipLockStatus: OrganisationStatus = nextStatus;
    if (nextStatus === "REJECTED") {
      const siblingApps = await this.listByCreator(existing.createdBy);
      const blockingSibling = siblingApps.find(
        (org) =>
          org.organisationId !== existing.organisationId &&
          (org.status === "PENDING_REVIEW" ||
            org.status === "NEEDS_INFO" ||
            org.status === "APPROVED" ||
            org.status === "SUSPENDED")
      );
      if (blockingSibling) {
        ownershipLockOrgId = blockingSibling.organisationId;
        ownershipLockStatus = blockingSibling.status;
      }
    }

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
      {
        Put: {
          TableName: this.tableName,
          Item: {
            ...orgCreatorOwnershipKey(existing.createdBy),
            organisationId: ownershipLockOrgId,
            status: ownershipLockStatus,
            updatedAt: params.nowIso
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
  async saveLocation(record: CentreRecord, expected:string){
    const index=geoIndex(record.centreId,record.location);
    const fields:Record<string,unknown>={address:record.address,city:record.city,location:record.location,updatedAt:record.updatedAt,...index};
    const keys=Object.keys(fields);
    try{
      await this.docClient.send(new UpdateCommand({
        TableName:this.tableName,Key:centreKey(record.organisationId,record.centreId),
        ConditionExpression:"updatedAt = :expected",
        UpdateExpression:"SET "+keys.map(f=>"#"+f+" = :"+f).join(", ")+("GSI1PK" in index?"":" REMOVE GSI1PK, GSI1SK"),
        ExpressionAttributeNames:Object.fromEntries(keys.map(f=>["#"+f,f])),
        ExpressionAttributeValues:{":expected":expected,...Object.fromEntries(keys.map(f=>[":"+f,fields[f]]))}
      }));
    }catch(e){if(e instanceof Error && e.name==="ConditionalCheckFailedException")throw new AppError(409,"CONFLICT","Reload the facility."); throw e}
  }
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
                ...geoIndex(centre.centreId,centre.location),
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

  async candidates(origin:Point){
    const groups=await Promise.all(cells(origin,true).map(async cell=>{
      const res=await this.docClient.send(new QueryCommand({TableName:this.tableName,IndexName:"GSI1",
        KeyConditionExpression:"GSI1PK = :cell",ExpressionAttributeValues:{":cell":cell},Limit:100}));
      return (res.Items??[]).map(mapCentreItem);
    }));
    return groups.flat();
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
  async saveLocation(record: ShelterRecord, expected:string){
    const index={};
    const fields:Record<string,unknown>={address:record.address,city:record.city,location:record.location,updatedAt:record.updatedAt,...index};
    const keys=Object.keys(fields);
    try{
      await this.docClient.send(new UpdateCommand({
        TableName:this.tableName,Key:shelterKey(record.organisationId,record.shelterId),
        ConditionExpression:"updatedAt = :expected",
        UpdateExpression:"SET "+keys.map(f=>"#"+f+" = :"+f).join(", "),
        ExpressionAttributeNames:Object.fromEntries(keys.map(f=>["#"+f,f])),
        ExpressionAttributeValues:{":expected":expected,...Object.fromEntries(keys.map(f=>[":"+f,fields[f]]))}
      }));
    }catch(e){if(e instanceof Error && e.name==="ConditionalCheckFailedException")throw new AppError(409,"CONFLICT","Reload the facility."); throw e}
  }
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

// Prevent a facility edit or suspension racing a distance-checked transaction.
function eligibilityConditions(TableName:string,organisationId:string,centreId:string,updatedAt:string){
  return [
    {ConditionCheck:{TableName,Key:centreKey(organisationId,centreId),
      ConditionExpression:"#status = :active AND updatedAt = :version",
      ExpressionAttributeNames:{"#status":"status"},
      ExpressionAttributeValues:{":active":"ACTIVE",":version":updatedAt}}},
    {ConditionCheck:{TableName,Key:organisationMetaKey(organisationId),
      ConditionExpression:"#status = :approved",
      ExpressionAttributeNames:{"#status":"status"},
      ExpressionAttributeValues:{":approved":"APPROVED"}}}
  ];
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
    centreUpdatedAt: string;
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
            ...eligibilityConditions(this.tableName,donation.organisationId,donation.centreId,params.centreUpdatedAt),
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

function mapShelterRequestItem(
  item: Record<string, unknown>
): ShelterRequestRecord {
  return {
    requestId: String(item.requestId),
    organisationId: String(item.organisationId),
    shelterId: String(item.shelterId),
    shelterName:
      typeof item.shelterName === "string" ? item.shelterName : undefined,
    category: String(item.category) as DonationCategory,
    requestedQty: Number(item.requestedQty),
    approvedQty: Number(item.approvedQty),
    allocatedQty: Number(item.allocatedQty),
    fulfilledQty: Number(item.fulfilledQty),
    status: String(item.status) as ShelterRequestStatus,
    urgency:
      typeof item.urgency === "string"
        ? (item.urgency as ShelterRequestUrgency)
        : undefined,
    note: typeof item.note === "string" ? item.note : undefined,
    reason: typeof item.reason === "string" ? item.reason : undefined,
    requestedBy: String(item.requestedBy),
    reviewedBy:
      typeof item.reviewedBy === "string" ? item.reviewedBy : undefined,
    reviewedAt:
      typeof item.reviewedAt === "string" ? item.reviewedAt : undefined,
    cancelledBy:
      typeof item.cancelledBy === "string" ? item.cancelledBy : undefined,
    cancelledAt:
      typeof item.cancelledAt === "string" ? item.cancelledAt : undefined,
    createdAt: String(item.createdAt),
    updatedAt: String(item.updatedAt)
  };
}

function mapAllocationItem(item: Record<string, unknown>): AllocationRecord {
  return {
    allocationId: String(item.allocationId),
    organisationId: String(item.organisationId),
    requestId: String(item.requestId),
    centreId: String(item.centreId),
    centreName:
      typeof item.centreName === "string" ? item.centreName : undefined,
    shelterId: String(item.shelterId),
    shelterName:
      typeof item.shelterName === "string" ? item.shelterName : undefined,
    category: String(item.category) as DonationCategory,
    quantity: Number(item.quantity),
    taskId: String(item.taskId),
    status: String(item.status) as AllocationStatus,
    cancelReason:
      typeof item.cancelReason === "string" ? item.cancelReason : undefined,
    cancelledBy:
      typeof item.cancelledBy === "string" ? item.cancelledBy : undefined,
    cancelledAt:
      typeof item.cancelledAt === "string" ? item.cancelledAt : undefined,
    createdBy: String(item.createdBy),
    createdAt: String(item.createdAt),
    updatedAt: String(item.updatedAt)
  };
}

function mapPickupTaskItem(item: Record<string, unknown>): PickupTaskRecord {
  return {
    taskId: String(item.taskId),
    organisationId: String(item.organisationId),
    allocationId: String(item.allocationId),
    requestId: String(item.requestId),
    centreId: String(item.centreId),
    centreName:
      typeof item.centreName === "string" ? item.centreName : undefined,
    shelterId: String(item.shelterId),
    shelterName:
      typeof item.shelterName === "string" ? item.shelterName : undefined,
    category: String(item.category) as DonationCategory,
    quantity: Number(item.quantity),
    volunteerId:
      typeof item.volunteerId === "string" ? item.volunteerId : undefined,
    status: String(item.status) as PickupTaskStatus,
    claimedAt:
      typeof item.claimedAt === "string" ? item.claimedAt : undefined,
    claimExpiresAt:
      typeof item.claimExpiresAt === "string"
        ? item.claimExpiresAt
        : undefined,
    pickedUpAt:
      typeof item.pickedUpAt === "string" ? item.pickedUpAt : undefined,
    handoverConfirmedBy:
      typeof item.handoverConfirmedBy === "string"
        ? item.handoverConfirmedBy
        : undefined,
    handoverNotes:
      typeof item.handoverNotes === "string" ? item.handoverNotes : undefined,
    deliveredAt:
      typeof item.deliveredAt === "string" ? item.deliveredAt : undefined,
    verifiedBy:
      typeof item.verifiedBy === "string" ? item.verifiedBy : undefined,
    cancelledAt:
      typeof item.cancelledAt === "string" ? item.cancelledAt : undefined,
    createdAt: String(item.createdAt),
    updatedAt: String(item.updatedAt)
  };
}

function mapDeliveryVerificationItem(
  item: Record<string, unknown>
): DeliveryVerificationRecord {
  return {
    taskId: String(item.taskId),
    organisationId: String(item.organisationId),
    shelterId: String(item.shelterId),
    otpHash: typeof item.otpHash === "string" ? item.otpHash : undefined,
    requestedBy:
      typeof item.requestedBy === "string" ? item.requestedBy : undefined,
    requestedAt:
      typeof item.requestedAt === "string" ? item.requestedAt : undefined,
    issuedBy: typeof item.issuedBy === "string" ? item.issuedBy : undefined,
    issuedAt: typeof item.issuedAt === "string" ? item.issuedAt : undefined,
    expiresAt: typeof item.expiresAt === "string" ? item.expiresAt : undefined,
    attemptCount: Number(item.attemptCount),
    maxAttempts: Number(item.maxAttempts),
    status: String(item.status) as DeliveryVerificationStatus,
    verifiedBy:
      typeof item.verifiedBy === "string" ? item.verifiedBy : undefined,
    verifiedAt:
      typeof item.verifiedAt === "string" ? item.verifiedAt : undefined,
    lockedAt: typeof item.lockedAt === "string" ? item.lockedAt : undefined,
    updatedAt: String(item.updatedAt)
  };
}

async function resolveIdempotentReplayHelper(
  idempotencyRepo: IdempotencyRepository,
  idempotency: IdempotencyRecord
): Promise<{
  replayed: true;
  storedStatusCode: number;
  storedResponseBody: unknown;
} | null> {
  const existing = await idempotencyRepo.get({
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

export class DynamoShelterRequestRepository
  implements ShelterRequestRepository
{
  constructor(
    private readonly docClient: DynamoDBDocumentClient,
    private readonly tableName: string,
    private readonly idempotencyRepo: IdempotencyRepository
  ) {}

  async getById(
    organisationId: string,
    requestId: string
  ): Promise<ShelterRequestRecord | null> {
    const res = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: shelterRequestKey(organisationId, requestId),
        ConsistentRead: true
      })
    );
    return res.Item ? mapShelterRequestItem(res.Item) : null;
  }

  async listByOrganisation(
    organisationId: string,
    filters?: { shelterId?: string; status?: ShelterRequestStatus }
  ): Promise<ShelterRequestRecord[]> {
    if (filters?.shelterId) {
      const res = await this.docClient.send(
        new QueryCommand({
          TableName: this.tableName,
          IndexName: "GSI2",
          KeyConditionExpression: filters.status
            ? "GSI2PK = :gsi2pk AND begins_with(GSI2SK, :status)"
            : "GSI2PK = :gsi2pk",
          ExpressionAttributeValues: {
            ":gsi2pk": `SCOPE#${organisationId}#${filters.shelterId}#REQUEST`,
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
            [this.tableName]: { Keys: keys, ConsistentRead: true }
          }
        })
      );
      return (batch.Responses?.[this.tableName] ?? [])
        .map(mapShelterRequestItem)
        .filter((r) => (filters.status ? r.status === filters.status : true))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }

    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
        ExpressionAttributeValues: {
          ":pk": `ORG#${organisationId}`,
          ":prefix": "REQUEST#"
        },
        ConsistentRead: true
      })
    );
    return (res.Items ?? [])
      .map(mapShelterRequestItem)
      .filter((r) => (filters?.status ? r.status === filters.status : true))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async createAtomic(params: {
    request: ShelterRequestRecord;
    auditEvent: AuditEventRecord;
    idempotency: IdempotencyRecord;
  }): Promise<ShelterRequestMutationResult> {
    const replay = await resolveIdempotentReplayHelper(
      this.idempotencyRepo,
      params.idempotency
    );
    if (replay) {
      return { request: params.request, ...replay };
    }

    const { request } = params;
    const gsi2 = shelterRequestGsi2Keys({
      orgId: request.organisationId,
      shelterId: request.shelterId,
      status: request.status,
      createdAt: request.createdAt,
      requestId: request.requestId
    });
    const gsi3 = shelterRequestGsi3Keys({
      orgId: request.organisationId,
      status: request.status,
      createdAt: request.createdAt,
      requestId: request.requestId
    });

    try {
      await this.docClient.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Put: {
                TableName: this.tableName,
                Item: {
                  ...shelterRequestKey(request.organisationId, request.requestId),
                  ...gsi2,
                  ...gsi3,
                  ...request
                },
                ConditionExpression: "attribute_not_exists(PK)"
              }
            },
            buildAuditPutItem(this.tableName, params.auditEvent),
            buildIdempotencyPutItem(this.tableName, params.idempotency)
          ]
        })
      );
      return { request };
    } catch (error) {
      if (isTransactionConflict(error)) {
        const concurrent = await resolveIdempotentReplayHelper(
          this.idempotencyRepo,
          params.idempotency
        );
        if (concurrent) return { request, ...concurrent };
        throw new AppError(409, "CONFLICT", "Duplicate shelter request.");
      }
      throw error;
    }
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
    const replay = await resolveIdempotentReplayHelper(
      this.idempotencyRepo,
      params.idempotency
    );
    if (replay) {
      const existing = await this.getById(
        params.organisationId,
        params.requestId
      );
      return { request: existing as ShelterRequestRecord, ...replay };
    }

    const current = await this.getById(params.organisationId, params.requestId);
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
    const nextGsi2 = shelterRequestGsi2Keys({
      orgId: current.organisationId,
      shelterId: current.shelterId,
      status: nextStatus,
      createdAt: current.createdAt,
      requestId: current.requestId
    });
    const nextGsi3 = shelterRequestGsi3Keys({
      orgId: current.organisationId,
      status: nextStatus,
      createdAt: current.createdAt,
      requestId: current.requestId
    });

    const nextIdemp: IdempotencyRecord = {
      ...params.idempotency,
      responseBody: { data: { request: updated } }
    };

    try {
      await this.docClient.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: this.tableName,
                Key: shelterRequestKey(params.organisationId, params.requestId),
                UpdateExpression:
                  "SET #status = :nextStatus, approvedQty = :approvedQty, reviewedBy = :reviewerId, reviewedAt = :nowIso, updatedAt = :nowIso, GSI2SK = :gsi2sk, GSI3SK = :gsi3sk" +
                  (params.reason !== undefined ? ", reason = :reason" : ""),
                ConditionExpression:
                  "attribute_exists(PK) AND #status = :submitted",
                ExpressionAttributeNames: { "#status": "status" },
                ExpressionAttributeValues: {
                  ":submitted": "SUBMITTED",
                  ":nextStatus": nextStatus,
                  ":approvedQty": updated.approvedQty,
                  ":reviewerId": params.reviewerId,
                  ":nowIso": params.nowIso,
                  ":gsi2sk": nextGsi2.GSI2SK,
                  ":gsi3sk": nextGsi3.GSI3SK,
                  ...(params.reason !== undefined
                    ? { ":reason": params.reason }
                    : {})
                }
              }
            },
            buildAuditPutItem(this.tableName, params.auditEvent),
            buildIdempotencyPutItem(this.tableName, nextIdemp)
          ]
        })
      );
      return { request: updated };
    } catch (error) {
      if (isTransactionConflict(error)) {
        const concurrent = await resolveIdempotentReplayHelper(
          this.idempotencyRepo,
          params.idempotency
        );
        if (concurrent) return { request: updated, ...concurrent };
        throw new AppError(
          409,
          "CONFLICT",
          "Shelter request review conflicted with an already completed review."
        );
      }
      throw error;
    }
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
    const replay = await resolveIdempotentReplayHelper(
      this.idempotencyRepo,
      params.idempotency
    );
    if (replay) {
      const existing = await this.getById(
        params.organisationId,
        params.requestId
      );
      return { request: existing as ShelterRequestRecord, ...replay };
    }

    const current = await this.getById(params.organisationId, params.requestId);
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
    const nextApprovedQty = cancellingRemainderOnly ? current.allocatedQty : 0;

    const updated: ShelterRequestRecord = {
      ...current,
      approvedQty: nextApprovedQty,
      status: nextStatus,
      reason: params.reason ?? current.reason,
      cancelledBy: params.actorId,
      cancelledAt: params.nowIso,
      updatedAt: params.nowIso
    };
    const nextGsi2 = shelterRequestGsi2Keys({
      orgId: current.organisationId,
      shelterId: current.shelterId,
      status: nextStatus,
      createdAt: current.createdAt,
      requestId: current.requestId
    });
    const nextGsi3 = shelterRequestGsi3Keys({
      orgId: current.organisationId,
      status: nextStatus,
      createdAt: current.createdAt,
      requestId: current.requestId
    });

    const nextIdemp: IdempotencyRecord = {
      ...params.idempotency,
      responseBody: { data: { request: updated } }
    };

    try {
      await this.docClient.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: this.tableName,
                Key: shelterRequestKey(params.organisationId, params.requestId),
                UpdateExpression:
                  "SET #status = :nextStatus, approvedQty = :nextApproved, cancelledBy = :actorId, cancelledAt = :nowIso, updatedAt = :nowIso, GSI2SK = :gsi2sk, GSI3SK = :gsi3sk" +
                  (params.reason !== undefined ? ", reason = :reason" : ""),
                ConditionExpression: cancellingRemainderOnly
                  ? "attribute_exists(PK) AND allocatedQty = :expectedAlloc AND approvedQty > :expectedAlloc"
                  : "attribute_exists(PK) AND allocatedQty = :zero AND (#status = :sub OR #status = :app OR #status = :part)",
                ExpressionAttributeNames: { "#status": "status" },
                ExpressionAttributeValues: {
                  ":nextStatus": nextStatus,
                  ":nextApproved": nextApprovedQty,
                  ":actorId": params.actorId,
                  ":nowIso": params.nowIso,
                  ":gsi2sk": nextGsi2.GSI2SK,
                  ":gsi3sk": nextGsi3.GSI3SK,
                  ...(cancellingRemainderOnly
                    ? { ":expectedAlloc": current.allocatedQty }
                    : {
                        ":zero": 0,
                        ":sub": "SUBMITTED",
                        ":app": "APPROVED",
                        ":part": "PARTIALLY_APPROVED"
                      }),
                  ...(params.reason !== undefined
                    ? { ":reason": params.reason }
                    : {})
                }
              }
            },
            buildAuditPutItem(this.tableName, params.auditEvent),
            buildIdempotencyPutItem(this.tableName, nextIdemp)
          ]
        })
      );
      return { request: updated };
    } catch (error) {
      if (isTransactionConflict(error)) {
        const concurrent = await resolveIdempotentReplayHelper(
          this.idempotencyRepo,
          params.idempotency
        );
        if (concurrent) return { request: updated, ...concurrent };
        throw new AppError(
          409,
          "CONFLICT",
          "Shelter request cancellation conflicted with an allocation update."
        );
      }
      throw error;
    }
  }
}

export class DynamoPickupTaskRepository implements PickupTaskRepository {
  constructor(
    private readonly docClient: DynamoDBDocumentClient,
    private readonly tableName: string,
    private readonly inventoryRepo: DynamoInventoryRepository,
    private readonly idempotencyRepo: IdempotencyRepository
  ) {}

  async getById(
    organisationId: string,
    taskId: string
  ): Promise<PickupTaskRecord | null> {
    const res = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: pickupTaskKey(organisationId, taskId),
        ConsistentRead: true
      })
    );
    return res.Item ? mapPickupTaskItem(res.Item) : null;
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
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
        ExpressionAttributeValues: {
          ":pk": `ORG#${organisationId}`,
          ":prefix": "TASK#"
        },
        ConsistentRead: true
      })
    );

    return (res.Items ?? [])
      .map(mapPickupTaskItem)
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
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async claimAtomic(params: {
    centreUpdatedAt: string;
    organisationId: string;
    taskId: string;
    volunteerId: string;
    nowIso: string;
    claimExpiresAt: string;
    auditEvent: AuditEventRecord;
    idempotency: IdempotencyRecord;
  }): Promise<PickupTaskMutationResult> {
    const replay = await resolveIdempotentReplayHelper(
      this.idempotencyRepo,
      params.idempotency
    );
    if (replay) {
      return { task: {} as PickupTaskRecord, ...replay };
    }

    const current = await this.getById(params.organisationId, params.taskId);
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
    const gsi1 = pickupTaskGsi1Keys({
      volunteerId: params.volunteerId,
      status: "CLAIMED",
      createdAt: current.createdAt,
      taskId: current.taskId
    });
    const gsi2 = pickupTaskGsi2Keys({
      orgId: current.organisationId,
      status: "CLAIMED",
      createdAt: current.createdAt,
      taskId: current.taskId
    });
    const nextIdemp: IdempotencyRecord = {
      ...params.idempotency,
      responseBody: { data: { task: nextTask } }
    };

    try {
      await this.docClient.send(
        new TransactWriteCommand({
          TransactItems: [
            ...eligibilityConditions(this.tableName,current.organisationId,current.centreId,params.centreUpdatedAt),
            {ConditionCheck:{
              TableName:this.tableName,
              Key:membershipBaseKey(current.organisationId,params.volunteerId,"VOLUNTEER","ORGANISATION"),
              ConditionExpression:"#status = :active",ExpressionAttributeNames:{"#status":"status"},
              ExpressionAttributeValues:{":active":"ACTIVE"}
            }},
            {
              Update: {
                TableName: this.tableName,
                Key: pickupTaskKey(current.organisationId, current.taskId),
                UpdateExpression:
                  "SET #status = :claimed, volunteerId = :volId, claimedAt = :nowIso, claimExpiresAt = :expAt, updatedAt = :nowIso, GSI1PK = :gsi1pk, GSI1SK = :gsi1sk, GSI2SK = :gsi2sk",
                ConditionExpression:
                  "attribute_exists(PK) AND (#status = :avail OR (#status = :claimed AND claimExpiresAt <= :nowIso))",
                ExpressionAttributeNames: { "#status": "status" },
                ExpressionAttributeValues: {
                  ":claimed": "CLAIMED",
                  ":avail": "AVAILABLE",
                  ":volId": params.volunteerId,
                  ":nowIso": params.nowIso,
                  ":expAt": params.claimExpiresAt,
                  ":gsi1pk": gsi1.GSI1PK,
                  ":gsi1sk": gsi1.GSI1SK,
                  ":gsi2sk": gsi2.GSI2SK
                }
              }
            },
            buildAuditPutItem(this.tableName, params.auditEvent),
            buildIdempotencyPutItem(this.tableName, nextIdemp)
          ]
        })
      );
      return { task: nextTask };
    } catch (error) {
      if (isTransactionConflict(error)) {
        const concurrent = await resolveIdempotentReplayHelper(
          this.idempotencyRepo,
          params.idempotency
        );
        if (concurrent) return { task: nextTask, ...concurrent };
        throw new AppError(
          409,
          "CONFLICT",
          "Pickup task was claimed concurrently by another volunteer."
        );
      }
      throw error;
    }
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
    const replay = await resolveIdempotentReplayHelper(
      this.idempotencyRepo,
      params.idempotency
    );
    if (replay) {
      return { task: {} as PickupTaskRecord, ...replay };
    }

    const current = await this.getById(params.organisationId, params.taskId);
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
    const gsi2 = pickupTaskGsi2Keys({
      orgId: current.organisationId,
      status: "AVAILABLE",
      createdAt: current.createdAt,
      taskId: current.taskId
    });
    const nextIdemp: IdempotencyRecord = {
      ...params.idempotency,
      responseBody: { data: { task: nextTask } }
    };

    try {
      await this.docClient.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: this.tableName,
                Key: pickupTaskKey(current.organisationId, current.taskId),
                UpdateExpression:
                  "SET #status = :avail, updatedAt = :nowIso, GSI2SK = :gsi2sk REMOVE volunteerId, claimedAt, claimExpiresAt, GSI1PK, GSI1SK",
                ConditionExpression: params.allowAnyClaimingVolunteer
                  ? "attribute_exists(PK) AND #status = :claimed"
                  : "attribute_exists(PK) AND #status = :claimed AND volunteerId = :actorId",
                ExpressionAttributeNames: { "#status": "status" },
                ExpressionAttributeValues: {
                  ":avail": "AVAILABLE",
                  ":claimed": "CLAIMED",
                  ":nowIso": params.nowIso,
                  ":gsi2sk": gsi2.GSI2SK,
                  ...(!params.allowAnyClaimingVolunteer
                    ? { ":actorId": params.actorId }
                    : {})
                }
              }
            },
            buildAuditPutItem(this.tableName, params.auditEvent),
            buildIdempotencyPutItem(this.tableName, nextIdemp)
          ]
        })
      );
      return { task: nextTask };
    } catch (error) {
      if (isTransactionConflict(error)) {
        const concurrent = await resolveIdempotentReplayHelper(
          this.idempotencyRepo,
          params.idempotency
        );
        if (concurrent) return { task: nextTask, ...concurrent };
        throw new AppError(
          409,
          "CONFLICT",
          "Pickup release conflicted with a concurrent state change."
        );
      }
      throw error;
    }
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
    const replay = await resolveIdempotentReplayHelper(
      this.idempotencyRepo,
      params.idempotency
    );
    if (replay) {
      return {
        task: {} as PickupTaskRecord,
        allocation: {} as AllocationRecord,
        balance: {} as InventoryBalanceRecord,
        ...replay
      };
    }

    const currentTask = await this.getById(params.organisationId, params.taskId);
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

    const allocRes = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: allocationKey(params.organisationId, currentTask.allocationId),
        ConsistentRead: true
      })
    );
    const currentAlloc = allocRes.Item ? mapAllocationItem(allocRes.Item) : null;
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

    const balance = await this.inventoryRepo.getBalance(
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
    const taskGsi1 = pickupTaskGsi1Keys({
      volunteerId: currentTask.volunteerId,
      status: "IN_TRANSIT",
      createdAt: currentTask.createdAt,
      taskId: currentTask.taskId
    });
    const taskGsi2 = pickupTaskGsi2Keys({
      orgId: currentTask.organisationId,
      status: "IN_TRANSIT",
      createdAt: currentTask.createdAt,
      taskId: currentTask.taskId
    });
    const allocGsi2 = allocationGsi2Keys({
      orgId: currentAlloc.organisationId,
      requestId: currentAlloc.requestId,
      status: "PICKUP_IN_PROGRESS",
      createdAt: currentAlloc.createdAt,
      allocationId: currentAlloc.allocationId
    });
    const nextIdemp: IdempotencyRecord = {
      ...params.idempotency,
      responseBody: {
        data: {
          task: nextTask,
          allocation: nextAlloc,
          balance: nextBalance
        }
      }
    };

    try {
      await this.docClient.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: this.tableName,
                Key: inventoryBalanceKey(
                  currentTask.organisationId,
                  currentTask.centreId,
                  currentTask.category
                ),
                UpdateExpression:
                  "SET reserved = :nextRes, inTransit = :nextInTransit, #ver = :nextVer, updatedAt = :nowIso",
                ConditionExpression:
                  "attribute_exists(PK) AND #ver = :expectedVer AND reserved >= :qty",
                ExpressionAttributeNames: { "#ver": "version" },
                ExpressionAttributeValues: {
                  ":nextRes": nextBalance.reserved,
                  ":nextInTransit": nextBalance.inTransit,
                  ":nextVer": nextBalance.version,
                  ":expectedVer": balance!.version,
                  ":qty": currentTask.quantity,
                  ":nowIso": params.nowIso
                }
              }
            },
            {
              Update: {
                TableName: this.tableName,
                Key: pickupTaskKey(currentTask.organisationId, currentTask.taskId),
                UpdateExpression:
                  "SET #status = :inTransit, pickedUpAt = :nowIso, handoverConfirmedBy = :actorId, updatedAt = :nowIso, GSI1SK = :gsi1sk, GSI2SK = :gsi2sk" +
                  (params.handoverNotes !== undefined
                    ? ", handoverNotes = :notes"
                    : "") +
                  " REMOVE claimExpiresAt",
                ConditionExpression:
                  "attribute_exists(PK) AND #status = :claimed AND volunteerId = :volId AND claimExpiresAt > :nowIso",
                ExpressionAttributeNames: { "#status": "status" },
                ExpressionAttributeValues: {
                  ":inTransit": "IN_TRANSIT",
                  ":claimed": "CLAIMED",
                  ":volId": currentTask.volunteerId,
                  ":actorId": params.actorId,
                  ":nowIso": params.nowIso,
                  ":gsi1sk": taskGsi1.GSI1SK,
                  ":gsi2sk": taskGsi2.GSI2SK,
                  ...(params.handoverNotes !== undefined
                    ? { ":notes": params.handoverNotes }
                    : {})
                }
              }
            },
            {
              Update: {
                TableName: this.tableName,
                Key: allocationKey(
                  currentAlloc.organisationId,
                  currentAlloc.allocationId
                ),
                UpdateExpression:
                  "SET #status = :pip, updatedAt = :nowIso, GSI2SK = :gsi2sk",
                ConditionExpression:
                  "attribute_exists(PK) AND #status = :reserved",
                ExpressionAttributeNames: { "#status": "status" },
                ExpressionAttributeValues: {
                  ":pip": "PICKUP_IN_PROGRESS",
                  ":reserved": "RESERVED",
                  ":nowIso": params.nowIso,
                  ":gsi2sk": allocGsi2.GSI2SK
                }
              }
            },
            {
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
            },
            buildAuditPutItem(this.tableName, params.auditEvent),
            buildIdempotencyPutItem(this.tableName, nextIdemp)
          ]
        })
      );

      return {
        task: nextTask,
        allocation: nextAlloc,
        balance: nextBalance
      };
    } catch (error) {
      if (isTransactionConflict(error)) {
        const concurrent = await resolveIdempotentReplayHelper(
          this.idempotencyRepo,
          params.idempotency
        );
        if (concurrent) {
          return {
            task: nextTask,
            allocation: nextAlloc,
            balance: nextBalance,
            ...concurrent
          };
        }
        throw new AppError(
          409,
          "CONFLICT",
          "Handover conflicted with a concurrent claim, cancellation, or duplicate handover."
        );
      }
      throw error;
    }
  }
}

export class DynamoDeliveryVerificationRepository
  implements DeliveryVerificationRepository
{
  constructor(
    private readonly docClient: DynamoDBDocumentClient,
    private readonly tableName: string,
    private readonly taskRepo: DynamoPickupTaskRepository,
    private readonly requestRepo: DynamoShelterRequestRepository,
    private readonly inventoryRepo: DynamoInventoryRepository,
    private readonly idempotencyRepo: IdempotencyRepository
  ) {}

  async getByTaskId(
    organisationId: string,
    taskId: string
  ): Promise<DeliveryVerificationRecord | null> {
    const res = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: deliveryVerificationKey(organisationId, taskId),
        ConsistentRead: true
      })
    );
    return res.Item ? mapDeliveryVerificationItem(res.Item) : null;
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
    const replay = await resolveIdempotentReplayHelper(
      this.idempotencyRepo,
      params.idempotency
    );
    if (replay) {
      return {
        verification: {} as DeliveryVerificationRecord,
        ...replay
      };
    }

    const task = await this.taskRepo.getById(params.organisationId, params.taskId);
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

    const existing = await this.getByTaskId(params.organisationId, params.taskId);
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
      const responsePayload = {
        data: {
          taskId: existing.taskId,
          status: existing.status,
          requestedBy: existing.requestedBy ?? params.volunteerId,
          requestedAt: existing.requestedAt ?? existing.updatedAt,
          ...(hasUnexpiredActive && existing.expiresAt
            ? { expiresAt: existing.expiresAt }
            : {})
        }
      };
      try {
        await this.docClient.send(
          new TransactWriteCommand({
            TransactItems: [
              {
                ConditionCheck: {
                  TableName: this.tableName,
                  Key: pickupTaskKey(params.organisationId, params.taskId),
                  ConditionExpression:
                    "attribute_exists(PK) AND #status = :inTransit AND volunteerId = :volId",
                  ExpressionAttributeNames: { "#status": "status" },
                  ExpressionAttributeValues: {
                    ":inTransit": "IN_TRANSIT",
                    ":volId": params.volunteerId
                  }
                }
              },
              {
                ConditionCheck: {
                  TableName: this.tableName,
                  Key: deliveryVerificationKey(
                    params.organisationId,
                    params.taskId
                  ),
                  ConditionExpression:
                    "attribute_exists(PK) AND #status = :expectedStatus",
                  ExpressionAttributeNames: { "#status": "status" },
                  ExpressionAttributeValues: {
                    ":expectedStatus": existing.status
                  }
                }
              },
              buildIdempotencyPutItem(this.tableName, {
                ...params.idempotency,
                statusCode: 200,
                responseBody: responsePayload
              })
            ]
          })
        );
      } catch (error) {
        if (isTransactionConflict(error)) {
          throw new AppError(
            409,
            "CONFLICT",
            "Delivery verification state changed concurrently."
          );
        }
        throw error;
      }
      return { verification: existing };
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

    const responsePayload = {
      data: {
        taskId: nextVerification.taskId,
        status: nextVerification.status,
        requestedBy: nextVerification.requestedBy,
        requestedAt: nextVerification.requestedAt
      }
    };

    try {
      await this.docClient.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              ConditionCheck: {
                TableName: this.tableName,
                Key: pickupTaskKey(params.organisationId, params.taskId),
                ConditionExpression:
                  "attribute_exists(PK) AND #status = :inTransit AND volunteerId = :volId",
                ExpressionAttributeNames: { "#status": "status" },
                ExpressionAttributeValues: {
                  ":inTransit": "IN_TRANSIT",
                  ":volId": params.volunteerId
                }
              }
            },
            {
              Put: {
                TableName: this.tableName,
                Item: {
                  ...deliveryVerificationKey(
                    params.organisationId,
                    params.taskId
                  ),
                  ...nextVerification
                },
                ConditionExpression: existing
                  ? "attribute_exists(PK) AND #status = :active AND updatedAt = :expectedUpdatedAt"
                  : "attribute_not_exists(PK)",
                ...(existing
                  ? {
                      ExpressionAttributeNames: { "#status": "status" },
                      ExpressionAttributeValues: {
                        ":active": "ACTIVE",
                        ":expectedUpdatedAt": existing.updatedAt
                      }
                    }
                  : {})
              }
            },
            buildAuditPutItem(this.tableName, params.auditEvent),
            buildIdempotencyPutItem(this.tableName, {
              ...params.idempotency,
              statusCode: 200,
              responseBody: responsePayload
            })
          ]
        })
      );
      return { verification: nextVerification };
    } catch (error) {
      if (isTransactionConflict(error)) {
        const concurrent = await resolveIdempotentReplayHelper(
          this.idempotencyRepo,
          params.idempotency
        );
        if (concurrent) {
          return {
            verification: nextVerification,
            ...concurrent
          };
        }
        throw new AppError(
          409,
          "CONFLICT",
          "Delivery verification state changed concurrently."
        );
      }
      throw error;
    }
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
    const priorIdemp = await this.idempotencyRepo.get({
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

    const task = await this.taskRepo.getById(params.organisationId, params.taskId);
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

    const existing = await this.getByTaskId(params.organisationId, params.taskId);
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

    try {
      await this.docClient.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              ConditionCheck: {
                TableName: this.tableName,
                Key: pickupTaskKey(params.organisationId, params.taskId),
                ConditionExpression:
                  "attribute_exists(PK) AND #status = :inTransit AND shelterId = :shelterId",
                ExpressionAttributeNames: { "#status": "status" },
                ExpressionAttributeValues: {
                  ":inTransit": "IN_TRANSIT",
                  ":shelterId": params.shelterId
                }
              }
            },
            {
              Put: {
                TableName: this.tableName,
                Item: {
                  ...deliveryVerificationKey(
                    params.organisationId,
                    params.taskId
                  ),
                  ...nextVerification
                },
                ConditionExpression:
                  "attribute_exists(PK) AND (#status = :requested OR #status = :active) AND updatedAt = :expectedUpdatedAt",
                ExpressionAttributeNames: { "#status": "status" },
                ExpressionAttributeValues: {
                  ":requested": "REQUESTED",
                  ":active": "ACTIVE",
                  ":expectedUpdatedAt": existing.updatedAt
                }
              }
            },
            buildAuditPutItem(this.tableName, params.auditEvent),
            buildIdempotencyPutItem(this.tableName, {
              ...params.idempotency,
              responseBody: {
                data: {
                  taskId: params.taskId,
                  expiresAt: params.expiresAt,
                  regenerated: wasActive,
                  redacted: true
                }
              }
            })
          ]
        })
      );
      return { verification: nextVerification, regenerated: wasActive };
    } catch (error) {
      if (isTransactionConflict(error)) {
        throw new AppError(
          409,
          "CONFLICT",
          "Delivery verification state changed concurrently."
        );
      }
      throw error;
    }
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
    const replay = await resolveIdempotentReplayHelper(
      this.idempotencyRepo,
      params.idempotency
    );
    if (replay) {
      return {
        task: {} as PickupTaskRecord,
        allocation: {} as AllocationRecord,
        request: {} as ShelterRequestRecord,
        balance: {} as InventoryBalanceRecord,
        ...replay
      };
    }

    const currentTask = await this.taskRepo.getById(
      params.organisationId,
      params.taskId
    );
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

    const verification = await this.getByTaskId(
      params.organisationId,
      params.taskId
    );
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
      const nextStatus: DeliveryVerificationStatus = locked ? "LOCKED" : "ACTIVE";
      try {
        await this.docClient.send(
          new TransactWriteCommand({
            TransactItems: [
              {
                Update: {
                  TableName: this.tableName,
                  Key: deliveryVerificationKey(
                    params.organisationId,
                    params.taskId
                  ),
                  UpdateExpression:
                    "SET attemptCount = :nextAttempts, #status = :nextStatus, updatedAt = :nowIso" +
                    (locked ? ", lockedAt = :nowIso" : ""),
                  ConditionExpression:
                    "attribute_exists(PK) AND #status = :active AND attemptCount = :expectedAttempts",
                  ExpressionAttributeNames: { "#status": "status" },
                  ExpressionAttributeValues: {
                    ":nextAttempts": nextAttempts,
                    ":nextStatus": nextStatus,
                    ":active": "ACTIVE",
                    ":expectedAttempts": verification.attemptCount,
                    ":nowIso": params.nowIso
                  }
                }
              },
              buildAuditPutItem(this.tableName, params.failedAuditEvent)
            ]
          })
        );
      } catch (error) {
        if (isTransactionConflict(error)) {
          throw new AppError(
            409,
            "CONFLICT",
            "Verification attempt conflicted with a concurrent update."
          );
        }
        throw error;
      }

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

    const [allocRes, request, balance] = await Promise.all([
      this.docClient.send(
        new GetCommand({
          TableName: this.tableName,
          Key: allocationKey(params.organisationId, currentTask.allocationId),
          ConsistentRead: true
        })
      ),
      this.requestRepo.getById(params.organisationId, currentTask.requestId),
      this.inventoryRepo.getBalance(
        params.organisationId,
        currentTask.centreId,
        currentTask.category
      )
    ]);

    const currentAlloc = allocRes.Item ? mapAllocationItem(allocRes.Item) : null;
    if (!currentAlloc || currentAlloc.status !== "PICKUP_IN_PROGRESS") {
      throw new AppError(
        409,
        "CONFLICT",
        "Associated allocation is not ready for delivery completion."
      );
    }
    if (!request) {
      throw new AppError(404, "NOT_FOUND", "Associated shelter request not found.");
    }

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

    const taskGsi1 = pickupTaskGsi1Keys({
      volunteerId: currentTask.volunteerId,
      status: "DELIVERED",
      createdAt: currentTask.createdAt,
      taskId: currentTask.taskId
    });
    const taskGsi2 = pickupTaskGsi2Keys({
      orgId: currentTask.organisationId,
      status: "DELIVERED",
      createdAt: currentTask.createdAt,
      taskId: currentTask.taskId
    });
    const allocGsi2 = allocationGsi2Keys({
      orgId: currentAlloc.organisationId,
      requestId: currentAlloc.requestId,
      status: "DELIVERED",
      createdAt: currentAlloc.createdAt,
      allocationId: currentAlloc.allocationId
    });
    const reqGsi2 = shelterRequestGsi2Keys({
      orgId: request.organisationId,
      shelterId: request.shelterId,
      status: nextReqStatus,
      createdAt: request.createdAt,
      requestId: request.requestId
    });
    const reqGsi3 = shelterRequestGsi3Keys({
      orgId: request.organisationId,
      status: nextReqStatus,
      createdAt: request.createdAt,
      requestId: request.requestId
    });

    const nextIdemp: IdempotencyRecord = {
      ...params.idempotency,
      responseBody: {
        data: {
          task: nextTask,
          allocation: nextAlloc,
          request: nextRequest,
          balance: nextBalance
        }
      }
    };

    try {
      await this.docClient.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: this.tableName,
                Key: deliveryVerificationKey(
                  params.organisationId,
                  params.taskId
                ),
                UpdateExpression:
                  "SET #status = :verified, verifiedBy = :actorId, verifiedAt = :nowIso, updatedAt = :nowIso",
                ConditionExpression:
                  "attribute_exists(PK) AND #status = :active AND attemptCount = :expectedAttempts AND expiresAt >= :nowIso",
                ExpressionAttributeNames: { "#status": "status" },
                ExpressionAttributeValues: {
                  ":verified": "VERIFIED",
                  ":active": "ACTIVE",
                  ":expectedAttempts": verification.attemptCount,
                  ":actorId": params.actorId,
                  ":nowIso": params.nowIso
                }
              }
            },
            {
              Update: {
                TableName: this.tableName,
                Key: pickupTaskKey(currentTask.organisationId, currentTask.taskId),
                UpdateExpression:
                  "SET #status = :delivered, deliveredAt = :nowIso, verifiedBy = :actorId, updatedAt = :nowIso, GSI1SK = :gsi1sk, GSI2SK = :gsi2sk",
                ConditionExpression:
                  "attribute_exists(PK) AND #status = :inTransit AND volunteerId = :volId",
                ExpressionAttributeNames: { "#status": "status" },
                ExpressionAttributeValues: {
                  ":delivered": "DELIVERED",
                  ":inTransit": "IN_TRANSIT",
                  ":volId": params.expectedVolunteerId,
                  ":actorId": params.actorId,
                  ":nowIso": params.nowIso,
                  ":gsi1sk": taskGsi1.GSI1SK,
                  ":gsi2sk": taskGsi2.GSI2SK
                }
              }
            },
            {
              Update: {
                TableName: this.tableName,
                Key: allocationKey(
                  currentAlloc.organisationId,
                  currentAlloc.allocationId
                ),
                UpdateExpression:
                  "SET #status = :delivered, updatedAt = :nowIso, GSI2SK = :gsi2sk",
                ConditionExpression: "attribute_exists(PK) AND #status = :pip",
                ExpressionAttributeNames: { "#status": "status" },
                ExpressionAttributeValues: {
                  ":delivered": "DELIVERED",
                  ":pip": "PICKUP_IN_PROGRESS",
                  ":nowIso": params.nowIso,
                  ":gsi2sk": allocGsi2.GSI2SK
                }
              }
            },
            {
              Update: {
                TableName: this.tableName,
                Key: shelterRequestKey(request.organisationId, request.requestId),
                UpdateExpression:
                  "SET fulfilledQty = :nextFulfilled, #status = :nextReqStatus, updatedAt = :nowIso, GSI2SK = :gsi2sk, GSI3SK = :gsi3sk",
                ConditionExpression:
                  "attribute_exists(PK) AND fulfilledQty = :expectedFulfilled AND approvedQty >= :nextFulfilled",
                ExpressionAttributeNames: { "#status": "status" },
                ExpressionAttributeValues: {
                  ":nextFulfilled": nextFulfilled,
                  ":expectedFulfilled": request.fulfilledQty,
                  ":nextReqStatus": nextReqStatus,
                  ":nowIso": params.nowIso,
                  ":gsi2sk": reqGsi2.GSI2SK,
                  ":gsi3sk": reqGsi3.GSI3SK
                }
              }
            },
            {
              Update: {
                TableName: this.tableName,
                Key: inventoryBalanceKey(
                  currentTask.organisationId,
                  currentTask.centreId,
                  currentTask.category
                ),
                UpdateExpression:
                  "SET inTransit = :nextInTransit, delivered = :nextDelivered, #ver = :nextVer, updatedAt = :nowIso",
                ConditionExpression:
                  "attribute_exists(PK) AND #ver = :expectedVer AND inTransit >= :qty",
                ExpressionAttributeNames: { "#ver": "version" },
                ExpressionAttributeValues: {
                  ":nextInTransit": nextBalance.inTransit,
                  ":nextDelivered": nextBalance.delivered,
                  ":nextVer": nextBalance.version,
                  ":expectedVer": balance!.version,
                  ":qty": currentTask.quantity,
                  ":nowIso": params.nowIso
                }
              }
            },
            {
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
            },
            buildAuditPutItem(this.tableName, params.verifiedAuditEvent),
            buildIdempotencyPutItem(this.tableName, nextIdemp)
          ]
        })
      );

      return {
        task: nextTask,
        allocation: nextAlloc,
        request: nextRequest,
        balance: nextBalance
      };
    } catch (error) {
      if (isTransactionConflict(error)) {
        const concurrent = await resolveIdempotentReplayHelper(
          this.idempotencyRepo,
          params.idempotency
        );
        if (concurrent) {
          return {
            task: nextTask,
            allocation: nextAlloc,
            request: nextRequest,
            balance: nextBalance,
            ...concurrent
          };
        }
        throw new AppError(
          409,
          "CONFLICT",
          "Delivery verification conflicted with a concurrent completion or update."
        );
      }
      throw error;
    }
  }
}

export class DynamoAllocationRepository implements AllocationRepository {
  constructor(
    private readonly docClient: DynamoDBDocumentClient,
    private readonly tableName: string,
    private readonly requestRepo: DynamoShelterRequestRepository,
    private readonly inventoryRepo: DynamoInventoryRepository,
    private readonly taskRepo: DynamoPickupTaskRepository,
    private readonly idempotencyRepo: IdempotencyRepository
  ) {}

  async getById(
    organisationId: string,
    allocationId: string
  ): Promise<AllocationRecord | null> {
    const res = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: allocationKey(organisationId, allocationId),
        ConsistentRead: true
      })
    );
    return res.Item ? mapAllocationItem(res.Item) : null;
  }

  async listByOrganisation(
    organisationId: string,
    filters?: { requestId?: string; centreId?: string; status?: AllocationStatus }
  ): Promise<AllocationRecord[]> {
    if (filters?.requestId) {
      const res = await this.docClient.send(
        new QueryCommand({
          TableName: this.tableName,
          IndexName: "GSI2",
          KeyConditionExpression: filters.status
            ? "GSI2PK = :gsi2pk AND begins_with(GSI2SK, :status)"
            : "GSI2PK = :gsi2pk",
          ExpressionAttributeValues: {
            ":gsi2pk": `SCOPE#${organisationId}#${filters.requestId}#ALLOCATION`,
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
            [this.tableName]: { Keys: keys, ConsistentRead: true }
          }
        })
      );
      return (batch.Responses?.[this.tableName] ?? [])
        .map(mapAllocationItem)
        .filter((a) => (filters.centreId ? a.centreId === filters.centreId : true))
        .filter((a) => (filters.status ? a.status === filters.status : true))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }

    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
        ExpressionAttributeValues: {
          ":pk": `ORG#${organisationId}`,
          ":prefix": "ALLOCATION#"
        },
        ConsistentRead: true
      })
    );
    return (res.Items ?? [])
      .map(mapAllocationItem)
      .filter((a) => (filters?.centreId ? a.centreId === filters.centreId : true))
      .filter((a) => (filters?.status ? a.status === filters.status : true))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async allocateAtomic(params: {
    allocation: AllocationRecord;
    task: PickupTaskRecord;
    movement: InventoryMovementRecord;
    auditEvent: AuditEventRecord;
    idempotency: IdempotencyRecord;
  }): Promise<AllocationCommitResult> {
    const replay = await resolveIdempotentReplayHelper(
      this.idempotencyRepo,
      params.idempotency
    );
    if (replay) {
      return {
        allocation: params.allocation,
        task: params.task,
        balance: createEmptyInventoryBalance(
          params.allocation.organisationId,
          params.allocation.centreId,
          params.allocation.category,
          params.allocation.updatedAt
        ),
        request: {} as ShelterRequestRecord,
        ...replay
      };
    }

    const { allocation, task } = params;
    const request = await this.requestRepo.getById(
      allocation.organisationId,
      allocation.requestId
    );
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

    const balance = await this.inventoryRepo.getBalance(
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

    const allocGsi2 = allocationGsi2Keys({
      orgId: allocation.organisationId,
      requestId: allocation.requestId,
      status: allocation.status,
      createdAt: allocation.createdAt,
      allocationId: allocation.allocationId
    });
    const taskGsi2 = pickupTaskGsi2Keys({
      orgId: task.organisationId,
      status: task.status,
      createdAt: task.createdAt,
      taskId: task.taskId
    });

    const nextIdemp: IdempotencyRecord = {
      ...params.idempotency,
      responseBody: {
        data: {
          allocation,
          task,
          balance: nextBalance,
          request: nextRequest
        }
      }
    };

    try {
      await this.docClient.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: this.tableName,
                Key: inventoryBalanceKey(
                  allocation.organisationId,
                  allocation.centreId,
                  allocation.category
                ),
                UpdateExpression:
                  "SET available = :nextAvail, reserved = :nextRes, #ver = :nextVer, updatedAt = :nowIso",
                ConditionExpression:
                  "attribute_exists(PK) AND #ver = :expectedVer AND available >= :qty",
                ExpressionAttributeNames: { "#ver": "version" },
                ExpressionAttributeValues: {
                  ":nextAvail": nextBalance.available,
                  ":nextRes": nextBalance.reserved,
                  ":nextVer": nextBalance.version,
                  ":expectedVer": balance!.version,
                  ":qty": allocation.quantity,
                  ":nowIso": allocation.updatedAt
                }
              }
            },
            {
              Update: {
                TableName: this.tableName,
                Key: shelterRequestKey(
                  request.organisationId,
                  request.requestId
                ),
                UpdateExpression:
                  "SET allocatedQty = :nextAlloc, updatedAt = :nowIso",
                ConditionExpression:
                  "attribute_exists(PK) AND allocatedQty = :expectedAlloc AND approvedQty >= :nextAlloc AND (#status = :app OR #status = :part)",
                ExpressionAttributeNames: { "#status": "status" },
                ExpressionAttributeValues: {
                  ":nextAlloc": nextRequest.allocatedQty,
                  ":expectedAlloc": request.allocatedQty,
                  ":nowIso": allocation.updatedAt,
                  ":app": "APPROVED",
                  ":part": "PARTIALLY_APPROVED"
                }
              }
            },
            {
              Put: {
                TableName: this.tableName,
                Item: {
                  ...allocationKey(
                    allocation.organisationId,
                    allocation.allocationId
                  ),
                  ...allocGsi2,
                  ...allocation
                },
                ConditionExpression: "attribute_not_exists(PK)"
              }
            },
            {
              Put: {
                TableName: this.tableName,
                Item: {
                  ...pickupTaskKey(task.organisationId, task.taskId),
                  ...taskGsi2,
                  ...task
                },
                ConditionExpression: "attribute_not_exists(PK)"
              }
            },
            {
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
            },
            buildAuditPutItem(this.tableName, params.auditEvent),
            buildIdempotencyPutItem(this.tableName, nextIdemp)
          ]
        })
      );

      return {
        allocation,
        task,
        balance: nextBalance,
        request: nextRequest
      };
    } catch (error) {
      if (isTransactionConflict(error)) {
        const concurrent = await resolveIdempotentReplayHelper(
          this.idempotencyRepo,
          params.idempotency
        );
        if (concurrent) {
          return {
            allocation,
            task,
            balance: nextBalance,
            request: nextRequest,
            ...concurrent
          };
        }
        throw new AppError(
          409,
          "CONFLICT",
          "Allocation conflicted with concurrent inventory or request changes."
        );
      }
      throw error;
    }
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
    const replay = await resolveIdempotentReplayHelper(
      this.idempotencyRepo,
      params.idempotency
    );
    if (replay) {
      return {
        allocation: {} as AllocationRecord,
        task: {} as PickupTaskRecord,
        balance: {} as InventoryBalanceRecord,
        request: {} as ShelterRequestRecord,
        ...replay
      };
    }

    const currentAlloc = await this.getById(
      params.organisationId,
      params.allocationId
    );
    if (!currentAlloc) {
      throw new AppError(404, "NOT_FOUND", "Allocation not found.");
    }
    const currentTask = await this.taskRepo.getById(
      params.organisationId,
      currentAlloc.taskId
    );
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

    const currentRequest = await this.requestRepo.getById(
      params.organisationId,
      currentAlloc.requestId
    );
    if (!currentRequest) {
      throw new AppError(404, "NOT_FOUND", "Associated shelter request not found.");
    }

    const balance = await this.inventoryRepo.getBalance(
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

    const allocGsi2 = allocationGsi2Keys({
      orgId: currentAlloc.organisationId,
      requestId: currentAlloc.requestId,
      status: "CANCELLED",
      createdAt: currentAlloc.createdAt,
      allocationId: currentAlloc.allocationId
    });
    const taskGsi2 = pickupTaskGsi2Keys({
      orgId: currentTask.organisationId,
      status: "CANCELLED",
      createdAt: currentTask.createdAt,
      taskId: currentTask.taskId
    });

    const nextIdemp: IdempotencyRecord = {
      ...params.idempotency,
      responseBody: {
        data: {
          allocation: nextAllocation,
          task: nextTask,
          balance: nextBalance,
          request: nextRequest
        }
      }
    };

    try {
      await this.docClient.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: this.tableName,
                Key: inventoryBalanceKey(
                  currentAlloc.organisationId,
                  currentAlloc.centreId,
                  currentAlloc.category
                ),
                UpdateExpression:
                  "SET available = :nextAvail, reserved = :nextRes, #ver = :nextVer, updatedAt = :nowIso",
                ConditionExpression:
                  "attribute_exists(PK) AND #ver = :expectedVer AND reserved >= :qty",
                ExpressionAttributeNames: { "#ver": "version" },
                ExpressionAttributeValues: {
                  ":nextAvail": nextBalance.available,
                  ":nextRes": nextBalance.reserved,
                  ":nextVer": nextBalance.version,
                  ":expectedVer": balance!.version,
                  ":qty": currentAlloc.quantity,
                  ":nowIso": params.nowIso
                }
              }
            },
            {
              Update: {
                TableName: this.tableName,
                Key: allocationKey(
                  currentAlloc.organisationId,
                  currentAlloc.allocationId
                ),
                UpdateExpression:
                  "SET #status = :cancelled, cancelledBy = :actorId, cancelledAt = :nowIso, updatedAt = :nowIso, GSI2SK = :gsi2sk" +
                  (params.reason !== undefined
                    ? ", cancelReason = :reason"
                    : ""),
                ConditionExpression:
                  "attribute_exists(PK) AND #status = :reserved",
                ExpressionAttributeNames: { "#status": "status" },
                ExpressionAttributeValues: {
                  ":cancelled": "CANCELLED",
                  ":reserved": "RESERVED",
                  ":actorId": params.actorId,
                  ":nowIso": params.nowIso,
                  ":gsi2sk": allocGsi2.GSI2SK,
                  ...(params.reason !== undefined
                    ? { ":reason": params.reason }
                    : {})
                }
              }
            },
            {
              Update: {
                TableName: this.tableName,
                Key: pickupTaskKey(
                  currentTask.organisationId,
                  currentTask.taskId
                ),
                UpdateExpression:
                  "SET #status = :cancelled, cancelledAt = :nowIso, updatedAt = :nowIso, GSI2SK = :gsi2sk REMOVE volunteerId, claimedAt, claimExpiresAt, GSI1PK, GSI1SK",
                ConditionExpression:
                  "attribute_exists(PK) AND (#status = :avail OR #status = :claimed)",
                ExpressionAttributeNames: { "#status": "status" },
                ExpressionAttributeValues: {
                  ":cancelled": "CANCELLED",
                  ":avail": "AVAILABLE",
                  ":claimed": "CLAIMED",
                  ":nowIso": params.nowIso,
                  ":gsi2sk": taskGsi2.GSI2SK
                }
              }
            },
            {
              Update: {
                TableName: this.tableName,
                Key: shelterRequestKey(
                  currentRequest.organisationId,
                  currentRequest.requestId
                ),
                UpdateExpression:
                  "SET allocatedQty = :nextAlloc, updatedAt = :nowIso",
                ConditionExpression:
                  "attribute_exists(PK) AND allocatedQty = :expectedAlloc AND allocatedQty >= :qty",
                ExpressionAttributeValues: {
                  ":nextAlloc": nextRequest.allocatedQty,
                  ":expectedAlloc": currentRequest.allocatedQty,
                  ":qty": currentAlloc.quantity,
                  ":nowIso": params.nowIso
                }
              }
            },
            {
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
            },
            buildAuditPutItem(this.tableName, params.auditEvent),
            buildIdempotencyPutItem(this.tableName, nextIdemp)
          ]
        })
      );

      return {
        allocation: nextAllocation,
        task: nextTask,
        balance: nextBalance,
        request: nextRequest
      };
    } catch (error) {
      if (isTransactionConflict(error)) {
        const concurrent = await resolveIdempotentReplayHelper(
          this.idempotencyRepo,
          params.idempotency
        );
        if (concurrent) {
          return {
            allocation: nextAllocation,
            task: nextTask,
            balance: nextBalance,
            request: nextRequest,
            ...concurrent
          };
        }
        throw new AppError(
          409,
          "CONFLICT",
          "Allocation cancellation conflicted with concurrent task or stock update."
        );
      }
      throw error;
    }
  }
}

function mapPaymentItem(item: Record<string, unknown>): PaymentRecord {
  return {
    paymentId: String(item.paymentId),
    organisationId: String(item.organisationId),
    organisationName:
      typeof item.organisationName === "string"
        ? item.organisationName
        : undefined,
    donorId: String(item.donorId),
    provider: "RAZORPAY_TEST",
    providerOrderId: String(item.providerOrderId),
    providerPaymentId:
      typeof item.providerPaymentId === "string"
        ? item.providerPaymentId
        : undefined,
    amount: Number(item.amount),
    currency: "INR",
    signatureStatus: String(item.signatureStatus) as PaymentSignatureStatus,
    paymentStatus: String(item.paymentStatus) as PaymentStatus,
    failureReason:
      typeof item.failureReason === "string" ? item.failureReason : undefined,
    lastWebhookEventId:
      typeof item.lastWebhookEventId === "string"
        ? item.lastWebhookEventId
        : undefined,
    verifiedAt:
      typeof item.verifiedAt === "string" ? item.verifiedAt : undefined,
    createdAt: String(item.createdAt),
    updatedAt: String(item.updatedAt)
  };
}

function shouldAdvanceWebhookStatus(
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

export class DynamoPaymentRepository implements PaymentRepository {
  constructor(
    private readonly docClient: DynamoDBDocumentClient,
    private readonly tableName: string,
    private readonly idempotencyRepo: IdempotencyRepository
  ) {}

  async getById(
    organisationId: string,
    paymentId: string
  ): Promise<PaymentRecord | null> {
    const res = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: paymentKey(organisationId, paymentId),
        ConsistentRead: true
      })
    );
    return res.Item ? mapPaymentItem(res.Item) : null;
  }

  async findByProviderOrderId(
    providerOrderId: string
  ): Promise<PaymentRecord | null> {
    const lookupRes = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: paymentOrderLookupKey(providerOrderId),
        ConsistentRead: true
      })
    );
    if (!lookupRes.Item) return null;
    const orgId = String(lookupRes.Item.orgId ?? "");
    const paymentId = String(lookupRes.Item.paymentId ?? "");
    if (!orgId || !paymentId) return null;
    return this.getById(orgId, paymentId);
  }

  async listByDonor(
    donorId: string,
    filters?: { paymentStatus?: PaymentStatus }
  ): Promise<PaymentRecord[]> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: "GSI1",
        KeyConditionExpression:
          "GSI1PK = :pk AND begins_with(GSI1SK, :prefix)",
        ExpressionAttributeValues: {
          ":pk": `USER#${donorId}`,
          ":prefix": "PAYMENT#"
        },
        ScanIndexForward: false
      })
    );
    const keys = (res.Items ?? [])
      .map((i) => ({ PK: String(i.PK ?? ""), SK: String(i.SK ?? "") }))
      .filter((k) => k.PK && k.SK);
    const items = await batchGetAuthoritativeItems(
      this.docClient,
      this.tableName,
      keys
    );
    return items
      .map(mapPaymentItem)
      .filter((p) => p.donorId === donorId)
      .filter((p) =>
        filters?.paymentStatus ? p.paymentStatus === filters.paymentStatus : true
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async listByOrganisation(
    organisationId: string,
    filters?: { paymentStatus?: PaymentStatus }
  ): Promise<PaymentRecord[]> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
        ExpressionAttributeValues: {
          ":pk": `ORG#${organisationId}`,
          ":prefix": "PAYMENT#"
        },
        ConsistentRead: true
      })
    );
    return (res.Items ?? [])
      .map(mapPaymentItem)
      .filter((p) =>
        filters?.paymentStatus ? p.paymentStatus === filters.paymentStatus : true
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async createOrderAtomic(params: {
    payment: PaymentRecord;
    auditEvent: AuditEventRecord;
    idempotency: IdempotencyRecord;
  }): Promise<PaymentMutationResult> {
    const replay = await resolveIdempotentReplayHelper(
      this.idempotencyRepo,
      params.idempotency
    );
    if (replay) {
      return { payment: params.payment, ...replay };
    }

    const p = params.payment;
    const gsi1 = paymentGsi1Keys({
      donorId: p.donorId,
      createdAt: p.createdAt,
      paymentId: p.paymentId
    });
    const gsi2 = paymentGsi2Keys({
      orgId: p.organisationId,
      paymentStatus: p.paymentStatus,
      createdAt: p.createdAt,
      paymentId: p.paymentId
    });
    const nextIdemp: IdempotencyRecord = {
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
    };

    try {
      await this.docClient.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Put: {
                TableName: this.tableName,
                Item: {
                  ...paymentKey(p.organisationId, p.paymentId),
                  ...gsi1,
                  ...gsi2,
                  ...p
                },
                ConditionExpression: "attribute_not_exists(PK)"
              }
            },
            {
              Put: {
                TableName: this.tableName,
                Item: {
                  ...paymentOrderLookupKey(p.providerOrderId),
                  orgId: p.organisationId,
                  paymentId: p.paymentId,
                  createdAt: p.createdAt
                },
                ConditionExpression: "attribute_not_exists(PK)"
              }
            },
            buildAuditPutItem(this.tableName, params.auditEvent),
            buildIdempotencyPutItem(this.tableName, nextIdemp)
          ]
        })
      );
      return { payment: p };
    } catch (error) {
      if (isTransactionConflict(error)) {
        const concurrent = await resolveIdempotentReplayHelper(
          this.idempotencyRepo,
          params.idempotency
        );
        if (concurrent) return { payment: p, ...concurrent };
        throw new AppError(
          409,
          "CONFLICT",
          "Payment order collided with an existing record."
        );
      }
      throw error;
    }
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
    const replay = await resolveIdempotentReplayHelper(
      this.idempotencyRepo,
      params.idempotency
    );
    if (replay) {
      return { payment: {} as PaymentRecord, ...replay };
    }

    const current = await this.getById(params.organisationId, params.paymentId);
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
      return { payment: current };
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
    const gsi2 = paymentGsi2Keys({
      orgId: current.organisationId,
      paymentStatus: updated.paymentStatus,
      createdAt: current.createdAt,
      paymentId: current.paymentId
    });
    const nextIdemp: IdempotencyRecord = {
      ...params.idempotency,
      responseBody: { data: { payment: updated } }
    };

    try {
      await this.docClient.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: this.tableName,
                Key: paymentKey(current.organisationId, current.paymentId),
                UpdateExpression:
                  "SET providerPaymentId = :pid, signatureStatus = :sigStatus, paymentStatus = :payStatus, updatedAt = :nowIso, GSI2SK = :gsi2sk" +
                  (updated.verifiedAt ? ", verifiedAt = :verifiedAt" : "") +
                  (updated.failureReason !== undefined
                    ? ", failureReason = :reason"
                    : ""),
                ConditionExpression:
                  "attribute_exists(PK) AND paymentStatus <> :success AND paymentStatus <> :refunded",
                ExpressionAttributeValues: {
                  ":pid": params.providerPaymentId,
                  ":sigStatus": params.signatureStatus,
                  ":payStatus": params.paymentStatus,
                  ":nowIso": params.nowIso,
                  ":gsi2sk": gsi2.GSI2SK,
                  ":success": "SUCCESS",
                  ":refunded": "REFUNDED",
                  ...(updated.verifiedAt
                    ? { ":verifiedAt": updated.verifiedAt }
                    : {}),
                  ...(updated.failureReason !== undefined
                    ? { ":reason": updated.failureReason }
                    : {})
                }
              }
            },
            buildAuditPutItem(this.tableName, params.auditEvent),
            buildIdempotencyPutItem(this.tableName, nextIdemp)
          ]
        })
      );
      return { payment: updated };
    } catch (error) {
      if (isTransactionConflict(error)) {
        const latest = await this.getById(
          params.organisationId,
          params.paymentId
        );
        if (latest && latest.paymentStatus === "SUCCESS") {
          return { payment: latest };
        }
        throw new AppError(
          409,
          "CONFLICT",
          "Payment verification conflicted with a concurrent payment state update."
        );
      }
      throw error;
    }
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
    const existingDedup = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: paymentWebhookDedupKey(params.providerEventId),
        ConsistentRead: true
      })
    );
    if (existingDedup.Item) {
      return { deduplicated: true };
    }

    const current = await this.findByProviderOrderId(params.providerOrderId);
    if (!current) {
      return { deduplicated: false };
    }

    const advance = shouldAdvanceWebhookStatus(
      current.paymentStatus,
      params.targetStatus
    );
    const updated: PaymentRecord = advance
      ? {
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
        }
      : current;

    const transactItems: NonNullable<
      ConstructorParameters<typeof TransactWriteCommand>[0]["TransactItems"]
    > = [
      {
        Put: {
          TableName: this.tableName,
          Item: {
            ...paymentWebhookDedupKey(params.providerEventId),
            orgId: current.organisationId,
            paymentId: current.paymentId,
            processedAt: params.nowIso
          },
          ConditionExpression: "attribute_not_exists(PK)"
        }
      }
    ];

    if (advance) {
      const gsi2 = paymentGsi2Keys({
        orgId: current.organisationId,
        paymentStatus: updated.paymentStatus,
        createdAt: current.createdAt,
        paymentId: current.paymentId
      });
      transactItems.push({
        Update: {
          TableName: this.tableName,
          Key: paymentKey(current.organisationId, current.paymentId),
          UpdateExpression:
            "SET paymentStatus = :nextStatus, signatureStatus = :sigStatus, lastWebhookEventId = :evtId, updatedAt = :nowIso, GSI2SK = :gsi2sk" +
            (updated.providerPaymentId ? ", providerPaymentId = :pid" : "") +
            (updated.verifiedAt ? ", verifiedAt = :verifiedAt" : "") +
            (updated.failureReason !== undefined
              ? ", failureReason = :reason"
              : ""),
          ConditionExpression:
            "attribute_exists(PK) AND paymentStatus = :expectedStatus",
          ExpressionAttributeValues: {
            ":nextStatus": updated.paymentStatus,
            ":expectedStatus": current.paymentStatus,
            ":sigStatus": updated.signatureStatus,
            ":evtId": params.providerEventId,
            ":nowIso": params.nowIso,
            ":gsi2sk": gsi2.GSI2SK,
            ...(updated.providerPaymentId
              ? { ":pid": updated.providerPaymentId }
              : {}),
            ...(updated.verifiedAt ? { ":verifiedAt": updated.verifiedAt } : {}),
            ...(updated.failureReason !== undefined
              ? { ":reason": updated.failureReason }
              : {})
          }
        }
      });
      transactItems.push(
        buildAuditPutItem(this.tableName, params.auditEventBuilder(updated))
      );
    }

    try {
      await this.docClient.send(
        new TransactWriteCommand({
          TransactItems: transactItems
        })
      );
      return { deduplicated: false, payment: updated };
    } catch (error) {
      if (isTransactionConflict(error)) {
        const retryDedup = await this.docClient.send(
          new GetCommand({
            TableName: this.tableName,
            Key: paymentWebhookDedupKey(params.providerEventId),
            ConsistentRead: true
          })
        );
        if (retryDedup.Item) {
          return { deduplicated: true };
        }
        throw new AppError(
          409,
          "CONFLICT",
          "Webhook delivery conflicted with concurrent payment update."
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
  const shelterRequests = new DynamoShelterRequestRepository(
    docClient,
    params.tableName,
    idempotency
  );
  const pickupTasks = new DynamoPickupTaskRepository(
    docClient,
    params.tableName,
    inventory,
    idempotency
  );
  const deliveryVerifications = new DynamoDeliveryVerificationRepository(
    docClient,
    params.tableName,
    pickupTasks,
    shelterRequests,
    inventory,
    idempotency
  );
  const allocations = new DynamoAllocationRepository(
    docClient,
    params.tableName,
    shelterRequests,
    inventory,
    pickupTasks,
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
    shelterRequests,
    allocations,
    pickupTasks,
    deliveryVerifications,
    payments: new DynamoPaymentRepository(
      docClient,
      params.tableName,
      idempotency
    ),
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
    users: { getById: fail, upsertFromCognito: fail, updateProfile: fail },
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
      saveLocation: fail, candidates: fail, listPublicActive: fail
    },
    shelters: { saveLocation: fail, create: fail, getById: fail, listByOrganisation: fail },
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
    shelterRequests: {
      getById: fail,
      listByOrganisation: fail,
      createAtomic: fail,
      reviewAtomic: fail,
      cancelUnallocatedAtomic: fail
    },
    allocations: {
      getById: fail,
      listByOrganisation: fail,
      allocateAtomic: fail,
      cancelPreHandoverAtomic: fail
    },
    pickupTasks: {
      getById: fail,
      listByOrganisation: fail,
      claimAtomic: fail,
      releaseAtomic: fail,
      confirmHandoverAtomic: fail
    },
    deliveryVerifications: {
      getByTaskId: fail,
      requestOtpAtomic: fail,
      generateOtpAtomic: fail,
      verifyOtpAndDeliverAtomic: fail
    },
    payments: {
      getById: fail,
      findByProviderOrderId: fail,
      listByDonor: fail,
      listByOrganisation: fail,
      createOrderAtomic: fail,
      verifyCheckoutAtomic: fail,
      applyWebhookEventAtomic: fail
    },
    audits: { record: fail, listByOrgScope: fail },
    idempotency: { get: fail, put: fail }
  };
}
