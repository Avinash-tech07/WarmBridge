import {
  createHmac,
  createSign,
  generateKeyPairSync,
  type KeyObject
} from "node:crypto";
import { CognitoJwtVerifier } from "aws-jwt-verify";
import { SimpleJwksCache } from "aws-jwt-verify/jwk";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import type { ApiEnv } from "../src/config/env.js";
import { loadEnv } from "../src/config/env.js";
import { PLATFORM_ORGANISATION_ID, PLATFORM_SCOPE_ID } from "../src/lib/dynamodbKeys.js";
import {
  AwsCognitoAccessTokenVerifier,
  type CognitoUserAttributes
} from "../src/modules/auth/cognito.js";
import {
  timingSafeMatchHex,
  type RazorpayClient,
  type RazorpayProviderPayment
} from "../src/modules/payments/razorpayClient.js";
import { createUnconfiguredStorageAdapter } from "../src/modules/uploads/s3Storage.js";
import { createInMemoryTestRepositories } from "../src/repositories/inMemory.repositories.js";

const TEST_POOL_ID = "ap-south-1_WarmBridge";
const TEST_CLIENT_ID = "warmbridge-web-client";
const TEST_ISSUER = `https://cognito-idp.ap-south-1.amazonaws.com/${TEST_POOL_ID}`;
const TEST_RZP_KEY_ID = "rzp_test_warmbridge_demo";
const TEST_RZP_SECRET = "warmbridge_rzp_test_key_secret_32b";
const TEST_WEBHOOK_SECRET = "warmbridge_rzp_webhook_secret_32b";

const baseEnv: ApiEnv = {
  nodeEnv: "test",
  port: 4000,
  allowedOrigins: ["http://localhost:3000"],
  awsRegion: "ap-south-1",
  cognitoUserPoolId: TEST_POOL_ID,
  cognitoClientId: TEST_CLIENT_ID
};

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

function createFakeRazorpayClient(options?: {
  configured?: boolean;
  webhookConfigured?: boolean;
  providerStatusByPaymentId?: Record<string, RazorpayProviderPayment>;
  orderError?: boolean;
}): RazorpayClient {
  let seq = 0;
  const configured = options?.configured ?? true;
  const webhookConfigured = options?.webhookConfigured ?? true;
  return {
    isCheckoutConfigured: () => configured,
    isWebhookConfigured: () => webhookConfigured,
    getPublicKeyId: () => (configured ? TEST_RZP_KEY_ID : undefined),
    async createOrder(input) {
      if (options?.orderError) {
        throw new Error("Simulated Razorpay gateway outage");
      }
      seq += 1;
      return {
        id: `order_test_${seq}`,
        amount: input.amountPaise,
        currency: "INR",
        receipt: input.receipt,
        status: "created"
      };
    },
    async fetchPayment(providerPaymentId) {
      const override = options?.providerStatusByPaymentId?.[providerPaymentId];
      if (override) return override;
      return {
        id: providerPaymentId,
        order_id: "order_test_1",
        amount: 50000,
        currency: "INR",
        status: "captured",
        captured: true
      };
    },
    verifyCheckoutSignature(input) {
      const expected = createHmac("sha256", TEST_RZP_SECRET)
        .update(`${input.orderId}|${input.paymentId}`)
        .digest("hex");
      return timingSafeMatchHex(expected, input.signature);
    },
    verifyWebhookSignature(rawBody, signatureHeader) {
      const expected = createHmac("sha256", TEST_WEBHOOK_SECRET)
        .update(rawBody)
        .digest("hex");
      return timingSafeMatchHex(expected, signatureHeader);
    }
  };
}

async function createHarness(options?: { razorpay?: RazorpayClient }) {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048
  });
  const jwk = publicKey.export({ format: "jwk" }) as {
    kty: string;
    n: string;
    e: string;
  };
  const kid = "phase8-test-kid";
  const { jwksUri } = CognitoJwtVerifier.parseUserPoolId(TEST_POOL_ID);
  const jwksCache = new SimpleJwksCache();
  jwksCache.addJwks(jwksUri, {
    keys: [
      {
        kty: jwk.kty,
        n: jwk.n,
        e: jwk.e,
        alg: "RS256",
        use: "sig",
        kid
      }
    ]
  });

  const verifier = new AwsCognitoAccessTokenVerifier({
    userPoolId: TEST_POOL_ID,
    clientId: TEST_CLIENT_ID,
    jwksCache
  });

  const profiles: Record<string, CognitoUserAttributes> = {
    "super-1": {
      sub: "super-1",
      email: "super@warmbridge.org",
      emailVerified: true,
      name: "Vikram Rao"
    },
    "admin-hope": {
      sub: "admin-hope",
      email: "admin@hope.org",
      emailVerified: true,
      name: "Hope Admin"
    },
    "cm-hope": {
      sub: "cm-hope",
      email: "cm@hope.org",
      emailVerified: true,
      name: "Centre Manager"
    },
    "sm-hope": {
      sub: "sm-hope",
      email: "sm@hope.org",
      emailVerified: true,
      name: "Shelter Manager"
    },
    "donor-1": {
      sub: "donor-1",
      email: "donor1@example.org",
      emailVerified: true,
      name: "Priya Donor"
    },
    "donor-2": {
      sub: "donor-2",
      email: "donor2@example.org",
      emailVerified: true,
      name: "Rohan Donor"
    },
    "pending-applicant": {
      sub: "pending-applicant",
      email: "app@pending.org",
      emailVerified: true,
      name: "Pending Applicant"
    }
  };

  const authDeps = {
    verifier,
    profileFetcher: {
      async getUserByAccessToken(token: string) {
        const verified = await verifier.verifyAccessToken(token);
        const profile = profiles[verified.sub];
        if (!profile) throw new Error("Unknown test user");
        return profile;
      }
    }
  };

  const repos = createInMemoryTestRepositories();
  const razorpay = options?.razorpay ?? createFakeRazorpayClient();

  const app = createApp({
    env: baseEnv,
    auth: authDeps,
    repositories: repos,
    storage: createUnconfiguredStorageAdapter(),
    razorpay,
    inviteHmacSecret: "invite-hmac-test-secret-32-chars-min",
    otpHmacSecret: "otp-hmac-test-secret-at-least-32-chars"
  });

  const ts = "2026-12-18T09:00:00.000Z";
  const seedAudit = {
    eventId: "seed-p8",
    orgScope: PLATFORM_ORGANISATION_ID,
    actorId: "super-1",
    action: "SEED_EVENT",
    entityType: "ORGANISATION",
    entityId: "org-hope",
    metadata: { otp: "999999", ok: true },
    requestId: "req-seed",
    createdAt: ts
  };

  // Seed Super Admin
  repos.memberships.seed({
    membershipId: "m-super",
    organisationId: PLATFORM_ORGANISATION_ID,
    userId: "super-1",
    role: "SUPER_ADMIN",
    scopeType: "PLATFORM",
    scopeId: PLATFORM_SCOPE_ID,
    status: "ACTIVE",
    createdAt: ts,
    updatedAt: ts
  });

  // Seed APPROVED org-hope + PENDING_REVIEW org-pending
  await repos.organisations.createApplicationAtomic({
    organisation: {
      organisationId: "org-hope",
      name: "Hope Foundation",
      representative: "Hope Admin",
      contact: { email: "admin@hope.org", phone: "+919820000001" },
      address: "Mumbai",
      evidenceKeys: ["evidence/admin-hope/doc.pdf"],
      status: "PENDING_REVIEW",
      createdBy: "admin-hope",
      createdAt: ts,
      updatedAt: ts
    },
    uploadIdsToAttach: [],
    auditEvent: seedAudit
  });
  await repos.organisations.reviewApplicationAtomic({
    organisationId: "org-hope",
    decision: "APPROVE",
    reviewerId: "super-1",
    firstAdminMembership: {
      membershipId: "m-admin-hope",
      organisationId: "org-hope",
      userId: "admin-hope",
      role: "NGO_ADMIN",
      scopeType: "ORGANISATION",
      scopeId: "ORGANISATION",
      status: "ACTIVE",
      createdAt: ts,
      updatedAt: ts
    },
    auditEvent: seedAudit,
    nowIso: ts
  });
  await repos.organisations.createApplicationAtomic({
    organisation: {
      organisationId: "org-pending",
      name: "Unverified Trust",
      representative: "Pending Lead",
      contact: { email: "app@pending.org", phone: "+919820000009" },
      address: "Delhi",
      evidenceKeys: ["evidence/pending-applicant/doc.pdf"],
      status: "PENDING_REVIEW",
      createdBy: "pending-applicant",
      createdAt: ts,
      updatedAt: ts
    },
    uploadIdsToAttach: [],
    auditEvent: seedAudit
  });

  await repos.centres.create(
    {
      centreId: "ctr-mumbai",
      organisationId: "org-hope",
      organisationName: "Hope Foundation",
      name: "Dadar Blanket Hub",
      address: "24 Dadar West",
      city: "Mumbai",
      status: "ACTIVE",
      createdAt: ts,
      updatedAt: ts
    },
    { ...seedAudit, orgScope: "org-hope", eventId: "seed-ctr-1" }
  );
  await repos.centres.create(
    {
      centreId: "ctr-pending-org",
      organisationId: "org-pending",
      organisationName: "Unverified Trust",
      name: "Hidden Pending Hub",
      address: "99 Secret Rd",
      city: "Delhi",
      status: "ACTIVE",
      createdAt: ts,
      updatedAt: ts
    },
    { ...seedAudit, orgScope: "org-pending", eventId: "seed-ctr-2" }
  );
  await repos.shelters.create(
    {
      shelterId: "shl-east",
      organisationId: "org-hope",
      name: "Private Eastside Shelter",
      address: "44 Station Approach",
      city: "Mumbai",
      status: "ACTIVE",
      createdAt: ts,
      updatedAt: ts
    },
    { ...seedAudit, orgScope: "org-hope", eventId: "seed-shl-1" }
  );

  repos.memberships.seed({
    membershipId: "m-cm-hope",
    organisationId: "org-hope",
    userId: "cm-hope",
    role: "CENTRE_MANAGER",
    scopeType: "CENTRE",
    scopeId: "ctr-mumbai",
    status: "ACTIVE",
    createdAt: ts,
    updatedAt: ts
  });
  repos.memberships.seed({
    membershipId: "m-sm-hope",
    organisationId: "org-hope",
    userId: "sm-hope",
    role: "SHELTER_MANAGER",
    scopeType: "SHELTER",
    scopeId: "shl-east",
    status: "ACTIVE",
    createdAt: ts,
    updatedAt: ts
  });

  // Seed one pledged donation (must NOT enter inventory) and one accepted balance
  await repos.donations.createPledgeAtomic({
    donation: {
      donationId: "don-pledge-1",
      organisationId: "org-hope",
      organisationName: "Hope Foundation",
      centreId: "ctr-mumbai",
      centreName: "Dadar Blanket Hub",
      donorId: "donor-1",
      source: "PLEDGE",
      category: "blankets",
      pledgedQty: 8,
      status: "PLEDGED",
      createdAt: ts,
      updatedAt: ts
    },
    auditEvent: { ...seedAudit, orgScope: "org-hope", eventId: "seed-don-1" },
    idempotency: {
      actorId: "donor-1",
      orgScope: "org-hope",
      operation: "SEED_PLEDGE",
      idempotencyKey: "seed-p1",
      requestHash: "seed-h1",
      statusCode: 201,
      responseBody: {},
      expiresAtEpochSec: 9999999999
    }
  });
  repos.inventory.setBalance({
    organisationId: "org-hope",
    centreId: "ctr-mumbai",
    centreName: "Dadar Blanket Hub",
    category: "blankets",
    available: 12,
    reserved: 0,
    inTransit: 0,
    delivered: 0,
    writtenOff: 0,
    acceptedTotal: 12,
    version: 1,
    updatedAt: ts
  });

  return {
    app,
    auth: authDeps,
    repos,
    tokenFor(sub: string) {
      return signJwt({ privateKey, kid, sub });
    }
  };
}

describe("WarmBridge Phase 8 WB-P8-T01 — Public Directory, Analytics, Audit & Razorpay Test Mode", () => {
  it("filters GET /public/centres strictly to APPROVED orgs & ACTIVE centres without shelters/PII, and enforces analytics + audit RBAC", async () => {
    const h = await createHarness();

    const pubRes = await request(h.app)
      .get("/public/centres?city=Mumbai")
      .expect(200);
    expect(pubRes.body.data.items).toHaveLength(1);
    expect(pubRes.body.data.items[0]).toMatchObject({
      centreId: "ctr-mumbai",
      organisationId: "org-hope",
      city: "Mumbai"
    });
    expect(JSON.stringify(pubRes.body)).not.toContain("Private Eastside Shelter");
    expect(JSON.stringify(pubRes.body)).not.toContain("Hidden Pending Hub");
    expect(JSON.stringify(pubRes.body)).not.toContain("evidenceKeys");

    // Validation on oversized query param
    await request(h.app)
      .get(`/public/centres?city=${"x".repeat(101)}`)
      .expect(400);

    // Donor cannot access analytics or audit logs
    await request(h.app)
      .get("/analytics/overview")
      .set("Authorization", `Bearer ${h.tokenFor("donor-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .expect(403);
    await request(h.app)
      .get("/audit-events")
      .set("Authorization", `Bearer ${h.tokenFor("donor-1")}`)
      .expect(403);

    // NGO_ADMIN receives accurate analytics where PLEDGED blankets stay outside inventory
    const analyticsNgo = await request(h.app)
      .get("/analytics/overview")
      .set("Authorization", `Bearer ${h.tokenFor("admin-hope")}`)
      .set("X-Organisation-Id", "org-hope")
      .expect(200);
    expect(analyticsNgo.body.data.counts.donations).toMatchObject({
      pledgedCount: 1,
      pledgedBlankets: 8,
      acceptedBlankets: 0
    });
    expect(analyticsNgo.body.data.counts.inventory).toMatchObject({
      available: 12,
      acceptedTotal: 12
    });
    expect(analyticsNgo.body.data.counts.payments).toMatchObject({
      currency: "INR",
      mode: "RAZORPAY_TEST",
      succeededPaise: 0
    });

    // Centre manager cannot view another centre or shelter scope
    await request(h.app)
      .get("/analytics/overview?centreId=other-centre")
      .set("Authorization", `Bearer ${h.tokenFor("cm-hope")}`)
      .set("X-Organisation-Id", "org-hope")
      .expect(403);
    await request(h.app)
      .get("/analytics/overview?shelterId=shl-east")
      .set("Authorization", `Bearer ${h.tokenFor("cm-hope")}`)
      .set("X-Organisation-Id", "org-hope")
      .expect(403);

    // Audit logs: Super Admin sees redacted PLATFORM events; NGO Admin locked to org-hope only
    const superAudits = await request(h.app)
      .get("/audit-events")
      .set("Authorization", `Bearer ${h.tokenFor("super-1")}`)
      .expect(200);
    expect(superAudits.body.data.items.length).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(superAudits.body)).not.toContain("999999");

    await request(h.app)
      .get("/audit-events?orgScope=PLATFORM")
      .set("Authorization", `Bearer ${h.tokenFor("admin-hope")}`)
      .set("X-Organisation-Id", "org-hope")
      .expect(403);

    // Fail-closed runtime persistence when DYNAMODB_TABLE_NAME is absent
    const unconfigured = createApp({ env: baseEnv, auth: h.auth });
    await request(unconfigured).get("/public/centres").expect(500);
    await request(unconfigured)
      .get("/analytics/overview")
      .set("Authorization", `Bearer ${h.tokenFor("admin-hope")}`)
      .set("X-Organisation-Id", "org-hope")
      .expect(500);
    await request(unconfigured)
      .get("/audit-events")
      .set("Authorization", `Bearer ${h.tokenFor("super-1")}`)
      .expect(500);
  });

  it("enforces Razorpay Test Mode INR bounds, provider status check (uncaptured != SUCCESS), raw-body webhook HMAC, dedup & monotonic state transitions without touching blanket inventory", async () => {
    const paymentStatuses: Record<string, RazorpayProviderPayment> = {
      pay_uncaptured: {
        id: "pay_uncaptured",
        order_id: "order_test_1",
        amount: 50000,
        currency: "INR",
        status: "authorized",
        captured: false
      },
      pay_captured: {
        id: "pay_captured",
        order_id: "order_test_1",
        amount: 50000,
        currency: "INR",
        status: "captured",
        captured: true
      }
    };

    const h = await createHarness({
      razorpay: createFakeRazorpayClient({
        providerStatusByPaymentId: paymentStatuses
      })
    });

    // Enforce INR bounds & approved org attribution
    await request(h.app)
      .post("/payments/orders")
      .set("Authorization", `Bearer ${h.tokenFor("donor-1")}`)
      .set("Idempotency-Key", "p-low")
      .send({ organisationId: "org-hope", amount: 99, currency: "INR" })
      .expect(400);
    await request(h.app)
      .post("/payments/orders")
      .set("Authorization", `Bearer ${h.tokenFor("donor-1")}`)
      .set("Idempotency-Key", "p-high")
      .send({
        organisationId: "org-hope",
        amount: 5_000_001,
        currency: "INR"
      })
      .expect(400);
    await request(h.app)
      .post("/payments/orders")
      .set("Authorization", `Bearer ${h.tokenFor("donor-1")}`)
      .set("Idempotency-Key", "p-usd")
      .send({ organisationId: "org-hope", amount: 5000, currency: "USD" })
      .expect(400);
    await request(h.app)
      .post("/payments/orders")
      .set("Authorization", `Bearer ${h.tokenFor("donor-1")}`)
      .set("Idempotency-Key", "p-pending-org")
      .send({
        organisationId: "org-pending",
        amount: 50000,
        currency: "INR"
      })
      .expect(400);

    // Valid order creation + idempotent replay
    const orderRes = await request(h.app)
      .post("/payments/orders")
      .set("Authorization", `Bearer ${h.tokenFor("donor-1")}`)
      .set("Idempotency-Key", "order-key-1")
      .send({ organisationId: "org-hope", amount: 50000, currency: "INR" })
      .expect(201);
    const providerOrderId = orderRes.body.data.payment
      .providerOrderId as string;
    expect(orderRes.body.data.payment.paymentStatus).toBe("CREATED");

    const replayOrder = await request(h.app)
      .post("/payments/orders")
      .set("Authorization", `Bearer ${h.tokenFor("donor-1")}`)
      .set("Idempotency-Key", "order-key-1")
      .send({ organisationId: "org-hope", amount: 50000, currency: "INR" })
      .expect(201);
    expect(replayOrder.body.data.payment.providerOrderId).toBe(providerOrderId);

    // Invalid checkout signature rejected
    await request(h.app)
      .post("/payments/verify")
      .set("Authorization", `Bearer ${h.tokenFor("donor-1")}`)
      .set("Idempotency-Key", "ver-bad-sig")
      .send({
        orderId: providerOrderId,
        paymentId: "pay_uncaptured",
        signature: "0".repeat(64)
      })
      .expect(400);

    // Cross-donor verify denied
    const uncapturedSig = createHmac("sha256", TEST_RZP_SECRET)
      .update(`${providerOrderId}|pay_uncaptured`)
      .digest("hex");
    await request(h.app)
      .post("/payments/verify")
      .set("Authorization", `Bearer ${h.tokenFor("donor-2")}`)
      .set("Idempotency-Key", "ver-wrong-donor")
      .send({
        orderId: providerOrderId,
        paymentId: "pay_uncaptured",
        signature: uncapturedSig
      })
      .expect(403);

    // Authorized-but-uncaptured payment MUST remain PENDING, NOT SUCCESS
    const pendingRes = await request(h.app)
      .post("/payments/verify")
      .set("Authorization", `Bearer ${h.tokenFor("donor-1")}`)
      .set("Idempotency-Key", "ver-uncaptured")
      .send({
        orderId: providerOrderId,
        paymentId: "pay_uncaptured",
        signature: uncapturedSig
      })
      .expect(200);
    expect(pendingRes.body.data.payment.paymentStatus).toBe("PENDING");
    expect(pendingRes.body.data.payment.signatureStatus).toBe("VERIFIED");

    // Captured verify -> marks SUCCESS
    const capturedSig = createHmac("sha256", TEST_RZP_SECRET)
      .update(`${providerOrderId}|pay_captured`)
      .digest("hex");
    const successRes = await request(h.app)
      .post("/payments/verify")
      .set("Authorization", `Bearer ${h.tokenFor("donor-1")}`)
      .set("Idempotency-Key", "ver-captured")
      .send({
        orderId: providerOrderId,
        paymentId: "pay_captured",
        signature: capturedSig
      })
      .expect(200);
    expect(successRes.body.data.payment.paymentStatus).toBe("SUCCESS");

    // Webhook security: bad signature & modified raw bytes fail 401
    const webhookPayload = JSON.stringify({
      event: "payment.authorized",
      payload: {
        payment: {
          entity: {
            id: "pay_uncaptured",
            order_id: providerOrderId
          }
        }
      }
    });
    await request(h.app)
      .post("/payments/webhook")
      .set("Content-Type", "application/json")
      .set("X-Razorpay-Signature", "f".repeat(64))
      .set("X-Razorpay-Event-Id", "evt-bad-sig")
      .send(webhookPayload)
      .expect(401);

    // Out-of-order payment.authorized AFTER SUCCESS must NEVER regress paymentStatus!
    const validAuthSig = createHmac("sha256", TEST_WEBHOOK_SECRET)
      .update(webhookPayload)
      .digest("hex");
    await request(h.app)
      .post("/payments/webhook")
      .set("Content-Type", "application/json")
      .set("X-Razorpay-Signature", validAuthSig)
      .set("X-Razorpay-Event-Id", "evt-out-of-order")
      .send(webhookPayload)
      .expect(200);

    // Second order for duplicate & concurrent webhook capture test
    const order2Res = await request(h.app)
      .post("/payments/orders")
      .set("Authorization", `Bearer ${h.tokenFor("donor-1")}`)
      .set("Idempotency-Key", "order-key-2")
      .send({ organisationId: "org-hope", amount: 25000, currency: "INR" })
      .expect(201);
    const order2Id = order2Res.body.data.payment.providerOrderId as string;

    const captureWebhookBody = JSON.stringify({
      event: "payment.captured",
      payload: {
        payment: {
          entity: {
            id: "pay_wh_2",
            order_id: order2Id
          }
        }
      }
    });
    const captureSig = createHmac("sha256", TEST_WEBHOOK_SECRET)
      .update(captureWebhookBody)
      .digest("hex");

    const [wh1, wh2] = await Promise.all([
      request(h.app)
        .post("/payments/webhook")
        .set("Content-Type", "application/json")
        .set("X-Razorpay-Signature", captureSig)
        .set("X-Razorpay-Event-Id", "evt-dup-cap")
        .send(captureWebhookBody),
      request(h.app)
        .post("/payments/webhook")
        .set("Content-Type", "application/json")
        .set("X-Razorpay-Signature", captureSig)
        .set("X-Razorpay-Event-Id", "evt-dup-cap")
        .send(captureWebhookBody)
    ]);
    expect([wh1.status, wh2.status]).toEqual([200, 200]);
    expect(
      [wh1.body.data.deduplicated, wh2.body.data.deduplicated].sort()
    ).toEqual([false, true]);

    // Check donor & NGO ledger counts AND verify physical blanket stock stayed completely untouched!
    const donorPayments = await request(h.app)
      .get("/payments?mine=true")
      .set("Authorization", `Bearer ${h.tokenFor("donor-1")}`)
      .expect(200);
    expect(donorPayments.body.data.items).toHaveLength(2);

    const analyticsAfter = await request(h.app)
      .get("/analytics/overview")
      .set("Authorization", `Bearer ${h.tokenFor("admin-hope")}`)
      .set("X-Organisation-Id", "org-hope")
      .expect(200);
    expect(analyticsAfter.body.data.counts.payments).toMatchObject({
      succeededCount: 2,
      succeededPaise: 75000
    });
    expect(analyticsAfter.body.data.counts.inventory).toMatchObject({
      available: 12,
      acceptedTotal: 12
    });
    expect(h.repos.inventory.movements).toHaveLength(0);
  });

  it("fails closed when Razorpay credentials are absent or live-mode keys are provided", async () => {
    const prevKeyId = process.env.RAZORPAY_KEY_ID;
    try {
      process.env.RAZORPAY_KEY_ID = "rzp_live_forbidden_key";
      expect(() => loadEnv()).toThrow(/Live-mode Razorpay keys/);
    } finally {
      if (prevKeyId === undefined) delete process.env.RAZORPAY_KEY_ID;
      else process.env.RAZORPAY_KEY_ID = prevKeyId;
    }

    const h = await createHarness({
      razorpay: createFakeRazorpayClient({
        configured: false,
        webhookConfigured: false
      })
    });
    await request(h.app)
      .post("/payments/orders")
      .set("Authorization", `Bearer ${h.tokenFor("donor-1")}`)
      .set("Idempotency-Key", "unconf-ord")
      .send({ organisationId: "org-hope", amount: 10000, currency: "INR" })
      .expect(500);
    await request(h.app)
      .post("/payments/webhook")
      .set("Content-Type", "application/json")
      .set("X-Razorpay-Signature", "abc")
      .set("X-Razorpay-Event-Id", "evt-unconf")
      .send("{}")
      .expect(500);
  });

  it("requires application/json Content-Type on POST /payments/orders and leaves blanket inventory untouched on valid order creation", async () => {
    const h = await createHarness();
    const donorToken = h.tokenFor("donor-json");

    // Plain-text stringified JSON without Content-Type: application/json is rejected (matching missing JSON header bug).
    const plainRes = await request(h.app)
      .post("/payments/orders")
      .set("Authorization", `Bearer ${donorToken}`)
      .set("Idempotency-Key", "plain-order-1")
      .set("Content-Type", "text/plain")
      .send(
        JSON.stringify({
          organisationId: "org-hope",
          amount: 50_000,
          currency: "INR"
        })
      )
      .expect(400);
    expect(plainRes.body.error.code).toBe("VALIDATION_ERROR");

    // Explicit application/json Content-Type parses organisationId string and creates Razorpay Test order once with idempotency.
    const jsonRes = await request(h.app)
      .post("/payments/orders")
      .set("Authorization", `Bearer ${donorToken}`)
      .set("Idempotency-Key", "json-order-1")
      .set("Content-Type", "application/json")
      .send(
        JSON.stringify({
          organisationId: "org-hope",
          amount: 50_000,
          currency: "INR"
        })
      )
      .expect(201);
    expect(jsonRes.body.data.payment.organisationId).toBe("org-hope");
    expect(jsonRes.body.data.payment.amount).toBe(50_000);
    expect(jsonRes.body.data.payment.paymentStatus).toBe("CREATED");

    // Replaying same Idempotency-Key returns the exact same order without duplicate creation.
    const replayRes = await request(h.app)
      .post("/payments/orders")
      .set("Authorization", `Bearer ${donorToken}`)
      .set("Idempotency-Key", "json-order-1")
      .set("Content-Type", "application/json")
      .send(
        JSON.stringify({
          organisationId: "org-hope",
          amount: 50_000,
          currency: "INR"
        })
      )
      .expect(201);
    expect(replayRes.body.data.payment.paymentId).toBe(
      jsonRes.body.data.payment.paymentId
    );
    expect(h.repos.inventory.movements).toHaveLength(0);
  });
});
