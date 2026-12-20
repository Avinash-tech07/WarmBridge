import {
  createHmac,
  createSign,
  generateKeyPairSync,
  timingSafeEqual,
  type KeyObject
} from "node:crypto";
import { CognitoJwtVerifier } from "aws-jwt-verify";
import { SimpleJwksCache } from "aws-jwt-verify/jwk";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import type { ApiEnv } from "../src/config/env.js";
import type { AllowedUploadContentType, Role } from "../src/domain/types.js";
import {
  BatchGetCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  type DynamoDBDocumentClient
} from "@aws-sdk/lib-dynamodb";
import {
  organisationGsi1Keys,
  organisationGsi3Keys,
  organisationMetaKey,
  orgCreatorOwnershipKey
} from "../src/lib/dynamodbKeys.js";
import { DynamoOrganisationRepository } from "../src/repositories/dynamodb.repositories.js";
import { resolveEffectiveAccountCapabilities } from "../src/middleware/effectiveRole.js";
import {
  AwsCognitoAccessTokenVerifier,
  type CognitoUserAttributes
} from "../src/modules/auth/cognito.js";
import type {
  RazorpayClient,
  RazorpayProviderPayment
} from "../src/modules/payments/razorpayClient.js";
import type {
  ObjectStorageAdapter,
  VerifiedS3Object
} from "../src/modules/uploads/s3Storage.js";
import { createInMemoryTestRepositories } from "../src/repositories/inMemory.repositories.js";

const TEST_POOL_ID = "ap-south-1_WarmBridge";
const TEST_CLIENT_ID = "warmbridge-web-client";
const TEST_ISSUER = `https://cognito-idp.ap-south-1.amazonaws.com/${TEST_POOL_ID}`;
const TEST_INVITE_SECRET = "test-invite-hmac-secret-at-least-32-chars!!";
const TEST_RZP_KEY_ID = "rzp_test_wb_role_1";
const TEST_RZP_KEY_SECRET = "rzp_test_secret_wb_role_123456";
const TEST_RZP_WEBHOOK_SECRET = "rzp_wh_secret_wb_role_123456";

const VALID_PDF_BYTES = Uint8Array.from([
  0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37
]);

function signJwt(params: {
  privateKey: KeyObject;
  kid: string;
  sub: string;
}): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = Buffer.from(
    JSON.stringify({ alg: "RS256", typ: "JWT", kid: params.kid })
  ).toString("base64url");
  const body = Buffer.from(
    JSON.stringify({
      sub: params.sub,
      iss: TEST_ISSUER,
      client_id: TEST_CLIENT_ID,
      token_use: "access",
      scope: "aws.cognito.signin.user.admin openid email",
      auth_time: nowSec,
      iat: nowSec,
      exp: nowSec + 3600,
      username: params.sub
    })
  ).toString("base64url");
  const signingInput = `${header}.${body}`;
  const signer = createSign("RSA-SHA256");
  signer.update(signingInput);
  return `${signingInput}.${signer.sign(params.privateKey, "base64url")}`;
}

class InMemoryS3StorageDouble implements ObjectStorageAdapter {
  private readonly objects = new Map<
    string,
    { contentLength: number; contentType: string; bytes: Uint8Array }
  >();

  isConfigured(): boolean {
    return true;
  }

  putTestObject(
    s3Key: string,
    contentType: string,
    bytes: Uint8Array
  ): void {
    this.objects.set(s3Key, {
      contentLength: bytes.length,
      contentType,
      bytes
    });
  }

  async createPresignedUploadUrl(params: {
    s3Key: string;
    contentType: AllowedUploadContentType;
    sizeBytes: number;
  }): Promise<{ uploadUrl: string; expiresAt: string }> {
    return {
      uploadUrl: `https://s3-presigned.example.test/${params.s3Key}`,
      expiresAt: "2026-12-20T12:00:00.000Z"
    };
  }

  async inspectUploadedObject(s3Key: string): Promise<VerifiedS3Object> {
    const obj = this.objects.get(s3Key);
    if (!obj) {
      throw new Error("Missing object");
    }
    return {
      contentLength: obj.contentLength,
      contentType: obj.contentType,
      magicBytes: obj.bytes.slice(0, 16)
    };
  }

  async createPresignedDownloadUrl(params: {
    s3Key: string;
  }): Promise<{ downloadUrl: string; expiresAt: string }> {
    return {
      downloadUrl: `https://s3-download.example.test/${params.s3Key}`,
      expiresAt: "2026-12-20T12:00:00.000Z"
    };
  }
}

function createFakeRazorpayDouble(): RazorpayClient {
  let orderSeq = 0;
  return {
    isCheckoutConfigured: () => true,
    isWebhookConfigured: () => true,
    getPublicKeyId: () => TEST_RZP_KEY_ID,
    async createOrder(input) {
      orderSeq += 1;
      return {
        id: `order_role_${orderSeq}`,
        amount: input.amountPaise,
        currency: "INR",
        receipt: input.receipt,
        status: "created"
      };
    },
    async fetchPayment(providerPaymentId): Promise<RazorpayProviderPayment> {
      return {
        id: providerPaymentId,
        order_id: "order_role_1",
        amount: 50_000,
        currency: "INR",
        status: "captured",
        captured: true
      };
    },
    verifyCheckoutSignature(input) {
      const expected = createHmac("sha256", TEST_RZP_KEY_SECRET)
        .update(`${input.orderId}|${input.paymentId}`)
        .digest("hex");
      const a = Buffer.from(expected, "utf8");
      const b = Buffer.from(input.signature, "utf8");
      return a.length === b.length && timingSafeEqual(a, b);
    },
    verifyWebhookSignature(rawBody, signatureHeader) {
      const expected = createHmac("sha256", TEST_RZP_WEBHOOK_SECRET)
        .update(rawBody)
        .digest("hex");
      const a = Buffer.from(expected, "utf8");
      const b = Buffer.from(signatureHeader, "utf8");
      return a.length === b.length && timingSafeEqual(a, b);
    }
  };
}

async function createRoleMatrixHarness() {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048
  });
  const kid = "wb-role-key-1";
  const jwk = publicKey.export({ format: "jwk" }) as {
    kty: string;
    n: string;
    e: string;
  };
  const { jwksUri } = CognitoJwtVerifier.parseUserPoolId(TEST_POOL_ID);
  const jwksCache = new SimpleJwksCache();
  jwksCache.addJwks(jwksUri, {
    keys: [{ kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", use: "sig", kid }]
  });

  const verifier = new AwsCognitoAccessTokenVerifier({
    userPoolId: TEST_POOL_ID,
    clientId: TEST_CLIENT_ID,
    jwksCache
  });

  const profilesByToken = new Map<string, CognitoUserAttributes>();
  const tokenFor = (sub: string, email: string): string => {
    const token = signJwt({ privateKey, kid, sub });
    profilesByToken.set(token, { sub, email, emailVerified: true, name: sub });
    return token;
  };

  const env: ApiEnv = {
    nodeEnv: "test",
    port: 4000,
    allowedOrigins: ["http://localhost:3000"],
    awsRegion: "ap-south-1",
    cognitoUserPoolId: TEST_POOL_ID,
    cognitoClientId: TEST_CLIENT_ID,
    inviteHmacSecret: TEST_INVITE_SECRET,
    razorpayKeyId: TEST_RZP_KEY_ID,
    razorpayKeySecret: TEST_RZP_KEY_SECRET,
    razorpayWebhookSecret: TEST_RZP_WEBHOOK_SECRET
  };

  const repositories = createInMemoryTestRepositories();
  const storage = new InMemoryS3StorageDouble();
  const razorpay = createFakeRazorpayDouble();

  repositories.memberships.seed({
    membershipId: "mem-super-admin",
    organisationId: "PLATFORM",
    userId: "super-admin",
    role: "SUPER_ADMIN",
    scopeType: "PLATFORM",
    scopeId: "PLATFORM",
    status: "ACTIVE",
    createdAt: "2026-12-20T00:00:00.000Z",
    updatedAt: "2026-12-20T00:00:00.000Z"
  });

  // Seed one approved NGO with one active collection centre so donors/NGOs have targets
  repositories.organisations.seed({
    organisationId: "org-seed-1",
    name: "Seed Relief NGO",
    representative: "Seed Rep",
    contact: { email: "seed@ngo.org", phone: "+91 9811111111" },
    address: "1 Relief Road",
    evidenceKeys: ["evidence/seed/doc.pdf"],
    status: "APPROVED",
    createdBy: "seed-ngo-admin",
    createdAt: "2026-12-20T00:00:00.000Z",
    updatedAt: "2026-12-20T00:00:00.000Z"
  });
  repositories.memberships.seed({
    membershipId: "mem-seed-ngo-admin",
    organisationId: "org-seed-1",
    userId: "seed-ngo-admin",
    role: "NGO_ADMIN",
    scopeType: "ORGANISATION",
    scopeId: "ORGANISATION",
    status: "ACTIVE",
    createdAt: "2026-12-20T00:00:00.000Z",
    updatedAt: "2026-12-20T00:00:00.000Z"
  });
  await repositories.centres.create(
    {
        location:{latitude:28.6,longitude:77.2,validationStatus:"PROVIDER_MATCHED" as const,formattedAddress:"Test hub",countryCode:"IN",updatedAt:new Date().toISOString()},
      centreId: "centre-seed-1",
      organisationId: "org-seed-1",
      name: "Seed Hub",
      address: "10 Hub Street",
      city: "Mumbai",
      status: "ACTIVE",
      createdAt: "2026-12-20T00:00:00.000Z",
      updatedAt: "2026-12-20T00:00:00.000Z"
    },
    {
      eventId: "audit-seed-centre-1",
      orgScope: "org-seed-1",
      actorId: "seed-ngo-admin",
      action: "CENTRE_CREATED",
      entityType: "Centre",
      entityId: "centre-seed-1",
      metadata: {},
      requestId: "seed-req-1",
      createdAt: "2026-12-20T00:00:00.000Z"
    }
  );
  await repositories.shelters.create(
    {
      shelterId: "shelter-seed-1",
      organisationId: "org-seed-1",
      name: "Seed Shelter",
      address: "Private Ward 2",
      city: "Mumbai",
      status: "ACTIVE",
      createdAt: "2026-12-20T00:00:00.000Z",
      updatedAt: "2026-12-20T00:00:00.000Z"
    },
    {
      eventId: "audit-seed-shelter-1",
      orgScope: "org-seed-1",
      actorId: "seed-ngo-admin",
      action: "SHELTER_CREATED",
      entityType: "Shelter",
      entityId: "shelter-seed-1",
      metadata: {},
      requestId: "seed-req-2",
      createdAt: "2026-12-20T00:00:00.000Z"
    }
  );

  const app = createApp({
    env,
    repositories,
    storage,
    razorpay,
    inviteHmacSecret: TEST_INVITE_SECRET,
    auth: {
      verifier,
      profileFetcher: {
        async getUserByAccessToken(token) {
          const profile = profilesByToken.get(token);
          if (!profile) throw new Error("Unknown token");
          return profile;
        }
      }
    }
  });

  return { app, repositories, storage, tokenFor };
}

describe("Effective Role Capabilities & One-NGO-Per-Account Enforcement", () => {
  it("resolves effectiveAccountRole precedence correctly and treats inactive/revoked memberships as DONOR", () => {
    const now = "2026-12-20T00:00:00.000Z";
    const donorFallback = resolveEffectiveAccountCapabilities([
      {
        membershipId: "m1",
        organisationId: "org-1",
        userId: "u1",
        role: "DONOR",
        scopeType: "ORGANISATION",
        scopeId: "ORGANISATION",
        status: "ACTIVE",
        createdAt: now,
        updatedAt: now
      },
      {
        membershipId: "m2",
        organisationId: "org-1",
        userId: "u1",
        role: "NGO_ADMIN",
        scopeType: "ORGANISATION",
        scopeId: "ORGANISATION",
        status: "REVOKED",
        createdAt: now,
        updatedAt: now
      },
      {
        membershipId: "m3",
        organisationId: "org-1",
        userId: "u1",
        role: "VOLUNTEER",
        scopeType: "ORGANISATION",
        scopeId: "ORGANISATION",
        status: "PENDING",
        createdAt: now,
        updatedAt: now
      }
    ]);
    expect(donorFallback.effectiveAccountRole).toBe("DONOR");
    expect(donorFallback.hasSpecializedRole).toBe(false);
    expect(donorFallback.canDonateMoney).toBe(true);
    expect(donorFallback.canRegisterNgo).toBe(true);

    const legacyDual = resolveEffectiveAccountCapabilities([
      {
        membershipId: "m1",
        organisationId: "org-1",
        userId: "u2",
        role: "DONOR",
        scopeType: "ORGANISATION",
        scopeId: "ORGANISATION",
        status: "ACTIVE",
        createdAt: now,
        updatedAt: now
      },
      {
        membershipId: "m4",
        organisationId: "org-1",
        userId: "u2",
        role: "NGO_ADMIN",
        scopeType: "ORGANISATION",
        scopeId: "ORGANISATION",
        status: "ACTIVE",
        createdAt: now,
        updatedAt: now
      }
    ]);
    expect(legacyDual.effectiveAccountRole).toBe("NGO_ADMIN");
    expect(legacyDual.hasSpecializedRole).toBe(true);
    expect(legacyDual.canDonateMoney).toBe(false);
    expect(legacyDual.canDonateBlankets).toBe(false);
    expect(legacyDual.canApplyAsVolunteer).toBe(false);
    expect(legacyDual.canRegisterNgo).toBe(false);
    expect(legacyDual.canAcceptRoleInvitation).toBe(false);
  });

  it("allows normal DONOR accounts (including users with REVOKED/INACTIVE memberships) to donate, pledge, apply, and register", async () => {
    const { app, repositories, storage, tokenFor } = await createRoleMatrixHarness();
    const donorToken = tokenFor("donor-user", "donor@warmbridge.test");

    // Seed an inactive specialized membership — must NOT restrict DONOR role
    repositories.memberships.seed({
      membershipId: "mem-revoked-vol",
      organisationId: "org-seed-1",
      userId: "donor-user",
      role: "VOLUNTEER",
      scopeType: "ORGANISATION",
      scopeId: "ORGANISATION",
      status: "REVOKED",
      createdAt: "2026-12-20T00:00:00.000Z",
      updatedAt: "2026-12-20T00:00:00.000Z"
    });

    const pledgeRes = await request(app)
      .post("/donations/pledges")
      .set("Authorization", `Bearer ${donorToken}`)
      .set("Idempotency-Key", "donor-pledge-1")
      .send({
        organisationId: "org-seed-1",
        centreId: "centre-seed-1",
        category: "blankets",
        origin:{latitude:28.6,longitude:77.2}, pledgedQty: 5
      });
    expect(pledgeRes.status).toBe(201);

    const payOrderRes = await request(app)
      .post("/payments/orders")
      .set("Authorization", `Bearer ${donorToken}`)
      .set("Idempotency-Key", "donor-order-1")
      .send({
        organisationId: "org-seed-1",
        amount: 50_000,
        currency: "INR"
      });
    expect(payOrderRes.status).toBe(201);

    const volRes = await request(app)
      .post("/volunteer-applications")
      .set("Authorization", `Bearer ${donorToken}`)
      .send({
        organisationId: "org-seed-1",
        availability: "Weekends",
        transport: "Bike"
      });
    expect(volRes.status).toBe(201);

    const presignRes = await request(app)
      .post("/uploads/presign")
      .set("Authorization", `Bearer ${donorToken}`)
      .send({
        purpose: "NGO_EVIDENCE",
        contentType: "application/pdf",
        sizeBytes: VALID_PDF_BYTES.length
      });
    expect(presignRes.status).toBe(200);
    storage.putTestObject(
      presignRes.body.data.s3Key,
      "application/pdf",
      VALID_PDF_BYTES
    );

    const ngoRes = await request(app)
      .post("/organisations/applications")
      .set("Authorization", `Bearer ${donorToken}`)
      .send({
        name: "Donor First NGO",
        representative: "Donor Rep",
        contact: { email: "donor@warmbridge.test", phone: "+91 9822222222" },
        address: "100 Main St",
        evidenceKeys: [presignRes.body.data.s3Key]
      });
    expect(ngoRes.status).toBe(201);
  });

  it("blocks ALL 5 active specialized roles AND legacy DONOR+NGO_ADMIN coexistence with 403 FORBIDDEN on every donor and onboarding route", async () => {
    const { app, repositories, tokenFor } = await createRoleMatrixHarness();
    const superAdminToken = tokenFor("super-admin", "super@warmbridge.org");
    const seedNgoAdminToken = tokenFor("seed-ngo-admin", "seed@ngo.org");

    const rolesToTest: Array<{
      sub: string;
      email: string;
      role: Role;
      scopeType: "PLATFORM" | "ORGANISATION" | "CENTRE" | "SHELTER";
      scopeId: string;
      organisationId: string;
      alsoSeedLegacyDonor?: boolean;
    }> = [
      {
        sub: "super-admin",
        email: "super@warmbridge.org",
        role: "SUPER_ADMIN",
        scopeType: "PLATFORM",
        scopeId: "PLATFORM",
        organisationId: "PLATFORM"
      },
      {
        sub: "role-ngo-admin",
        email: "ngoadmin@role.test",
        role: "NGO_ADMIN",
        scopeType: "ORGANISATION",
        scopeId: "ORGANISATION",
        organisationId: "org-seed-1"
      },
      {
        sub: "role-legacy-dual",
        email: "dual@role.test",
        role: "NGO_ADMIN",
        scopeType: "ORGANISATION",
        scopeId: "ORGANISATION",
        organisationId: "org-seed-1",
        alsoSeedLegacyDonor: true
      },
      {
        sub: "role-cm",
        email: "cm@role.test",
        role: "CENTRE_MANAGER",
        scopeType: "CENTRE",
        scopeId: "centre-seed-1",
        organisationId: "org-seed-1"
      },
      {
        sub: "role-sm",
        email: "sm@role.test",
        role: "SHELTER_MANAGER",
        scopeType: "SHELTER",
        scopeId: "shelter-seed-1",
        organisationId: "org-seed-1"
      },
      {
        sub: "role-vol",
        email: "vol@role.test",
        role: "VOLUNTEER",
        scopeType: "ORGANISATION",
        scopeId: "ORGANISATION",
        organisationId: "org-seed-1"
      }
    ];

    for (const actor of rolesToTest) {
      if (actor.sub !== "super-admin") {
        repositories.memberships.seed({
          membershipId: `mem-${actor.sub}`,
          organisationId: actor.organisationId,
          userId: actor.sub,
          role: actor.role,
          scopeType: actor.scopeType,
          scopeId: actor.scopeId,
          status: "ACTIVE",
          createdAt: "2026-12-20T00:00:00.000Z",
          updatedAt: "2026-12-20T00:00:00.000Z"
        });
      }
      if (actor.alsoSeedLegacyDonor) {
        repositories.memberships.seed({
          membershipId: `mem-donor-${actor.sub}`,
          organisationId: actor.organisationId,
          userId: actor.sub,
          role: "DONOR",
          scopeType: "ORGANISATION",
          scopeId: "ORGANISATION",
          status: "ACTIVE",
          createdAt: "2026-12-20T00:00:00.000Z",
          updatedAt: "2026-12-20T00:00:00.000Z"
        });
      }

      const token = tokenFor(actor.sub, actor.email);

      const inviteRes = await request(app)
        .post("/memberships/invitations")
        .set("Authorization", `Bearer ${seedNgoAdminToken}`)
        .set("X-Organisation-Id", "org-seed-1")
        .send({
          email: actor.email,
          role: "CENTRE_MANAGER",
          scopeId: "centre-seed-1"
        });
      expect(inviteRes.status).toBe(201);
      const freshInviteToken = inviteRes.body.data.inviteToken as string;

      const checks = await Promise.all([
        request(app)
          .post("/donations/pledges")
          .set("Authorization", `Bearer ${token}`)
          .set("Idempotency-Key", `blk-${actor.sub}-pledge`)
          .send({
            organisationId: "org-seed-1",
            centreId: "centre-seed-1",
            category: "blankets",
            origin:{latitude:28.6,longitude:77.2}, pledgedQty: 2
          }),
        request(app)
          .post("/donations/don-nonexistent/cancel")
          .set("Authorization", `Bearer ${token}`)
          .set("Idempotency-Key", `blk-${actor.sub}-cancel`)
          .send({ reason: "No longer allowed" }),
        request(app)
          .post("/payments/orders")
          .set("Authorization", `Bearer ${token}`)
          .set("Idempotency-Key", `blk-${actor.sub}-pay`)
          .send({ organisationId: "org-seed-1", amount: 50_000, currency: "INR" }),
        request(app)
          .post("/payments/verify")
          .set("Authorization", `Bearer ${token}`)
          .set("Idempotency-Key", `blk-${actor.sub}-verify`)
          .send({ orderId: "order_1", paymentId: "pay_1", signature: "sig_1" }),
        request(app)
          .post("/uploads/presign")
          .set("Authorization", `Bearer ${token}`)
          .send({
            purpose: "NGO_EVIDENCE",
            contentType: "application/pdf",
            sizeBytes: 1024
          }),
        request(app)
          .post("/organisations/applications")
          .set("Authorization", `Bearer ${token}`)
          .send({
            name: "Blocked Second NGO",
            representative: "Rep",
            contact: { email: actor.email, phone: "+91 9800000000" },
            address: "1 Road",
            evidenceKeys: ["evidence/x/doc.pdf"]
          }),
        request(app)
          .post("/organisations/org-seed-1/resubmit")
          .set("Authorization", `Bearer ${token}`)
          .send({ address: "Updated Road" }),
        request(app)
          .post("/volunteer-applications")
          .set("Authorization", `Bearer ${token}`)
          .send({ organisationId: "org-seed-1", availability: "Mornings" }),
        request(app)
          .post("/memberships/invitations/accept")
          .set("Authorization", `Bearer ${token}`)
          .send({ token: freshInviteToken })
      ]);

      for (const res of checks) {
        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe("FORBIDDEN");
      }
    }

    // Sanity-check SUPER_ADMIN can still read admin overview (not broken)
    const adminApps = await request(app)
      .get("/admin/organisations")
      .set("Authorization", `Bearer ${superAdminToken}`);
    expect(adminApps.status).toBe(200);
  });

  it("enforces One-NGO-Per-Account across PENDING_REVIEW, NEEDS_INFO, REJECTED, SUSPENDED, concurrent races, and preserves multi-centre + multi-shelter creation", async () => {
    const { app, repositories, storage, tokenFor } = await createRoleMatrixHarness();
    const superAdminToken = tokenFor("super-admin", "super@warmbridge.org");
    const founderToken = tokenFor("founder-1", "founder1@ngo.test");
    const donorBToken = tokenFor("donor-b", "donorb@ngo.test");

    // Verify DynamoDB ownership lock key schema matches USER#<userId> / ORG_OWNERSHIP
    expect(orgCreatorOwnershipKey("founder-1")).toEqual({
      PK: "USER#founder-1",
      SK: "ORG_OWNERSHIP"
    });

    const uploadEvidence = async (token: string, suffix: string) => {
      const presign = await request(app)
        .post("/uploads/presign")
        .set("Authorization", `Bearer ${token}`)
        .send({
          purpose: "NGO_EVIDENCE",
          contentType: "application/pdf",
          sizeBytes: VALID_PDF_BYTES.length
        });
      expect(presign.status).toBe(200);
      storage.putTestObject(
        presign.body.data.s3Key,
        "application/pdf",
        VALID_PDF_BYTES
      );
      return { key: presign.body.data.s3Key as string, suffix };
    };

    const ev1 = await uploadEvidence(founderToken, "1");

    // Concurrent race: 2 NGO submissions at the exact same moment -> strictly one 201 and one 409
    const [race1, race2] = await Promise.all([
      request(app)
        .post("/organisations/applications")
        .set("Authorization", `Bearer ${founderToken}`)
        .send({
          name: "Race NGO Alpha",
          representative: "Founder One",
          contact: { email: "founder1@ngo.test", phone: "+91 9810000001" },
          address: "10 Race Street",
          evidenceKeys: [ev1.key]
        }),
      request(app)
        .post("/organisations/applications")
        .set("Authorization", `Bearer ${founderToken}`)
        .send({
          name: "Race NGO Beta",
          representative: "Founder One",
          contact: { email: "founder1@ngo.test", phone: "+91 9810000001" },
          address: "20 Race Street",
          evidenceKeys: [ev1.key]
        })
    ]);
    const raceStatuses = [race1.status, race2.status].sort((a, b) => a - b);
    expect(raceStatuses).toEqual([201, 409]);
    const firstOrgId = (
      race1.status === 201 ? race1 : race2
    ).body.data.organisation.organisationId as string;

    // NEEDS_INFO blocks brand-new second NGO application (409) but allows resubmit on own org (200)
    const needsInfoRes = await request(app)
      .post(`/admin/organisations/${firstOrgId}/review`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ decision: "NEEDS_INFO", reason: "Clarify ward details." });
    expect(needsInfoRes.status).toBe(200);

    const dupWhileNeedsInfo = await request(app)
      .post("/organisations/applications")
      .set("Authorization", `Bearer ${founderToken}`)
      .send({
        name: "Second NGO While Needs Info",
        representative: "Founder One",
        contact: { email: "founder1@ngo.test", phone: "+91 9810000001" },
        address: "30 Second St",
        evidenceKeys: [ev1.key]
      });
    expect(dupWhileNeedsInfo.status).toBe(409);

    const resubmitRes = await request(app)
      .post(`/organisations/${firstOrgId}/resubmit`)
      .set("Authorization", `Bearer ${founderToken}`)
      .send({ address: "10 Race Street, Updated" });
    expect(resubmitRes.status).toBe(200);
    expect(resubmitRes.body.data.organisation.status).toBe("PENDING_REVIEW");

    // REJECTED allows reapplying with a fresh application
    const rejectRes = await request(app)
      .post(`/admin/organisations/${firstOrgId}/review`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ decision: "REJECT", reason: "Incomplete registration proof." });
    expect(rejectRes.status).toBe(200);

    const ev2 = await uploadEvidence(founderToken, "2");
    const reapplyRes = await request(app)
      .post("/organisations/applications")
      .set("Authorization", `Bearer ${founderToken}`)
      .send({
        name: "Founder Reapply NGO",
        representative: "Founder One",
        contact: { email: "founder1@ngo.test", phone: "+91 9810000001" },
        address: "11 Clean Street",
        evidenceKeys: [ev2.key]
      });
    expect(reapplyRes.status).toBe(201);
    const secondOrgId = reapplyRes.body.data.organisation
      .organisationId as string;

    // Approve -> founder is now ACTIVE NGO_ADMIN of secondOrgId
    const approveRes = await request(app)
      .post(`/admin/organisations/${secondOrgId}/review`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ decision: "APPROVE" });
    expect(approveRes.status).toBe(200);

    // Approved NGO_ADMIN CANNOT apply for a second NGO (403 FORBIDDEN)
    const afterApproveApply = await request(app)
      .post("/organisations/applications")
      .set("Authorization", `Bearer ${founderToken}`)
      .send({
        name: "Forbidden Another NGO",
        representative: "Founder One",
        contact: { email: "founder1@ngo.test", phone: "+91 9810000001" },
        address: "99 Extra St",
        evidenceKeys: [ev2.key]
      });
    expect(afterApproveApply.status).toBe(403);

    // Approved NGO_ADMIN CAN create MULTIPLE collection centres and MULTIPLE shelters within that single NGO
    for (const i of [1, 2, 3]) {
      const cRes = await request(app)
        .post(`/organisations/${secondOrgId}/centres`)
        .set("Authorization", `Bearer ${founderToken}`)
        .set("X-Organisation-Id", secondOrgId)
        .send({
          name: `Founder Hub ${i}`,
          address: `${i}0 Hub Lane`,
          city: "Delhi"
        });
      expect(cRes.status).toBe(201);
    }
    for (const i of [1, 2]) {
      const sRes = await request(app)
        .post(`/organisations/${secondOrgId}/shelters`)
        .set("Authorization", `Bearer ${founderToken}`)
        .set("X-Organisation-Id", secondOrgId)
        .send({
          name: `Founder Shelter ${i}`,
          address: `Ward ${i}`,
          city: "Delhi"
        });
      expect(sRes.status).toBe(201);
    }

    // SUSPENDED NGO record also blocks creating a second NGO
    repositories.organisations.seed({
      organisationId: "org-suspended-b",
      name: "Suspended NGO B",
      representative: "Donor B",
      contact: { email: "donorb@ngo.test", phone: "+91 9833333333" },
      address: "1 Suspended Ave",
      evidenceKeys: ["evidence/donor-b/doc.pdf"],
      status: "SUSPENDED",
      createdBy: "donor-b",
      createdAt: "2026-12-20T00:00:00.000Z",
      updatedAt: "2026-12-20T00:00:00.000Z"
    });
    const evB = await uploadEvidence(donorBToken, "b");
    const suspendedRetry = await request(app)
      .post("/organisations/applications")
      .set("Authorization", `Bearer ${donorBToken}`)
      .send({
        name: "Bypass Suspended NGO",
        representative: "Donor B",
        contact: { email: "donorb@ngo.test", phone: "+91 9833333333" },
        address: "2 Bypass St",
        evidenceKeys: [evB.key]
      });
    expect(suspendedRetry.status).toBe(409);
  });

  it("prevents conflicting volunteer applications and blocks Super Admin/NGO Admin review approval when applicant already gained a specialized role", async () => {
    const { app, repositories, storage, tokenFor } = await createRoleMatrixHarness();
    const superAdminToken = tokenFor("super-admin", "super@warmbridge.org");
    const seedNgoAdminToken = tokenFor("seed-ngo-admin", "seed@ngo.org");
    const conflictUserToken = tokenFor("conflict-user", "conflict@role.test");

    // 1. User applies as NGO first
    const presign = await request(app)
      .post("/uploads/presign")
      .set("Authorization", `Bearer ${conflictUserToken}`)
      .send({
        purpose: "NGO_EVIDENCE",
        contentType: "application/pdf",
        sizeBytes: VALID_PDF_BYTES.length
      });
    expect(presign.status).toBe(200);
    storage.putTestObject(
      presign.body.data.s3Key,
      "application/pdf",
      VALID_PDF_BYTES
    );

    const ngoApp = await request(app)
      .post("/organisations/applications")
      .set("Authorization", `Bearer ${conflictUserToken}`)
      .send({
        name: "Pending Conflict NGO",
        representative: "Conflict Rep",
        contact: { email: "conflict@role.test", phone: "+91 9844444444" },
        address: "50 Conflict Road",
        evidenceKeys: [presign.body.data.s3Key]
      });
    expect(ngoApp.status).toBe(201);
    const conflictOrgId = ngoApp.body.data.organisation.organisationId as string;

    // 2. While NGO app is pending, user submits a volunteer app to seed org (allowed while still DONOR)
    const volApp = await request(app)
      .post("/volunteer-applications")
      .set("Authorization", `Bearer ${conflictUserToken}`)
      .send({ organisationId: "org-seed-1", availability: "Weekends" });
    expect(volApp.status).toBe(201);
    const volAppId = volApp.body.data.application.applicationId as string;

    // Duplicate volunteer application across orgs or same org is blocked 409
    repositories.organisations.seed({
      organisationId: "org-seed-2",
      name: "Second Approved NGO",
      representative: "Rep 2",
      contact: { email: "rep2@ngo.org", phone: "+91 9855555555" },
      address: "2 Seed Road",
      evidenceKeys: ["evidence/rep2/doc.pdf"],
      status: "APPROVED",
      createdBy: "rep-2",
      createdAt: "2026-12-20T00:00:00.000Z",
      updatedAt: "2026-12-20T00:00:00.000Z"
    });
    const dupVolAcrossOrgs = await request(app)
      .post("/volunteer-applications")
      .set("Authorization", `Bearer ${conflictUserToken}`)
      .send({ organisationId: "org-seed-2", availability: "Evenings" });
    expect(dupVolAcrossOrgs.status).toBe(409);

    // 3. Super Admin approves NGO app first -> user becomes ACTIVE NGO_ADMIN
    const approveNgo = await request(app)
      .post(`/admin/organisations/${conflictOrgId}/review`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ decision: "APPROVE" });
    expect(approveNgo.status).toBe(200);

    // 4. Subsequent approval of their older pending volunteer application must be blocked with 409 CONFLICT
    const approveVol = await request(app)
      .post(`/volunteer-applications/${volAppId}/review`)
      .set("Authorization", `Bearer ${seedNgoAdminToken}`)
      .set("X-Organisation-Id", "org-seed-1")
      .send({ decision: "APPROVE" });
    expect(approveVol.status).toBe(409);
  });

  it("preserves authorized GET /uploads/:uploadId/download for owner post-approval and SUPER_ADMIN while enforcing NGO_EVIDENCE-only presign", async () => {
    const { app, storage, tokenFor } = await createRoleMatrixHarness();
    const superAdminToken = tokenFor("super-admin", "super@warmbridge.org");
    const applicantToken = tokenFor("upload-founder", "upload@ngo.test");
    const strangerToken = tokenFor("stranger-user", "stranger@ngo.test");

    // Reject unknown upload purpose even for DONOR
    const badPurpose = await request(app)
      .post("/uploads/presign")
      .set("Authorization", `Bearer ${applicantToken}`)
      .send({
        purpose: "DELIVERY_PHOTO",
        contentType: "image/jpeg",
        sizeBytes: 1024
      });
    expect(badPurpose.status).toBe(400);

    // DONOR uploads NGO evidence -> applies -> approved into ACTIVE NGO_ADMIN
    const presign = await request(app)
      .post("/uploads/presign")
      .set("Authorization", `Bearer ${applicantToken}`)
      .send({
        purpose: "NGO_EVIDENCE",
        contentType: "application/pdf",
        sizeBytes: VALID_PDF_BYTES.length
      });
    expect(presign.status).toBe(200);
    const { uploadId, s3Key } = presign.body.data as {
      uploadId: string;
      s3Key: string;
    };
    storage.putTestObject(s3Key, "application/pdf", VALID_PDF_BYTES);

    const applyRes = await request(app)
      .post("/organisations/applications")
      .set("Authorization", `Bearer ${applicantToken}`)
      .send({
        name: "Evidence Check NGO",
        representative: "Upload Founder",
        contact: { email: "upload@ngo.test", phone: "+91 9866666666" },
        address: "10 Upload Way",
        evidenceKeys: [s3Key]
      });
    expect(applyRes.status).toBe(201);
    const orgId = applyRes.body.data.organisation.organisationId as string;

    const approveRes = await request(app)
      .post(`/admin/organisations/${orgId}/review`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ decision: "APPROVE" });
    expect(approveRes.status).toBe(200);

    // Owner (now ACTIVE NGO_ADMIN) and SUPER_ADMIN can still download attached evidence; stranger denied
    const ownerDl = await request(app)
      .get(`/uploads/${uploadId}/download`)
      .set("Authorization", `Bearer ${applicantToken}`);
    expect(ownerDl.status).toBe(200);

    const superDl = await request(app)
      .get(`/uploads/${uploadId}/download`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    expect(superDl.status).toBe(200);

    const strangerDl = await request(app)
      .get(`/uploads/${uploadId}/download`)
      .set("Authorization", `Bearer ${strangerToken}`);
    expect(strangerDl.status).toBe(403);
  });

  it("DynamoOrganisationRepository blocks pre-existing legacy PENDING_REVIEW/NEEDS_INFO/APPROVED/SUSPENDED records without ORG_OWNERSHIP, backfills lock, and preserves REJECTED reapplication", async () => {
    const tableName = "warmbridge-test-table";
    const items = new Map<string, Record<string, unknown>>();
    const compositeKey = (pk: string, sk: string) => `${pk}||${sk}`;
    const conflictErr = () => {
      const err = new Error("ConditionalCheckFailedException");
      err.name = "ConditionalCheckFailedException";
      return err;
    };

    const fakeDocClient = {
      async send(command: unknown) {
        if (command instanceof GetCommand) {
          const k = command.input.Key as { PK: string; SK: string };
          const found = items.get(compositeKey(k.PK, k.SK));
          return { Item: found ? { ...found } : undefined };
        }
        if (command instanceof PutCommand) {
          const item = command.input.Item as Record<string, unknown>;
          const ck = compositeKey(String(item.PK), String(item.SK));
          if (
            command.input.ConditionExpression === "attribute_not_exists(PK)" &&
            items.has(ck)
          ) {
            throw conflictErr();
          }
          items.set(ck, { ...item });
          return {};
        }
        if (command instanceof QueryCommand) {
          const vals = command.input.ExpressionAttributeValues as Record<
            string,
            string
          >;
          const matched: Record<string, unknown>[] = [];
          for (const item of items.values()) {
            if (
              item.GSI1PK === vals[":pk"] &&
              String(item.GSI1SK ?? "").startsWith(vals[":prefix"] ?? "")
            ) {
              matched.push({ ...item });
            }
          }
          return { Items: matched };
        }
        if (command instanceof BatchGetCommand) {
          const keys = command.input.RequestItems?.[tableName]?.Keys ?? [];
          const found: Record<string, unknown>[] = [];
          for (const rawKey of keys) {
            const item = items.get(
              compositeKey(String(rawKey.PK), String(rawKey.SK))
            );
            if (item) found.push({ ...item });
          }
          return { Responses: { [tableName]: found } };
        }
        if (command instanceof TransactWriteCommand) {
          const txItems = command.input.TransactItems ?? [];
          // Validate conditions first
          for (const tx of txItems) {
            if (tx.Put) {
              const item = tx.Put.Item as Record<string, unknown>;
              const ck = compositeKey(String(item.PK), String(item.SK));
              const existing = items.get(ck);
              if (tx.Put.ConditionExpression === "attribute_not_exists(PK)") {
                if (existing) throw conflictErr();
              } else if (
                tx.Put.ConditionExpression ===
                "attribute_not_exists(PK) OR #status = :rejected"
              ) {
                if (existing && existing.status !== "REJECTED") {
                  throw conflictErr();
                }
              }
            } else if (tx.Update) {
              const k = tx.Update.Key as { PK: string; SK: string };
              const ck = compositeKey(k.PK, k.SK);
              if (!items.has(ck)) throw conflictErr();
            }
          }
          // Apply mutations
          for (const tx of txItems) {
            if (tx.Put) {
              const item = tx.Put.Item as Record<string, unknown>;
              items.set(compositeKey(String(item.PK), String(item.SK)), {
                ...item
              });
            } else if (tx.Update) {
              const k = tx.Update.Key as { PK: string; SK: string };
              const ck = compositeKey(k.PK, k.SK);
              const cur = { ...(items.get(ck) ?? {}) };
              const vals = tx.Update.ExpressionAttributeValues as Record<
                string,
                unknown
              >;
              if (vals[":nextStatus"]) cur.status = vals[":nextStatus"];
              if (vals[":gsi3sk"]) cur.GSI3SK = vals[":gsi3sk"];
              if (vals[":now"]) cur.updatedAt = vals[":now"];
              items.set(ck, cur);
            }
          }
          return {};
        }
        throw new Error(`Unsupported mock Dynamo command`);
      }
    } as unknown as DynamoDBDocumentClient;

    const repo = new DynamoOrganisationRepository(fakeDocClient, tableName);

    const seedLegacyOrg = (params: {
      orgId: string;
      userId: string;
      status: "PENDING_REVIEW" | "NEEDS_INFO" | "APPROVED" | "SUSPENDED" | "REJECTED";
    }) => {
      const createdAt = "2026-12-01T00:00:00.000Z";
      items.set(compositeKey(`ORG#${params.orgId}`, "META"), {
        ...organisationMetaKey(params.orgId),
        ...organisationGsi1Keys({
          createdBy: params.userId,
          createdAt,
          orgId: params.orgId
        }),
        ...organisationGsi3Keys({
          status: params.status,
          createdAt,
          orgId: params.orgId
        }),
        organisationId: params.orgId,
        name: `Legacy ${params.status} NGO`,
        representative: "Legacy Rep",
        contact: { email: `${params.userId}@legacy.test`, phone: "+91 9800000000" },
        address: "Legacy Lane",
        evidenceKeys: [`evidence/${params.userId}/doc.pdf`],
        status: params.status,
        createdBy: params.userId,
        createdAt,
        updatedAt: createdAt
      });
    };

    const mkAudit = (actorId: string, orgId: string) => ({
      eventId: `evt-${orgId}`,
      orgScope: orgId,
      actorId,
      action: "ORGANISATION_APPLICATION_SUBMITTED",
      entityType: "ORGANISATION",
      entityId: orgId,
      metadata: {},
      requestId: `req-${orgId}`,
      createdAt: "2026-12-20T00:00:00.000Z"
    });

    // 1. Pre-existing PENDING_REVIEW, NEEDS_INFO, APPROVED, SUSPENDED without ORG_OWNERSHIP must all block 409 & backfill ORG_OWNERSHIP
    for (const status of [
      "PENDING_REVIEW",
      "NEEDS_INFO",
      "APPROVED",
      "SUSPENDED"
    ] as const) {
      const userId = `legacy-${status.toLowerCase()}`;
      const existingOrgId = `org-legacy-${status.toLowerCase()}`;
      seedLegacyOrg({ orgId: existingOrgId, userId, status });

      await expect(
        repo.createApplicationAtomic({
          organisation: {
            organisationId: `org-second-${status.toLowerCase()}`,
            name: "Second Bypass NGO",
            representative: "Rep",
            contact: { email: `${userId}@legacy.test`, phone: "+91 9800000000" },
            address: "2 Bypass Ave",
            evidenceKeys: [],
            status: "PENDING_REVIEW",
            createdBy: userId,
            createdAt: "2026-12-20T00:00:00.000Z",
            updatedAt: "2026-12-20T00:00:00.000Z"
          },
          uploadIdsToAttach: [],
          auditEvent: mkAudit(userId, `org-second-${status.toLowerCase()}`)
        })
      ).rejects.toMatchObject({ statusCode: 409 });

      const lockKey = orgCreatorOwnershipKey(userId);
      expect(items.get(compositeKey(lockKey.PK, lockKey.SK))).toMatchObject({
        organisationId: existingOrgId,
        status
      });
    }

    // 2. Pre-existing REJECTED NGO without ORG_OWNERSHIP permits valid fresh reapplication
    seedLegacyOrg({
      orgId: "org-legacy-rejected",
      userId: "legacy-rejected-user",
      status: "REJECTED"
    });
    const recreated = await repo.createApplicationAtomic({
      organisation: {
        organisationId: "org-reapplied-ok",
        name: "Valid Reapply NGO",
        representative: "Rep",
        contact: { email: "legacy-rejected@test.org", phone: "+91 9800000000" },
        address: "10 Valid St",
        evidenceKeys: [],
        status: "PENDING_REVIEW",
        createdBy: "legacy-rejected-user",
        createdAt: "2026-12-20T00:00:00.000Z",
        updatedAt: "2026-12-20T00:00:00.000Z"
      },
      uploadIdsToAttach: [],
      auditEvent: mkAudit("legacy-rejected-user", "org-reapplied-ok")
    });
    expect(recreated.organisationId).toBe("org-reapplied-ok");
    const reapplyLock = orgCreatorOwnershipKey("legacy-rejected-user");
    expect(items.get(compositeKey(reapplyLock.PK, reapplyLock.SK))).toMatchObject({
      organisationId: "org-reapplied-ok",
      status: "PENDING_REVIEW"
    });

    // 3. Rejecting a historical duplicate app must NOT erase ORG_OWNERSHIP held by an APPROVED sibling org
    seedLegacyOrg({
      orgId: "org-hist-approved",
      userId: "legacy-dual-hist",
      status: "APPROVED"
    });
    seedLegacyOrg({
      orgId: "org-hist-pending",
      userId: "legacy-dual-hist",
      status: "PENDING_REVIEW"
    });
    await repo.reviewApplicationAtomic({
      organisationId: "org-hist-pending",
      decision: "REJECT",
      reviewerId: "super-admin",
      reason: "Duplicate of approved org",
      auditEvent: mkAudit("super-admin", "org-hist-pending"),
      nowIso: "2026-12-20T01:00:00.000Z"
    });
    const dualLock = orgCreatorOwnershipKey("legacy-dual-hist");
    expect(items.get(compositeKey(dualLock.PK, dualLock.SK))).toMatchObject({
      organisationId: "org-hist-approved",
      status: "APPROVED"
    });
  });
});
