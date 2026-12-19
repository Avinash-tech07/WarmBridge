import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import {
  AdminGetUserCommand,
  CognitoIdentityProviderClient
} from "@aws-sdk/client-cognito-identity-provider";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  QueryCommand,
  TransactWriteCommand
} from "@aws-sdk/lib-dynamodb";
import {
  membershipBaseKey,
  membershipGsi1Keys,
  membershipGsi2Keys,
  membershipLookupKey,
  PLATFORM_ORGANISATION_ID,
  PLATFORM_SCOPE_ID
} from "../lib/dynamodbKeys.js";

export interface BootstrapCognitoReader {
  getVerifiedUser(params: {
    userPoolId: string;
    usernameOrEmail: string;
  }): Promise<{
    sub: string;
    email: string;
    emailVerified: boolean;
    userStatus?: string;
  }>;
}

export interface BootstrapTableStore {
  hasActiveSuperAdmin(): Promise<boolean>;
  writeSuperAdminBootstrap(params: {
    userId: string;
    email: string;
    membershipId: string;
    eventId: string;
    actorNote: string;
    nowIso: string;
  }): Promise<void>;
}

export async function bootstrapSuperAdmin(params: {
  userPoolId: string;
  tableName: string;
  email: string;
  expectedSub?: string;
  actorNote?: string;
  nowIso?: string;
  cognitoReader: BootstrapCognitoReader;
  tableStore: BootstrapTableStore;
}): Promise<{ membershipId: string; userId: string; email: string }> {
  const userPoolId = params.userPoolId.trim();
  const tableName = params.tableName.trim();
  const normalizedEmail = params.email.trim().toLowerCase();

  if (!userPoolId || !tableName || !normalizedEmail) {
    throw new Error(
      "userPoolId, tableName, and email are required for SUPER_ADMIN bootstrap."
    );
  }

  const cognitoUser = await params.cognitoReader.getVerifiedUser({
    userPoolId,
    usernameOrEmail: normalizedEmail
  });

  if (!cognitoUser.emailVerified) {
    throw new Error(
      "Cognito user email is not verified. Register and verify via Cognito before bootstrapping."
    );
  }
  if (cognitoUser.email.toLowerCase() !== normalizedEmail) {
    throw new Error(
      "Verified Cognito email does not match the provided bootstrap email."
    );
  }
  if (params.expectedSub && cognitoUser.sub !== params.expectedSub.trim()) {
    throw new Error(
      "Provided Cognito sub does not match the verified Cognito user record."
    );
  }

  const alreadyBootstrapped = await params.tableStore.hasActiveSuperAdmin();
  if (alreadyBootstrapped) {
    throw new Error(
      "Duplicate SUPER_ADMIN bootstrap blocked: an active PLATFORM SUPER_ADMIN already exists."
    );
  }

  const membershipId = `mem_super_${randomUUID()}`;
  const eventId = `evt_super_${randomUUID()}`;
  const nowIso = params.nowIso ?? new Date().toISOString();
  const actorNote = params.actorNote?.trim() || "manual-cli-bootstrap";

  await params.tableStore.writeSuperAdminBootstrap({
    userId: cognitoUser.sub,
    email: cognitoUser.email.toLowerCase(),
    membershipId,
    eventId,
    actorNote,
    nowIso
  });

  return {
    membershipId,
    userId: cognitoUser.sub,
    email: cognitoUser.email.toLowerCase()
  };
}

function createAwsCognitoReader(region: string): BootstrapCognitoReader {
  const client = new CognitoIdentityProviderClient({ region });
  return {
    async getVerifiedUser({ userPoolId, usernameOrEmail }) {
      const res = await client.send(
        new AdminGetUserCommand({
          UserPoolId: userPoolId,
          Username: usernameOrEmail
        })
      );
      const attrs = new Map<string, string>();
      for (const a of res.UserAttributes ?? []) {
        if (a.Name && typeof a.Value === "string") {
          attrs.set(a.Name, a.Value);
        }
      }
      const sub = attrs.get("sub")?.trim() ?? "";
      const email = attrs.get("email")?.trim() ?? "";
      const emailVerified = attrs.get("email_verified") === "true";
      if (!sub || !email) {
        throw new Error("Cognito user missing required sub or email attribute.");
      }
      return {
        sub,
        email,
        emailVerified,
        userStatus: res.UserStatus
      };
    }
  };
}

function createAwsTableStore(
  region: string,
  tableName: string
): BootstrapTableStore {
  const docClient = DynamoDBDocumentClient.from(
    new DynamoDBClient({ region }),
    { marshallOptions: { removeUndefinedValues: true } }
  );

  return {
    async hasActiveSuperAdmin() {
      const res = await docClient.send(
        new QueryCommand({
          TableName: tableName,
          IndexName: "GSI2",
          KeyConditionExpression:
            "GSI2PK = :pk AND begins_with(GSI2SK, :prefix)",
          ExpressionAttributeValues: {
            ":pk": `SCOPE#${PLATFORM_ORGANISATION_ID}#${PLATFORM_SCOPE_ID}#MEMBER`,
            ":prefix": "ACTIVE#SUPER_ADMIN#"
          },
          Limit: 1
        })
      );
      return (res.Items?.length ?? 0) > 0;
    },

    async writeSuperAdminBootstrap(p) {
      const baseKey = membershipBaseKey(
        PLATFORM_ORGANISATION_ID,
        p.userId,
        "SUPER_ADMIN",
        PLATFORM_SCOPE_ID
      );
      const lookupKey = membershipLookupKey(
        PLATFORM_ORGANISATION_ID,
        p.membershipId
      );
      const gsi1 = membershipGsi1Keys({
        userId: p.userId,
        status: "ACTIVE",
        orgId: PLATFORM_ORGANISATION_ID,
        role: "SUPER_ADMIN",
        scopeId: PLATFORM_SCOPE_ID
      });
      const gsi2 = membershipGsi2Keys({
        orgId: PLATFORM_ORGANISATION_ID,
        scopeId: PLATFORM_SCOPE_ID,
        status: "ACTIVE",
        role: "SUPER_ADMIN",
        userId: p.userId
      });

      await docClient.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Put: {
                TableName: tableName,
                Item: {
                  ...baseKey,
                  ...gsi1,
                  ...gsi2,
                  membershipId: p.membershipId,
                  organisationId: PLATFORM_ORGANISATION_ID,
                  userId: p.userId,
                  role: "SUPER_ADMIN",
                  scopeType: "PLATFORM",
                  scopeId: PLATFORM_SCOPE_ID,
                  status: "ACTIVE",
                  approvedBy: p.actorNote,
                  createdAt: p.nowIso,
                  updatedAt: p.nowIso
                },
                ConditionExpression: "attribute_not_exists(PK)"
              }
            },
            {
              Put: {
                TableName: tableName,
                Item: {
                  ...lookupKey,
                  userId: p.userId,
                  role: "SUPER_ADMIN",
                  scopeId: PLATFORM_SCOPE_ID,
                  createdAt: p.nowIso
                },
                ConditionExpression: "attribute_not_exists(PK)"
              }
            },
            {
              Put: {
                TableName: tableName,
                Item: {
                  PK: `ORG#${PLATFORM_ORGANISATION_ID}`,
                  SK: `AUDIT#${p.nowIso}#${p.eventId}`,
                  eventId: p.eventId,
                  orgScope: PLATFORM_ORGANISATION_ID,
                  actorId: p.userId,
                  action: "SUPER_ADMIN_BOOTSTRAPPED",
                  entityType: "MEMBERSHIP",
                  entityId: p.membershipId,
                  metadata: {
                    role: "SUPER_ADMIN",
                    scopeType: "PLATFORM",
                    actorNote: p.actorNote
                  },
                  requestId: p.eventId,
                  createdAt: p.nowIso
                },
                ConditionExpression: "attribute_not_exists(PK)"
              }
            }
          ]
        })
      );
    }
  };
}

function parseCliFlag(argv: string[], flag: string): string | undefined {
  const idx = argv.indexOf(flag);
  if (idx === -1 || idx + 1 >= argv.length) return undefined;
  return argv[idx + 1]?.trim();
}

async function runCli(): Promise<void> {
  const argv = process.argv.slice(2);
  const region =
    parseCliFlag(argv, "--region") ??
    process.env.AWS_REGION?.trim() ??
    "ap-south-1";
  const userPoolId =
    parseCliFlag(argv, "--user-pool-id") ??
    process.env.COGNITO_USER_POOL_ID?.trim() ??
    "";
  const tableName =
    parseCliFlag(argv, "--table-name") ??
    process.env.DYNAMODB_TABLE_NAME?.trim() ??
    "";
  const email = parseCliFlag(argv, "--email") ?? "";
  const expectedSub = parseCliFlag(argv, "--sub");
  const actorNote = parseCliFlag(argv, "--actor-note");

  if (!userPoolId || !tableName || !email) {
    throw new Error(
      "Usage: npx tsx src/scripts/bootstrapSuperAdmin.ts --user-pool-id <POOL_ID> --table-name <TABLE> --email <VERIFIED_EMAIL> [--sub <SUB>] [--region ap-south-1]"
    );
  }

  const result = await bootstrapSuperAdmin({
    userPoolId,
    tableName,
    email,
    expectedSub,
    actorNote,
    cognitoReader: createAwsCognitoReader(region),
    tableStore: createAwsTableStore(region, tableName)
  });

  console.info(
    JSON.stringify({
      status: "ok",
      action: "SUPER_ADMIN_BOOTSTRAPPED",
      membershipId: result.membershipId,
      userId: result.userId
    })
  );
}

const isEntrypoint =
  typeof process.argv[1] === "string" &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntrypoint) {
  runCli().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : "Bootstrap failed.");
    process.exit(1);
  });
}
