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
import type { AllowedUploadContentType } from "../src/domain/types.js";
import {
  PLATFORM_ORGANISATION_ID,
  PLATFORM_SCOPE_ID
} from "../src/lib/dynamodbKeys.js";
import {
  AwsCognitoAccessTokenVerifier,
  type CognitoUserAttributes
} from "../src/modules/auth/cognito.js";
import { assertInventoryInvariant } from "../src/modules/donations/inventoryLedger.js";
import {
  timingSafeMatchHex,
  type RazorpayClient,
  type RazorpayProviderPayment
} from "../src/modules/payments/razorpayClient.js";
import {
  createUnconfiguredStorageAdapter,
  type ObjectStorageAdapter,
  type VerifiedS3Object
} from "../src/modules/uploads/s3Storage.js";
import { createInMemoryTestRepositories } from "../src/repositories/inMemory.repositories.js";

const TEST_POOL_ID = "ap-south-1_WarmBridgeE2E";
const TEST_CLIENT_ID = "warmbridge-e2e-client";
const TEST_ISSUER = `https://cognito-idp.ap-south-1.amazonaws.com/${TEST_POOL_ID}`;
const TEST_INVITE_SECRET = "warmbridge-e2e-invite-secret-min-32b";
const TEST_OTP_SECRET = "warmbridge-e2e-otp-secret-min-32-chars";
const TEST_RZP_KEY_ID = "rzp_test_warmbridge_e2e";
const TEST_RZP_KEY_SECRET = "warmbridge_e2e_rzp_key_secret_32b";
const TEST_RZP_WEBHOOK_SECRET = "warmbridge_e2e_rzp_webhook_secret_32b";

const baseEnv: ApiEnv = {
  nodeEnv: "test",
  port: 4000,
  allowedOrigins: ["http://localhost:3000"],
  awsRegion: "ap-south-1",
  cognitoUserPoolId: TEST_POOL_ID,
  cognitoClientId: TEST_CLIENT_ID,
  inviteHmacSecret: TEST_INVITE_SECRET,
  otpHmacSecret: TEST_OTP_SECRET,
  razorpayKeyId: TEST_RZP_KEY_ID,
  razorpayKeySecret: TEST_RZP_KEY_SECRET,
  razorpayWebhookSecret: TEST_RZP_WEBHOOK_SECRET
};

function signJwt(params: {
  privateKey: KeyObject;
  kid: string;
  sub: string;
  tokenUse?: "access" | "id";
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
      token_use: params.tokenUse ?? "access",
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

class InMemoryS3Double implements ObjectStorageAdapter {
  private readonly objects = new Map<
    string,
    { contentLength: number; contentType: string; bytes: Uint8Array }
  >();

  isConfigured(): boolean {
    return true;
  }

  putObject(key: string, contentType: string, bytes: Uint8Array): void {
    this.objects.set(key, {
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
      uploadUrl: `https://s3-e2e.example.test/${params.s3Key}`,
      expiresAt: "2026-12-18T12:00:00.000Z"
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
      expiresAt: "2026-12-18T12:00:00.000Z"
    };
  }
}

function createFakeRazorpayDouble(options?: {
  providerOverrides?: Record<string, RazorpayProviderPayment>;
}): RazorpayClient {
  let orderSeq = 0;
  return {
    isCheckoutConfigured: () => true,
    isWebhookConfigured: () => true,
    getPublicKeyId: () => TEST_RZP_KEY_ID,
    async createOrder(input) {
      orderSeq += 1;
      return {
        id: `order_e2e_${orderSeq}`,
        amount: input.amountPaise,
        currency: "INR",
        receipt: input.receipt,
        status: "created"
      };
    },
    async fetchPayment(providerPaymentId) {
      const override = options?.providerOverrides?.[providerPaymentId];
      if (override) return override;
      return {
        id: providerPaymentId,
        order_id: "order_e2e_1",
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
      return timingSafeMatchHex(expected, input.signature);
    },
    verifyWebhookSignature(rawBody, signatureHeader) {
      const expected = createHmac("sha256", TEST_RZP_WEBHOOK_SECRET)
        .update(rawBody)
        .digest("hex");
      return timingSafeMatchHex(expected, signatureHeader);
    }
  };
}

async function createE2EHarness(options?: {
  initialTimeMs?: number;
  storage?: ObjectStorageAdapter;
  razorpay?: RazorpayClient;
  otpSecret?: string | undefined;
}) {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048
  });
  const jwk = publicKey.export({ format: "jwk" }) as {
    kty: string;
    n: string;
    e: string;
  };
  const kid = "wb-e2e-kid";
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
    "super-admin": {
      sub: "super-admin",
      email: "super@warmbridge.org",
      emailVerified: true,
      name: "Platform Reviewer"
    },
    "ngo-founder": {
      sub: "ngo-founder",
      email: "founder@hopewinter.org",
      emailVerified: true,
      name: "Ananya Sen"
    },
    "cm-hope": {
      sub: "cm-hope",
      email: "centre@hopewinter.org",
      emailVerified: true,
      name: "Arjun Mehta"
    },
    "sm-hope": {
      sub: "sm-hope",
      email: "shelter@hopewinter.org",
      emailVerified: true,
      name: "Priya Nair"
    },
    "vol-hope-1": {
      sub: "vol-hope-1",
      email: "vol1@hopewinter.org",
      emailVerified: true,
      name: "Maya Patel"
    },
    "vol-hope-2": {
      sub: "vol-hope-2",
      email: "vol2@hopewinter.org",
      emailVerified: true,
      name: "Rohan Verma"
    },
    "donor-1": {
      sub: "donor-1",
      email: "donor@citizen.in",
      emailVerified: true,
      name: "Kabir Singh"
    },
    "other-ngo-admin": {
      sub: "other-ngo-admin",
      email: "admin@northstar.org",
      emailVerified: true,
      name: "NorthStar Admin"
    }
  };

  let currentNowMs =
    options?.initialTimeMs ?? Date.parse("2026-12-18T10:00:00.000Z");
  const repos = createInMemoryTestRepositories();
  const s3 = options?.storage ?? new InMemoryS3Double();
  const razorpay = options?.razorpay ?? createFakeRazorpayDouble();

  repos.memberships.seed({
    membershipId: "mem-super-admin",
    organisationId: PLATFORM_ORGANISATION_ID,
    userId: "super-admin",
    role: "SUPER_ADMIN",
    scopeType: "PLATFORM",
    scopeId: PLATFORM_SCOPE_ID,
    status: "ACTIVE",
    approvedBy: "bootstrap-cli",
    createdAt: "2026-12-18T08:00:00.000Z",
    updatedAt: "2026-12-18T08:00:00.000Z"
  });

  const env: ApiEnv =
    options && "otpSecret" in options
      ? { ...baseEnv, otpHmacSecret: options.otpSecret }
      : baseEnv;

  const app = createApp({
    env,
    auth: {
      verifier,
      profileFetcher: {
        async getUserByAccessToken(token) {
          const claims = await verifier.verifyAccessToken(token);
          const profile = profiles[claims.sub];
          if (!profile) throw new Error("Unknown synthetic Cognito user");
          return profile;
        }
      }
    },
    repositories: repos,
    storage: s3,
    inviteHmacSecret: TEST_INVITE_SECRET,
    otpHmacSecret:
      options && "otpSecret" in options ? options.otpSecret : TEST_OTP_SECRET,
    razorpay,
    now: () => new Date(currentNowMs)
  });

  const tokens: Record<string, string> = {};
  for (const sub of Object.keys(profiles)) {
    tokens[sub] = signJwt({ privateKey, kid, sub });
  }

  return {
    app,
    repos,
    s3,
    tokens,
    privateKey,
    kid,
    advanceMinutes(mins: number) {
      currentNowMs += mins * 60_000;
    },
    checkoutSig(orderId: string, paymentId: string) {
      return createHmac("sha256", TEST_RZP_KEY_SECRET)
        .update(`${orderId}|${paymentId}`)
        .digest("hex");
    },
    webhookSig(rawBody: string) {
      return createHmac("sha256", TEST_RZP_WEBHOOK_SECRET)
        .update(rawBody)
        .digest("hex");
    }
  };
}

describe("WarmBridge Phase 9 WB-P9-T01 — Cross-Feature End-to-End Integration", () => {
  it("runs complete lifecycle: Auth -> Onboarding -> Invites -> Pledge 10/Accept 9 -> Request 5/Allocate 5 -> Claim/Expire/Handover -> OTP Verify -> Test Payment without mixing stock", async () => {
    const h = await createE2EHarness();
    const s3 = h.s3 as InMemoryS3Double;

    // 1. Auth profile-sync & default donor isolation (no auto-admin privileges)
    const founderSync = await request(h.app)
      .post("/auth/profile-sync")
      .set("Authorization", `Bearer ${h.tokens["ngo-founder"]}`)
      .send({});
    expect(founderSync.status).toBe(200);
    expect(founderSync.body.data.user.emailVerified).toBe(true);

    const founderMembershipsBefore = await request(h.app)
      .get("/me/memberships")
      .set("Authorization", `Bearer ${h.tokens["ngo-founder"]}`);
    expect(founderMembershipsBefore.status).toBe(200);
    expect(founderMembershipsBefore.body.data.items).toHaveLength(0);

    // 2. NGO uploads PDF evidence -> applies -> Super Admin NEEDS_INFO -> resubmit -> APPROVE
    const presign = await request(h.app)
      .post("/uploads/presign")
      .set("Authorization", `Bearer ${h.tokens["ngo-founder"]}`)
      .send({
        purpose: "NGO_EVIDENCE",
        contentType: "application/pdf",
        sizeBytes: 2048
      });
    expect(presign.status).toBe(200);
    const pdfBytes = new Uint8Array(2048);
    pdfBytes.set(Buffer.from("%PDF-1.7\n"), 0);
    s3.putObject(presign.body.data.s3Key, "application/pdf", pdfBytes);

    const orgApply = await request(h.app)
      .post("/organisations/applications")
      .set("Authorization", `Bearer ${h.tokens["ngo-founder"]}`)
      .send({
        name: "Hope Winter Relief Trust",
        registrationType: "SOCIETY",
        registrationNumber: "DL-REG-2026-009",
        representative: "Ananya Sen",
        contact: {
          email: "founder@hopewinter.org",
          phone: "+91-9810011223",
          city: "New Delhi"
        },
        address: "14 Connaught Relief Lane, New Delhi",
        evidenceKeys: [presign.body.data.s3Key]
      });
    expect(orgApply.status).toBe(201);
    const orgId = orgApply.body.data.organisation.organisationId as string;

    // Pending NGO must NOT appear in GET /public/centres
    const pubBeforeApprove = await request(h.app).get("/public/centres");
    expect(pubBeforeApprove.status).toBe(200);
    expect(pubBeforeApprove.body.data.items).toHaveLength(0);

    const needsInfo = await request(h.app)
      .post(`/admin/organisations/${orgId}/review`)
      .set("Authorization", `Bearer ${h.tokens["super-admin"]}`)
      .send({ decision: "NEEDS_INFO", reason: "Confirm Delhi zone address." });
    expect(needsInfo.status).toBe(200);
    expect(needsInfo.body.data.organisation.status).toBe("NEEDS_INFO");

    const resubmit = await request(h.app)
      .post(`/organisations/${orgId}/resubmit`)
      .set("Authorization", `Bearer ${h.tokens["ngo-founder"]}`)
      .send({ address: "14 Connaught Relief Lane, Block B, New Delhi" });
    expect(resubmit.status).toBe(200);
    expect(resubmit.body.data.organisation.status).toBe("PENDING_REVIEW");

    const approveOrg = await request(h.app)
      .post(`/admin/organisations/${orgId}/review`)
      .set("Authorization", `Bearer ${h.tokens["super-admin"]}`)
      .send({ decision: "APPROVE" });
    expect(approveOrg.status).toBe(200);
    expect(approveOrg.body.data.organisation.status).toBe("APPROVED");
    expect(approveOrg.body.data.membership.role).toBe("NGO_ADMIN");
    expect(approveOrg.body.data.membership.status).toBe("ACTIVE");

    // 3. NGO Admin creates Centre + private Shelter & issues 24h scoped invitations
    const createCentre = await request(h.app)
      .post(`/organisations/${orgId}/centres`)
      .set("Authorization", `Bearer ${h.tokens["ngo-founder"]}`)
      .set("X-Organisation-Id", orgId)
      .send({
        name: "North Delhi Blanket Hub",
        address: "42 Kashmiri Gate",
        city: "New Delhi"
      });
    expect(createCentre.status).toBe(201);
    const centreId = createCentre.body.data.centre.centreId as string;
    await h.repos.centres.saveLocation({...createCentre.body.data.centre,location:{latitude:28.6,longitude:77.2,validationStatus:"PROVIDER_MATCHED" as const,formattedAddress:"Test hub",countryCode:"IN",updatedAt:new Date().toISOString()}},createCentre.body.data.centre.updatedAt);

    const createShelter = await request(h.app)
      .post(`/organisations/${orgId}/shelters`)
      .set("Authorization", `Bearer ${h.tokens["ngo-founder"]}`)
      .set("X-Organisation-Id", orgId)
      .send({
        name: "Yamuna Bank Night Shelter",
        address: "Secret Geeta Colony Ward 4",
        city: "New Delhi"
      });
    expect(createShelter.status).toBe(201);
    const shelterId = createShelter.body.data.shelter.shelterId as string;

    // Public directory shows ONLY the active centre, NEVER the private shelter
    const pubCentres = await request(h.app).get("/public/centres?city=Delhi");
    expect(pubCentres.status).toBe(200);
    expect(pubCentres.body.data.items).toHaveLength(1);
    expect(pubCentres.body.data.items[0].centreId).toBe(centreId);
    expect(JSON.stringify(pubCentres.body)).not.toContain("Yamuna Bank");
    expect(JSON.stringify(pubCentres.body)).not.toContain("Geeta Colony");

    const cmInvite = await request(h.app)
      .post("/memberships/invitations")
      .set("Authorization", `Bearer ${h.tokens["ngo-founder"]}`)
      .set("X-Organisation-Id", orgId)
      .send({
        email: "centre@hopewinter.org",
        role: "CENTRE_MANAGER",
        scopeId: centreId
      });
    expect(cmInvite.status).toBe(201);

    const smInvite = await request(h.app)
      .post("/memberships/invitations")
      .set("Authorization", `Bearer ${h.tokens["ngo-founder"]}`)
      .set("X-Organisation-Id", orgId)
      .send({
        email: "shelter@hopewinter.org",
        role: "SHELTER_MANAGER",
        scopeId: shelterId
      });
    expect(smInvite.status).toBe(201);

    // Donor cannot hijack Centre Manager invitation (verified email mismatch -> 403)
    const hijackedInvite = await request(h.app)
      .post("/memberships/invitations/accept")
      .set("Authorization", `Bearer ${h.tokens["donor-1"]}`)
      .send({ token: cmInvite.body.data.inviteToken });
    expect(hijackedInvite.status).toBe(403);

    const cmAccept = await request(h.app)
      .post("/memberships/invitations/accept")
      .set("Authorization", `Bearer ${h.tokens["cm-hope"]}`)
      .send({ token: cmInvite.body.data.inviteToken });
    expect(cmAccept.status).toBe(200);
    expect(cmAccept.body.data.membership.scopeId).toBe(centreId);

    const smAccept = await request(h.app)
      .post("/memberships/invitations/accept")
      .set("Authorization", `Bearer ${h.tokens["sm-hope"]}`)
      .send({ token: smInvite.body.data.inviteToken });
    expect(smAccept.status).toBe(200);
    expect(smAccept.body.data.membership.scopeId).toBe(shelterId);

    // 4. Volunteer applies and is approved by NGO Admin
    const vol1Apply = await request(h.app)
      .post("/volunteer-applications")
      .set("Authorization", `Bearer ${h.tokens["vol-hope-1"]}`)
      .send({
        organisationId: orgId,
        availability: "Evenings & Weekends",
        transport: "Van"
      });
    expect(vol1Apply.status).toBe(201);

    const vol1Approve = await request(h.app)
      .post(
        `/volunteer-applications/${vol1Apply.body.data.application.applicationId}/review`
      )
      .set("Authorization", `Bearer ${h.tokens["ngo-founder"]}`)
      .set("X-Organisation-Id", orgId)
      .send({ decision: "APPROVE" });
    expect(vol1Approve.status).toBe(200);
    expect(vol1Approve.body.data.membership.status).toBe("ACTIVE");

    const vol2Apply = await request(h.app)
      .post("/volunteer-applications")
      .set("Authorization", `Bearer ${h.tokens["vol-hope-2"]}`)
      .send({ organisationId: orgId, availability: "Mornings" });
    expect(vol2Apply.status).toBe(201);
    await request(h.app)
      .post(
        `/volunteer-applications/${vol2Apply.body.data.application.applicationId}/review`
      )
      .set("Authorization", `Bearer ${h.tokens["ngo-founder"]}`)
      .set("X-Organisation-Id", orgId)
      .send({ decision: "APPROVE" });

    // 5. Donor pledges 10 blankets -> stock MUST stay 0 -> Centre accepts 9, rejects 1
    const pledgeRes = await request(h.app)
      .post("/donations/pledges")
      .set("Authorization", `Bearer ${h.tokens["donor-1"]}`)
      .set("Idempotency-Key", "e2e-pledge-10")
      .send({
        organisationId: orgId,
        centreId,
        category: "blankets",
        origin:{latitude:28.6,longitude:77.2}, pledgedQty: 10
      });
    expect(pledgeRes.status).toBe(201);
    const donationId = pledgeRes.body.data.donation.donationId as string;

    const invBeforeInspect = await request(h.app)
      .get("/inventory")
      .set("Authorization", `Bearer ${h.tokens["ngo-founder"]}`)
      .set("X-Organisation-Id", orgId);
    expect(invBeforeInspect.status).toBe(200);
    expect(invBeforeInspect.body.data.items).toHaveLength(1);
    expect(invBeforeInspect.body.data.items[0]).toMatchObject({
      available: 0,
      reserved: 0,
      inTransit: 0,
      delivered: 0,
      writtenOff: 0,
      acceptedTotal: 0
    });

    const inspectPayload = { receivedQty: 10, acceptedQty: 9, rejectedQty: 1 };
    const inspectRes = await request(h.app)
      .post(`/donations/${donationId}/inspect-and-receive`)
      .set("Authorization", `Bearer ${h.tokens["cm-hope"]}`)
      .set("X-Organisation-Id", orgId)
      .set("Idempotency-Key", "e2e-inspect-10")
      .send(inspectPayload);
    expect(inspectRes.status).toBe(200);
    expect(inspectRes.body.data.donation.status).toBe("PARTIALLY_ACCEPTED");
    assertInventoryInvariant(inspectRes.body.data.balance);
    expect(inspectRes.body.data.balance).toMatchObject({
      available: 9,
      reserved: 0,
      inTransit: 0,
      delivered: 0,
      writtenOff: 0,
      acceptedTotal: 9
    });

    // Idempotent replay does NOT double-credit stock
    const inspectReplay = await request(h.app)
      .post(`/donations/${donationId}/inspect-and-receive`)
      .set("Authorization", `Bearer ${h.tokens["cm-hope"]}`)
      .set("X-Organisation-Id", orgId)
      .set("Idempotency-Key", "e2e-inspect-10")
      .send(inspectPayload);
    expect(inspectReplay.status).toBe(200);
    expect(inspectReplay.body.data.balance.available).toBe(9);

    // 6. Shelter requests 5 blankets -> NGO approves -> read-only suggestions -> atomic reserve 5
    const reqCreate = await request(h.app)
      .post("/shelter-requests")
      .set("Authorization", `Bearer ${h.tokens["sm-hope"]}`)
      .set("X-Organisation-Id", orgId)
      .set("Idempotency-Key", "e2e-shelter-req-5")
      .send({
        shelterId,
        category: "blankets",
        requestedQty: 5
      });
    expect(reqCreate.status).toBe(201);
    const requestId = reqCreate.body.data.request.requestId as string;

    const reqReview = await request(h.app)
      .post(`/shelter-requests/${requestId}/review`)
      .set("Authorization", `Bearer ${h.tokens["ngo-founder"]}`)
      .set("X-Organisation-Id", orgId)
      .set("Idempotency-Key", "e2e-req-approve-5")
      .send({ decision: "APPROVE" });
    expect(reqReview.status).toBe(200);
    expect(reqReview.body.data.request.approvedQty).toBe(5);

    const suggestions = await request(h.app)
      .post("/allocations/suggestions")
      .set("Authorization", `Bearer ${h.tokens["ngo-founder"]}`)
      .set("X-Organisation-Id", orgId)
      .send({ requestId });
    expect(suggestions.status).toBe(200);
    expect(suggestions.body.data.sources[0]).toMatchObject({
      centreId,
      available: 9
    });

    const allocate = await request(h.app)
      .post("/allocations")
      .set("Authorization", `Bearer ${h.tokens["ngo-founder"]}`)
      .set("X-Organisation-Id", orgId)
      .set("Idempotency-Key", "e2e-allocate-5")
      .send({ requestId, centreId, quantity: 5 });
    expect(allocate.status).toBe(201);
    const allocationId = allocate.body.data.allocation.allocationId as string;
    const taskId = allocate.body.data.task.taskId as string;
    assertInventoryInvariant(allocate.body.data.balance);
    expect(allocate.body.data.balance).toMatchObject({
      available: 4,
      reserved: 5,
      inTransit: 0,
      delivered: 0,
      acceptedTotal: 9
    });

    // 7. Volunteer 1 claims -> 2h pre-handover expiry (stock stays reserved!) -> Volunteer 2 reclaims -> Handover IN_TRANSIT
    const claim1 = await request(h.app)
      .post(`/pickups/${taskId}/claim`)
      .set("Authorization", `Bearer ${h.tokens["vol-hope-1"]}`)
      .set("X-Organisation-Id", orgId)
      .set("Idempotency-Key", "e2e-claim-v1")
      .send({origin:{latitude:28.6,longitude:77.2}});
    expect(claim1.status).toBe(200);
    expect(claim1.body.data.task.status).toBe("CLAIMED");

    // Advance 125 minutes (> 2 hours before pickup)
    h.advanceMinutes(125);
    const invDuringExpiry = await h.repos.inventory.getBalance(orgId, centreId, "blankets");
    expect(invDuringExpiry!.reserved).toBe(5);
    expect(invDuringExpiry!.available).toBe(4);

    // Volunteer 2 reclaims expired pre-handover task cleanly
    const claim2 = await request(h.app)
      .post(`/pickups/${taskId}/claim`)
      .set("Authorization", `Bearer ${h.tokens["vol-hope-2"]}`)
      .set("X-Organisation-Id", orgId)
      .set("Idempotency-Key", "e2e-claim-v2")
      .send({origin:{latitude:28.6,longitude:77.2}});
    expect(claim2.status).toBe(200);
    expect(claim2.body.data.task.volunteerId).toBe("vol-hope-2");

    const handover = await request(h.app)
      .post(`/pickups/${taskId}/confirm-handover`)
      .set("Authorization", `Bearer ${h.tokens["cm-hope"]}`)
      .set("X-Organisation-Id", orgId)
      .set("Idempotency-Key", "e2e-handover-5")
      .send({});
    expect(handover.status).toBe(200);
    expect(handover.body.data.task.status).toBe("IN_TRANSIT");
    expect(handover.body.data.allocation.status).toBe("PICKUP_IN_PROGRESS");
    assertInventoryInvariant(handover.body.data.balance);
    expect(handover.body.data.balance).toMatchObject({
      available: 4,
      reserved: 0,
      inTransit: 5,
      delivered: 0,
      acceptedTotal: 9
    });

    // Advance 180 minutes while IN_TRANSIT -> NEVER auto-released, cannot release/cancel
    h.advanceMinutes(180);
    const cancelInTransit = await request(h.app)
      .post(`/allocations/${allocationId}/cancel`)
      .set("Authorization", `Bearer ${h.tokens["ngo-founder"]}`)
      .set("X-Organisation-Id", orgId)
      .set("Idempotency-Key", "e2e-cancel-in-transit")
      .send({ reason: "Late cancel" });
    expect(cancelInTransit.status).toBe(409);

    const releaseInTransit = await request(h.app)
      .post(`/pickups/${taskId}/release`)
      .set("Authorization", `Bearer ${h.tokens["vol-hope-2"]}`)
      .set("X-Organisation-Id", orgId)
      .set("Idempotency-Key", "e2e-release-in-transit")
      .send({ reason: "Attempt post-handover release" });
    expect(releaseInTransit.status).toBe(409);

    // 8. Assigned volunteer requests OTP -> Shelter generates 6-digit OTP -> GET never exposes OTP -> Assigned volunteer verifies once
    const otherVolReq = await request(h.app)
      .post(`/deliveries/${taskId}/request-otp`)
      .set("Authorization", `Bearer ${h.tokens["vol-hope-1"]}`)
      .set("X-Organisation-Id", orgId)
      .set("Idempotency-Key", "e2e-req-wrong-vol")
      .send({});
    expect(otherVolReq.status).toBe(403);

    const reqOtp = await request(h.app)
      .post(`/deliveries/${taskId}/request-otp`)
      .set("Authorization", `Bearer ${h.tokens["vol-hope-2"]}`)
      .set("X-Organisation-Id", orgId)
      .set("Idempotency-Key", "e2e-req-v2")
      .send({});
    expect(reqOtp.status).toBe(200);
    expect(reqOtp.body.data.status).toBe("REQUESTED");
    expect(reqOtp.body.data.code).toBeUndefined();

    const genOtp = await request(h.app)
      .post(`/deliveries/${taskId}/generate-otp`)
      .set("Authorization", `Bearer ${h.tokens["sm-hope"]}`)
      .set("X-Organisation-Id", orgId)
      .set("Idempotency-Key", "e2e-gen-sm")
      .send({});
    expect(genOtp.status).toBe(200);
    const otpCode = genOtp.body.data.code as string;
    expect(otpCode).toMatch(/^\d{6}$/);

    const pickupDetail = await request(h.app)
      .get(`/pickups/${taskId}`)
      .set("Authorization", `Bearer ${h.tokens["vol-hope-2"]}`)
      .set("X-Organisation-Id", orgId);
    expect(pickupDetail.status).toBe(200);
    expect(JSON.stringify(pickupDetail.body)).not.toContain(otpCode);

    const verifyDelivery = await request(h.app)
      .post(`/deliveries/${taskId}/verify`)
      .set("Authorization", `Bearer ${h.tokens["vol-hope-2"]}`)
      .set("X-Organisation-Id", orgId)
      .set("Idempotency-Key", "e2e-verify-delivery-1")
      .send({ otp: otpCode });
    expect(verifyDelivery.status).toBe(200);
    expect(verifyDelivery.body.data.task.status).toBe("DELIVERED");
    expect(verifyDelivery.body.data.allocation.status).toBe("DELIVERED");
    expect(verifyDelivery.body.data.request.status).toBe("FULFILLED");
    expect(verifyDelivery.body.data.request.fulfilledQty).toBe(5);
    assertInventoryInvariant(verifyDelivery.body.data.balance);
    expect(verifyDelivery.body.data.balance).toMatchObject({
      available: 4,
      reserved: 0,
      inTransit: 0,
      delivered: 5,
      writtenOff: 0,
      acceptedTotal: 9
    });

    // Replay & new idempotency key never double-count delivered stock
    const duplicateVerify = await request(h.app)
      .post(`/deliveries/${taskId}/verify`)
      .set("Authorization", `Bearer ${h.tokens["vol-hope-2"]}`)
      .set("X-Organisation-Id", orgId)
      .set("Idempotency-Key", "e2e-verify-delivery-2")
      .send({ otp: otpCode });
    expect(duplicateVerify.status).toBe(409);

    // 9. Donor Test Payment ₹500 (50000 paise) + order replay + verify + webhook dedup -> physical stock untouched
    const orderCreate = await request(h.app)
      .post("/payments/orders")
      .set("Authorization", `Bearer ${h.tokens["donor-1"]}`)
      .set("Idempotency-Key", "e2e-pay-order-1")
      .send({ organisationId: orgId, amount: 50_000, currency: "INR" });
    expect(orderCreate.status).toBe(201);
    const providerOrderId = orderCreate.body.data.providerOrder.id as string;
    expect(orderCreate.body.data.providerOrder.keyId).toBe(TEST_RZP_KEY_ID);

    // Idempotency replay preserves exact response incl. keyId
    const orderReplay = await request(h.app)
      .post("/payments/orders")
      .set("Authorization", `Bearer ${h.tokens["donor-1"]}`)
      .set("Idempotency-Key", "e2e-pay-order-1")
      .send({ organisationId: orgId, amount: 50_000, currency: "INR" });
    expect(orderReplay.status).toBe(201);
    expect(orderReplay.body.data.providerOrder.id).toBe(providerOrderId);
    expect(orderReplay.body.data.providerOrder.keyId).toBe(TEST_RZP_KEY_ID);

    const providerPaymentId = "pay_e2e_captured_1";
    const verifyPay = await request(h.app)
      .post("/payments/verify")
      .set("Authorization", `Bearer ${h.tokens["donor-1"]}`)
      .set("Idempotency-Key", "e2e-pay-verify-1")
      .send({
        orderId: providerOrderId,
        paymentId: providerPaymentId,
        signature: h.checkoutSig(providerOrderId, providerPaymentId)
      });
    expect(verifyPay.status).toBe(200);
    expect(verifyPay.body.data.payment.paymentStatus).toBe("SUCCESS");

    const webhookBody = JSON.stringify({
      event: "payment.captured",
      payload: {
        payment: {
          entity: {
            id: providerPaymentId,
            order_id: providerOrderId,
            amount: 50_000,
            currency: "INR",
            status: "captured"
          }
        }
      }
    });
    const wh1 = await request(h.app)
      .post("/payments/webhook")
      .set("Content-Type", "application/json")
      .set("X-Razorpay-Event-Id", "evt_e2e_1")
      .set("X-Razorpay-Signature", h.webhookSig(webhookBody))
      .send(webhookBody);
    expect(wh1.status).toBe(200);

    const whDup = await request(h.app)
      .post("/payments/webhook")
      .set("Content-Type", "application/json")
      .set("X-Razorpay-Event-Id", "evt_e2e_1")
      .set("X-Razorpay-Signature", h.webhookSig(webhookBody))
      .send(webhookBody);
    expect(whDup.status).toBe(200);
    expect(whDup.body.data.deduplicated).toBe(true);

    // 10. Final Analytics, Inventory, Financial Ledger & Audit Logs match exact invariant
    const analytics = await request(h.app)
      .get("/analytics/overview")
      .set("Authorization", `Bearer ${h.tokens["ngo-founder"]}`)
      .set("X-Organisation-Id", orgId);
    expect(analytics.status).toBe(200);
    expect(analytics.body.data.counts.inventory).toMatchObject({
      available: 4,
      reserved: 0,
      inTransit: 0,
      delivered: 5,
      writtenOff: 0,
      acceptedTotal: 9
    });
    expect(analytics.body.data.counts.payments).toMatchObject({
      currency: "INR",
      mode: "RAZORPAY_TEST",
      succeededCount: 1,
      succeededPaise: 50_000
    });

    const orgAudits = await request(h.app)
      .get("/audit-events?limit=50")
      .set("Authorization", `Bearer ${h.tokens["ngo-founder"]}`)
      .set("X-Organisation-Id", orgId);
    expect(orgAudits.status).toBe(200);
    expect(orgAudits.body.data.items.length).toBeGreaterThanOrEqual(8);
    expect(JSON.stringify(orgAudits.body)).not.toContain(otpCode);
  });

  it("enforces cross-tenant denial, membership revocation, last-admin protection, OTP expiry & lockout, and concurrency races", async () => {
    const h = await createE2EHarness();

    // Seed Org A and Org B directly for concurrency & isolation checks
    const ts = "2026-12-18T10:00:00.000Z";
    const seedAudit = {
      eventId: "seed-evt",
      orgScope: "PLATFORM",
      actorId: "super-admin",
      action: "ORG_SEED",
      entityType: "ORGANISATION",
      entityId: "seed",
      metadata: {},
      requestId: "req-seed",
      createdAt: ts
    };
    await h.repos.organisations.createApplicationAtomic({
      organisation: {
        organisationId: "org-a",
        name: "Org A",
        representative: "Founder A",
        contact: { email: "founder@hopewinter.org", phone: "9810011223" },
        address: "Addr A",
        evidenceKeys: [],
        status: "PENDING_REVIEW",
        createdBy: "ngo-founder",
        createdAt: ts,
        updatedAt: ts
      },
      uploadIdsToAttach: [],
      auditEvent: seedAudit
    });
    await h.repos.organisations.reviewApplicationAtomic({
      organisationId: "org-a",
      decision: "APPROVE",
      reviewerId: "super-admin",
      firstAdminMembership: {
        membershipId: "m-admin-a",
        organisationId: "org-a",
        userId: "ngo-founder",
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
    await h.repos.organisations.createApplicationAtomic({
      organisation: {
        organisationId: "org-b",
        name: "Org B",
        representative: "Founder B",
        contact: { email: "admin@northstar.org", phone: "9810011999" },
        address: "Addr B",
        evidenceKeys: [],
        status: "PENDING_REVIEW",
        createdBy: "other-ngo-admin",
        createdAt: ts,
        updatedAt: ts
      },
      uploadIdsToAttach: [],
      auditEvent: seedAudit
    });
    await h.repos.organisations.reviewApplicationAtomic({
      organisationId: "org-b",
      decision: "APPROVE",
      reviewerId: "super-admin",
      firstAdminMembership: {
        membershipId: "m-admin-b",
        organisationId: "org-b",
        userId: "other-ngo-admin",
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

    h.repos.memberships.seed({
      membershipId: "m-cm-a",
      organisationId: "org-a",
      userId: "cm-hope",
      role: "CENTRE_MANAGER",
      scopeType: "CENTRE",
      scopeId: "centre-a",
      status: "ACTIVE",
      createdAt: ts,
      updatedAt: ts
    });
    h.repos.memberships.seed({
      membershipId: "m-sm-a",
      organisationId: "org-a",
      userId: "sm-hope",
      role: "SHELTER_MANAGER",
      scopeType: "SHELTER",
      scopeId: "shelter-a",
      status: "ACTIVE",
      createdAt: ts,
      updatedAt: ts
    });
    h.repos.memberships.seed({
      membershipId: "m-vol-1",
      organisationId: "org-a",
      userId: "vol-hope-1",
      role: "VOLUNTEER",
      scopeType: "ORGANISATION",
      scopeId: "ORGANISATION",
      status: "ACTIVE",
      createdAt: ts,
      updatedAt: ts
    });
    h.repos.memberships.seed({
      membershipId: "m-vol-2",
      organisationId: "org-a",
      userId: "vol-hope-2",
      role: "VOLUNTEER",
      scopeType: "ORGANISATION",
      scopeId: "ORGANISATION",
      status: "ACTIVE",
      createdAt: ts,
      updatedAt: ts
    });

    await h.repos.centres.create(
      {
        location:{latitude:28.6,longitude:77.2,validationStatus:"PROVIDER_MATCHED" as const,formattedAddress:"Test hub",countryCode:"IN",updatedAt:new Date().toISOString()},
        centreId: "centre-a",
        organisationId: "org-a",
        organisationName: "Org A",
        name: "Centre A",
        address: "10 Road A",
        city: "Delhi",
        status: "ACTIVE",
        createdAt: ts,
        updatedAt: ts
      },
      {
        eventId: "seed-ca",
        orgScope: "org-a",
        actorId: "ngo-founder",
        action: "CENTRE_CREATE",
        entityType: "CENTRE",
        entityId: "centre-a",
        metadata: {},
        requestId: "req-seed",
        createdAt: ts
      }
    );
    await h.repos.shelters.create(
      {
        shelterId: "shelter-a",
        organisationId: "org-a",
        name: "Shelter A",
        address: "Secret A",
        city: "Delhi",
        status: "ACTIVE",
        createdAt: ts,
        updatedAt: ts
      },
      {
        eventId: "seed-sa",
        orgScope: "org-a",
        actorId: "ngo-founder",
        action: "SHELTER_CREATE",
        entityType: "SHELTER",
        entityId: "shelter-a",
        metadata: {},
        requestId: "req-seed",
        createdAt: ts
      }
    );

    // Cross-org access denied cleanly (403)
    const crossOrgAnalytics = await request(h.app)
      .get("/analytics/overview")
      .set("Authorization", `Bearer ${h.tokens["other-ngo-admin"]}`)
      .set("X-Organisation-Id", "org-a");
    expect(crossOrgAnalytics.status).toBe(403);

    // Last-active NGO_ADMIN self-revocation denied
    const selfRevoke = await request(h.app)
      .post("/memberships/m-admin-a/status")
      .set("Authorization", `Bearer ${h.tokens["ngo-founder"]}`)
      .set("X-Organisation-Id", "org-a")
      .send({ status: "REVOKED", reason: "Attempt lock-out" });
    expect([400, 403, 409]).toContain(selfRevoke.status);

    // Walk-in intake -> Shelter request -> Concurrent allocation race for 4 available blankets
    const walkIn = await request(h.app)
      .post("/centres/centre-a/donations/walk-in")
      .set("Authorization", `Bearer ${h.tokens["cm-hope"]}`)
      .set("X-Organisation-Id", "org-a")
      .set("Idempotency-Key", "race-walkin")
      .send({
        category: "blankets",
        receivedQty: 4,
        acceptedQty: 4,
        rejectedQty: 0,
        donorNote: "Anonymous walk-in"
      });
    expect(walkIn.status).toBe(201);

    const sReq = await request(h.app)
      .post("/shelter-requests")
      .set("Authorization", `Bearer ${h.tokens["sm-hope"]}`)
      .set("X-Organisation-Id", "org-a")
      .set("Idempotency-Key", "race-sreq")
      .send({ shelterId: "shelter-a", category: "blankets", requestedQty: 6 });
    expect(sReq.status).toBe(201);
    const reqId = sReq.body.data.request.requestId as string;

    await request(h.app)
      .post(`/shelter-requests/${reqId}/review`)
      .set("Authorization", `Bearer ${h.tokens["ngo-founder"]}`)
      .set("X-Organisation-Id", "org-a")
      .set("Idempotency-Key", "race-review")
      .send({ decision: "APPROVE" });

    // Parallel allocation race: two concurrent reserves of 4 each from 4 available -> exactly [201, 409]
    const [allocA, allocB] = await Promise.all([
      request(h.app)
        .post("/allocations")
        .set("Authorization", `Bearer ${h.tokens["ngo-founder"]}`)
        .set("X-Organisation-Id", "org-a")
        .set("Idempotency-Key", "race-alloc-1")
        .send({ requestId: reqId, centreId: "centre-a", quantity: 4 }),
      request(h.app)
        .post("/allocations")
        .set("Authorization", `Bearer ${h.tokens["ngo-founder"]}`)
        .set("X-Organisation-Id", "org-a")
        .set("Idempotency-Key", "race-alloc-2")
        .send({ requestId: reqId, centreId: "centre-a", quantity: 4 })
    ]);
    const allocStatuses = [allocA.status, allocB.status].sort((x, y) => x - y);
    expect(allocStatuses).toEqual([201, 409]);

    const winnerAlloc = allocA.status === 201 ? allocA : allocB;
    const taskId = winnerAlloc.body.data.task.taskId as string;

    // Parallel volunteer claim race -> exactly [200, 409]
    const [c1, c2] = await Promise.all([
      request(h.app)
        .post(`/pickups/${taskId}/claim`)
        .set("Authorization", `Bearer ${h.tokens["vol-hope-1"]}`)
        .set("X-Organisation-Id", "org-a")
        .set("Idempotency-Key", "race-claim-1")
        .send({origin:{latitude:28.6,longitude:77.2}}),
      request(h.app)
        .post(`/pickups/${taskId}/claim`)
        .set("Authorization", `Bearer ${h.tokens["vol-hope-2"]}`)
        .set("X-Organisation-Id", "org-a")
        .set("Idempotency-Key", "race-claim-2")
        .send({origin:{latitude:28.6,longitude:77.2}})
    ]);
    expect([c1.status, c2.status].sort((x, y) => x - y)).toEqual([200, 409]);
    const winningVolId =
      c1.status === 200
        ? (c1.body.data.task.volunteerId as string)
        : (c2.body.data.task.volunteerId as string);
    const losingVolId = winningVolId === "vol-hope-1" ? "vol-hope-2" : "vol-hope-1";

    // Revoking losing volunteer immediately blocks their access
    const revokeRes = await request(h.app)
      .post(
        `/memberships/${losingVolId === "vol-hope-1" ? "m-vol-1" : "m-vol-2"}/status`
      )
      .set("Authorization", `Bearer ${h.tokens["ngo-founder"]}`)
      .set("X-Organisation-Id", "org-a")
      .send({ status: "REVOKED", reason: "Inactive volunteer" });
    expect(revokeRes.status).toBe(200);

    const revokedPickupList = await request(h.app)
      .get("/pickups")
      .set("Authorization", `Bearer ${h.tokens[losingVolId]}`)
      .set("X-Organisation-Id", "org-a");
    expect(revokedPickupList.status).toBe(403);

    // Handover -> OTP expiry -> new OTP -> 5 failed attempts lockout
    const ho = await request(h.app)
      .post(`/pickups/${taskId}/confirm-handover`)
      .set("Authorization", `Bearer ${h.tokens["cm-hope"]}`)
      .set("X-Organisation-Id", "org-a")
      .set("Idempotency-Key", "race-ho")
      .send({});
    expect(ho.status).toBe(200);

    const otpReqRes = await request(h.app)
      .post(`/deliveries/${taskId}/request-otp`)
      .set("Authorization", `Bearer ${h.tokens[winningVolId]}`)
      .set("X-Organisation-Id", "org-a")
      .set("Idempotency-Key", "race-otp-req-1")
      .send({});
    expect(otpReqRes.status).toBe(200);

    const otp1Res = await request(h.app)
      .post(`/deliveries/${taskId}/generate-otp`)
      .set("Authorization", `Bearer ${h.tokens["sm-hope"]}`)
      .set("X-Organisation-Id", "org-a")
      .set("Idempotency-Key", "race-otp-1")
      .send({});
    expect(otp1Res.status).toBe(200);
    const expiredOtp = otp1Res.body.data.code as string;

    // Advance 11 minutes -> OTP expires cleanly
    h.advanceMinutes(11);
    const expiredVerify = await request(h.app)
      .post(`/deliveries/${taskId}/verify`)
      .set("Authorization", `Bearer ${h.tokens[winningVolId]}`)
      .set("X-Organisation-Id", "org-a")
      .set("Idempotency-Key", "race-otp-exp")
      .send({ otp: expiredOtp });
    expect(expiredVerify.status).toBe(400);
    expect(expiredVerify.body.error.code).toBe("OTP_EXPIRED");

    // Reissue valid OTP -> fail 5 wrong guesses -> locked on 5th -> even correct OTP fails (429 OTP_LOCKED)
    const otp2Res = await request(h.app)
      .post(`/deliveries/${taskId}/generate-otp`)
      .set("Authorization", `Bearer ${h.tokens["sm-hope"]}`)
      .set("X-Organisation-Id", "org-a")
      .set("Idempotency-Key", "race-otp-2")
      .send({ regenerate: true });
    expect(otp2Res.status).toBe(200);
    const realOtp2 = otp2Res.body.data.code as string;
    const wrongOtp = realOtp2 === "000000" ? "999999" : "000000";

    for (let i = 1; i <= 5; i += 1) {
      const attempt = await request(h.app)
        .post(`/deliveries/${taskId}/verify`)
        .set("Authorization", `Bearer ${h.tokens[winningVolId]}`)
        .set("X-Organisation-Id", "org-a")
        .set("Idempotency-Key", `race-wrong-${i}`)
        .send({ otp: wrongOtp });
      expect(attempt.status).toBe(i === 5 ? 429 : 400);
    }

    const afterLockout = await request(h.app)
      .post(`/deliveries/${taskId}/verify`)
      .set("Authorization", `Bearer ${h.tokens[winningVolId]}`)
      .set("X-Organisation-Id", "org-a")
      .set("Idempotency-Key", "race-after-lock")
      .send({ otp: realOtp2 });
    expect(afterLockout.status).toBe(429);
    expect(afterLockout.body.error.code).toBe("OTP_LOCKED");

    const bal = await h.repos.inventory.getBalance("org-a", "centre-a", "blankets");
    assertInventoryInvariant(bal!);
    expect(bal!.delivered).toBe(0);
    expect(bal!.inTransit).toBe(4);
  });

  it("fails closed when DynamoDB, S3, OTP HMAC, or Razorpay runtime configuration is absent", async () => {
    const unconfiguredApp = createApp({
      env: {
        nodeEnv: "production",
        port: 4000,
        awsRegion: "ap-south-1",
        allowedOrigins: ["https://warmbridge-weld.vercel.app"]
      }
    });

    const health = await request(unconfiguredApp).get("/health");
    expect(health.status).toBe(200);
    expect(health.body.data.status).toBe("ok");

    const pubCentres = await request(unconfiguredApp).get("/public/centres");
    expect(pubCentres.status).toBe(500);
    expect(pubCentres.body.error.code).toBe("INTERNAL_ERROR");

    const webhook = await request(unconfiguredApp)
      .post("/payments/webhook")
      .set("Content-Type", "application/json")
      .set("X-Razorpay-Event-Id", "evt_unconf")
      .set("X-Razorpay-Signature", "0000")
      .send("{}");
    expect(webhook.status).toBe(500);

    // Unconfigured S3 upload presign fails closed even with valid auth
    const h = await createE2EHarness({
      storage: createUnconfiguredStorageAdapter(),
      otpSecret: undefined
    });
    const presignFail = await request(h.app)
      .post("/uploads/presign")
      .set("Authorization", `Bearer ${h.tokens["ngo-founder"]}`)
      .send({
        purpose: "NGO_EVIDENCE",
        contentType: "application/pdf",
        sizeBytes: 1024
      });
    expect(presignFail.status).toBe(500);
    expect(presignFail.body.error.code).toBe("INTERNAL_ERROR");
  });
});
