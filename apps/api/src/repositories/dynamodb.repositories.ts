import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  BatchGetCommand,
  DynamoDBDocumentClient,
  GetCommand,
  QueryCommand,
  UpdateCommand
} from "@aws-sdk/lib-dynamodb";
import type {
  MembershipRecord,
  MembershipScopeType,
  MembershipStatus,
  OrganisationRecord,
  OrganisationStatus,
  Role,
  UserProfile
} from "../domain/types.js";
import {
  membershipBaseKey,
  organisationMetaKey,
  userProfileKey
} from "../lib/dynamodbKeys.js";
import { AppError } from "../middleware/errorHandler.js";
import type {
  ApiRepositories,
  MembershipRepository,
  OrganisationRepository,
  UpsertUserProfileInput,
  UserRepository
} from "./contracts.js";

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

  return {
    organisationId,
    name: String(item.name),
    status: String(item.status) as OrganisationStatus,
    createdBy: String(item.createdBy),
    ...(typeof item.approvedBy === "string"
      ? { approvedBy: item.approvedBy }
      : {}),
    createdAt: String(item.createdAt),
    updatedAt: String(item.updatedAt)
  };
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

    if (gsiKeys.length === 0) {
      return [];
    }

    // Fetch authoritative base items instead of authorizing solely from GSI projections.
    const authoritative: MembershipRecord[] = [];
    for (let i = 0; i < gsiKeys.length; i += 100) {
      let keysToFetch = gsiKeys.slice(i, i + 100);
      while (keysToFetch.length > 0) {
        const batchRes = await this.docClient.send(
          new BatchGetCommand({
            RequestItems: {
              [this.tableName]: {
                Keys: keysToFetch,
                ConsistentRead: true
              }
            }
          })
        );
        const rows = batchRes.Responses?.[this.tableName] ?? [];
        for (const row of rows) {
          const mapped = mapMembershipItem(row);
          if (mapped.userId === userId) {
            authoritative.push(mapped);
          }
        }
        const unprocessed =
          batchRes.UnprocessedKeys?.[this.tableName]?.Keys ?? [];
        keysToFetch = unprocessed.map((k) => ({
          PK: String(k.PK),
          SK: String(k.SK)
        }));
      }
    }

    return authoritative;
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

  return {
    users: new DynamoUserRepository(docClient, params.tableName),
    memberships: new DynamoMembershipRepository(docClient, params.tableName),
    organisations: new DynamoOrganisationRepository(docClient, params.tableName)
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
  return {
    users: {
      async getById() {
        return unconfiguredPersistenceError();
      },
      async upsertFromCognito() {
        return unconfiguredPersistenceError();
      }
    },
    memberships: {
      async listByUserId() {
        return unconfiguredPersistenceError();
      },
      async getAuthoritativeMembership() {
        return unconfiguredPersistenceError();
      }
    },
    organisations: {
      async getById() {
        return unconfiguredPersistenceError();
      }
    }
  };
}
