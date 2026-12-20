import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadEnv, type ApiEnv } from "../src/config/env.js";
import { resolveRuntimeSecretsFromSsm } from "../src/config/ssmSecrets.js";
import { createColdStartLambdaHandler } from "../src/lambda.js";
import { bootstrapSuperAdmin } from "../src/scripts/bootstrapSuperAdmin.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");
const TEMPLATE_PATH = path.join(REPO_ROOT, "infra/template.yaml");

describe("WarmBridge AWS SAM infrastructure & secrets readiness (WB-CLOUD-P2)", () => {
  const template = fs.readFileSync(TEMPLATE_PATH, "utf8");

  it("defines HTTP API health + catch-all routes (v2.0) and Node.js 22 Lambda without conflicting paid services", () => {
    expect(template).toContain("Type: AWS::Serverless::HttpApi");
    expect(template).toContain("Path: /health");
    expect(template).toContain("ApiCatchAll:");
    expect(template).toContain('PayloadFormatVersion: "2.0"');
    expect(template).toContain("Runtime: nodejs22.x");
    expect(template).toContain("Handler: lambda.handler");
    expect(template).toContain("RetentionInDays: 7");

    expect(template).not.toContain("AWS::Location::APIKey");
    expect(template).not.toContain("BrowserMapKeyName:");
    expect(template).toContain("WebSocketUrl:");

    // Required backend env vars
    for (const key of [
      "NODE_ENV",
      "APP_ORIGIN",
      "COGNITO_USER_POOL_ID",
      "COGNITO_CLIENT_ID",
      "DYNAMODB_TABLE_NAME",
      "UPLOAD_BUCKET_NAME",
      "SSM_PARAM_PREFIX",
      "LOCATION_PLACES_ENABLED"
    ]) {
      expect(template).toContain(`${key}:`);
    }

    // Forbidden paid / unnecessary services and plaintext secrets
    for (const forbidden of [
      "AWS::EC2::",
      "AWS::RDS::",
      "AWS::ElasticLoadBalancing",
      "AWS::CloudFront::",
      "AWS::SecretsManager::",
      "PROVISIONED",
      "AKIA",
      "rzp_live_",
      "MfaConfiguration: ON",
      "AdvancedSecurityMode: ENFORCED"
    ]) {
      expect(template).not.toContain(forbidden);
    }
  });

  it("defines Cognito public SPA client (SRP, no secret), DynamoDB single-table GSIs/TTL/retention, and private S3 bucket", () => {
    // Cognito public SPA client compatibility with amazon-cognito-identity-js
    expect(template).toContain("Type: AWS::Cognito::UserPool");
    expect(template).toContain("Type: AWS::Cognito::UserPoolClient");
    expect(template).toContain("GenerateSecret: false");
    expect(template).toContain("ALLOW_USER_SRP_AUTH");
    expect(template).toContain("ALLOW_REFRESH_TOKEN_AUTH");
    expect(template).toContain("PreventUserExistenceErrors: ENABLED");

    // DynamoDB WarmBridgeTable schema + GSIs + TTL + retention
    expect(template).toContain("Type: AWS::DynamoDB::Table");
    expect(template).toContain("BillingMode: PAY_PER_REQUEST");
    expect(template).toContain("DeletionProtectionEnabled: true");
    expect(template).toContain("DeletionPolicy: Retain");
    for (const attr of [
      "PK",
      "SK",
      "GSI1PK",
      "GSI1SK",
      "GSI2PK",
      "GSI2SK",
      "GSI3PK",
      "GSI3SK"
    ]) {
      expect(template).toContain(`AttributeName: ${attr}`);
    }
    expect(template).toContain("AttributeName: expiresAtEpochSec");

    // Private S3 evidence bucket + block public access + TLS enforcement + scoped PUT CORS
    expect(template).toContain("Type: AWS::S3::Bucket");
    expect(template).toContain("BlockPublicAcls: true");
    expect(template).toContain("IgnorePublicAcls: true");
    expect(template).toContain("BlockPublicPolicy: true");
    expect(template).toContain("RestrictPublicBuckets: true");
    expect(template).toContain("SSEAlgorithm: AES256");
    expect(template).toContain('"aws:SecureTransport": false');
    expect(template).toContain("https://warmbridge-weld.vercel.app");
  });

  it("scopes Lambda IAM narrowly without DynamoDB Scan, S3 wildcards, or admin policies", () => {
    expect(template).not.toContain('Action: "*"');
    expect(template).not.toContain("ssm:*");
    expect(template).not.toContain('Resource: "*"');
    expect(template).not.toContain("dynamodb:Scan");
    expect(template).not.toContain("AdministratorAccess");
    expect(template).toContain("Resource: !GetAtt WarmBridgeApiLogGroup.Arn");
    expect(template).toContain("!Sub \"${WarmBridgeEvidenceBucket.Arn}/evidence/*\"");
    expect(template).toContain("Sid: ProfileAvatarBucketPrefixAccess");
    expect(template).toContain("!Sub \"${WarmBridgeEvidenceBucket.Arn}/profile-avatars/*\"");
    expect(template).toContain("Sid: GeoPlacesAddressAccess");
    expect(template).toContain("geo-places:Autocomplete");
    expect(template).toContain("geo-places:GetPlace");
    expect(template).toContain(
      'Resource: !Sub "arn:${AWS::Partition}:geo-places:${AWS::Region}::provider/default"'
    );

    // Verify parent SSM path is explicitly authorized in its own narrow statement
    expect(template).toContain("Sid: StandardSsmParentPathRead");
    expect(template).toContain(
      'Resource: !Sub "arn:${AWS::Partition}:ssm:${AWS::Region}:${AWS::AccountId}:parameter/${AppPrefix}/${EnvironmentName}"'
    );
    // Verify child parameter path remains separately scoped without unrelated SSM paths
    expect(template).toContain("Sid: StandardSsmChildParametersRead");
    expect(template).toContain(
      'Resource: !Sub "arn:${AWS::Partition}:ssm:${AWS::Region}:${AWS::AccountId}:parameter/${AppPrefix}/${EnvironmentName}/*"'
    );
    expect(template).not.toContain("Sid: StandardSsmSecretRead");
    expect(template).not.toMatch(/parameter\/\*\s*$/m);
  });

  it("loads Standard SSM SecureString secrets cleanly, preserves explicit overrides, and rejects rzp_live keys", async () => {
    const baseEnv: ApiEnv = {
      nodeEnv: "production",
      port: 4000,
      allowedOrigins: ["https://warmbridge-weld.vercel.app"],
      awsRegion: "ap-south-1",
      ssmParamPrefix: "/warmbridge/production",
      otpHmacSecret: "explicit-env-otp-secret-at-least-32-chars"
    };

    const resolved = await resolveRuntimeSecretsFromSsm({
      env: baseEnv,
      reader: {
        async getParametersByPath(prefix) {
          expect(prefix).toBe("/warmbridge/production");
          return [
            {
              Name: "/warmbridge/production/invite-hmac-secret",
              Value: "ssm-invite-hmac-secret-at-least-32-chars"
            },
            {
              Name: "/warmbridge/production/otp-hmac-secret",
              Value: "should-not-override-explicit-env"
            },
            {
              Name: "/warmbridge/production/razorpay-key-id",
              Value: "rzp_test_ssm_12345"
            },
            {
              Name: "/warmbridge/production/razorpay-key-secret",
              Value: "replace-with-razorpay-test-secret"
            },
            {
              Name: "/warmbridge/production/razorpay-webhook-secret",
              Value: "ssm-webhook-secret-at-least-32-chars"
            }
          ];
        }
      }
    });

    expect(resolved.inviteHmacSecret).toBe(
      "ssm-invite-hmac-secret-at-least-32-chars"
    );
    expect(resolved.otpHmacSecret).toBe(
      "explicit-env-otp-secret-at-least-32-chars"
    );
    expect(resolved.razorpayKeyId).toBe("rzp_test_ssm_12345");
    expect(resolved.razorpayKeySecret).toBeUndefined();
    expect(resolved.razorpayWebhookSecret).toBe(
      "ssm-webhook-secret-at-least-32-chars"
    );

    await expect(
      resolveRuntimeSecretsFromSsm({
        env: { ...baseEnv, razorpayKeyId: undefined },
        reader: {
          async getParametersByPath() {
            return [
              {
                Name: "/warmbridge/production/razorpay-key-id",
                Value: "rzp_live_forbidden_key"
              }
            ];
          }
        }
      })
    ).rejects.toThrow(/Live-mode Razorpay keys are strictly forbidden/);

    // loadEnv ignores unset/placeholder SSM_PARAM_PREFIX safely
    const prev = process.env.SSM_PARAM_PREFIX;
    process.env.SSM_PARAM_PREFIX = "replace-with-ssm-prefix";
    try {
      expect(loadEnv().ssmParamPrefix).toBeUndefined();
    } finally {
      if (prev === undefined) delete process.env.SSM_PARAM_PREFIX;
      else process.env.SSM_PARAM_PREFIX = prev;
    }
  });

  it("enforces fail-closed auth and raw webhook routing in cold-start Lambda handler with SSM secrets", async () => {
    const lambdaFn = await createColdStartLambdaHandler({
      env: {
        nodeEnv: "production",
        port: 4000,
        allowedOrigins: ["https://warmbridge-weld.vercel.app"],
        awsRegion: "ap-south-1",
        ssmParamPrefix: "/warmbridge/production"
      },
      ssmReader: {
        async getParametersByPath() {
          return [];
        }
      }
    });

    const invoke = (method: string, rawPath: string, body?: string) =>
      lambdaFn(
        {
          version: "2.0",
          routeKey: "$default",
          rawPath,
          rawQueryString: "",
          headers: { origin: "https://warmbridge-weld.vercel.app" },
          body,
          isBase64Encoded: false,
          requestContext: {
            accountId: "000000000000",
            apiId: "api-id",
            domainName: "api.example.com",
            domainPrefix: "api",
            http: {
              method,
              path: rawPath,
              protocol: "HTTP/1.1",
              sourceIp: "203.0.113.10",
              userAgent: "vitest"
            },
            requestId: "req-1",
            routeKey: "$default",
            stage: "$default",
            time: "19/Dec/2026:08:00:00 +0000",
            timeEpoch: 1797667200000
          }
        },
        {
          callbackWaitsForEmptyEventLoop: false,
          functionName: "WarmBridgeApiFunction",
          functionVersion: "$LATEST",
          invokedFunctionArn: "arn:aws:lambda:ap-south-1:000000000000:function:wb",
          memoryLimitInMB: "256",
          awsRequestId: "aws-1",
          logGroupName: "/aws/lambda/wb",
          logStreamName: "stream",
          getRemainingTimeInMillis: () => 14000,
          done: () => {},
          fail: () => {},
          succeed: () => {}
        },
        () => {}
      );

    const healthRes = (await invoke("GET", "/health")) as {
      statusCode: number;
      headers?: Record<string, string>;
    };
    expect(healthRes.statusCode).toBe(200);
    expect(healthRes.headers?.["access-control-allow-origin"]).toBe(
      "https://warmbridge-weld.vercel.app"
    );

    const unauthMemberships = (await invoke("GET", "/me/memberships")) as {
      statusCode: number;
    };
    expect(unauthMemberships.statusCode).toBe(401);

    const unauthAdmin = (await invoke("GET", "/admin/organisations")) as {
      statusCode: number;
    };
    expect(unauthAdmin.statusCode).toBe(401);

    const webhookUnconf = (await invoke(
      "POST",
      "/payments/webhook",
      '{"event":"payment.captured"}'
    )) as { statusCode: number };
    expect(webhookUnconf.statusCode).toBe(500);
  });

  it("enforces verified Cognito email and non-duplication in SUPER_ADMIN bootstrap script", async () => {
    await expect(
      bootstrapSuperAdmin({
        userPoolId: "ap-south-1_Pool123",
        tableName: "warmbridge-production-table",
        email: "unverified@warmbridge.example",
        cognitoReader: {
          async getVerifiedUser() {
            return {
              sub: "sub-unverified",
              email: "unverified@warmbridge.example",
              emailVerified: false
            };
          }
        },
        tableStore: {
          async hasActiveSuperAdmin() {
            return false;
          },
          async writeSuperAdminBootstrap() {
            throw new Error("Should not write");
          }
        }
      })
    ).rejects.toThrow(/not verified/);

    await expect(
      bootstrapSuperAdmin({
        userPoolId: "ap-south-1_Pool123",
        tableName: "warmbridge-production-table",
        email: "admin@warmbridge.example",
        cognitoReader: {
          async getVerifiedUser() {
            return {
              sub: "sub-2",
              email: "admin@warmbridge.example",
              emailVerified: true
            };
          }
        },
        tableStore: {
          async hasActiveSuperAdmin() {
            return true;
          },
          async writeSuperAdminBootstrap() {
            throw new Error("Should not duplicate SUPER_ADMIN");
          }
        }
      })
    ).rejects.toThrow(/Duplicate SUPER_ADMIN/);

    let written: { userId: string; email: string } | null = null;
    const ok = await bootstrapSuperAdmin({
      userPoolId: "ap-south-1_Pool123",
      tableName: "warmbridge-production-table",
      email: "Admin@WarmBridge.example",
      cognitoReader: {
        async getVerifiedUser() {
          return {
            sub: "sub-super-1",
            email: "admin@warmbridge.example",
            emailVerified: true,
            userStatus: "CONFIRMED"
          };
        }
      },
      tableStore: {
        async hasActiveSuperAdmin() {
          return false;
        },
        async writeSuperAdminBootstrap(p) {
          written = { userId: p.userId, email: p.email };
        }
      }
    });

    expect(ok.userId).toBe("sub-super-1");
    expect(ok.email).toBe("admin@warmbridge.example");
    expect(written).toEqual({
      userId: "sub-super-1",
      email: "admin@warmbridge.example"
    });
  });
});
