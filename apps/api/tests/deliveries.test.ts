import {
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
import {
  AwsCognitoAccessTokenVerifier,
  type CognitoUserAttributes
} from "../src/modules/auth/cognito.js";
import { assertInventoryInvariant } from "../src/modules/donations/inventoryLedger.js";
import { createUnconfiguredStorageAdapter } from "../src/modules/uploads/s3Storage.js";
import { createInMemoryTestRepositories } from "../src/repositories/inMemory.repositories.js";

const TEST_POOL_ID = "ap-south-1_WarmBridge";
const TEST_CLIENT_ID = "warmbridge-web-client";
const TEST_ISSUER = `https://cognito-idp.ap-south-1.amazonaws.com/${TEST_POOL_ID}`;
const TEST_OTP_SECRET = "warmbridge-phase7-test-otp-hmac-secret-32b";

const testEnv: ApiEnv = {
  nodeEnv: "test",
  port: 4000,
  allowedOrigins: ["http://localhost:3000"],
  awsRegion: "ap-south-1",
  cognitoUserPoolId: TEST_POOL_ID,
  cognitoClientId: TEST_CLIENT_ID,
  otpHmacSecret: TEST_OTP_SECRET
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

async function createHarness(options?: { otpSecret?: string | undefined; initialTime?: number }) {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048
  });
  const jwk = publicKey.export({ format: "jwk" }) as {
    kty: string;
    n: string;
    e: string;
  };
  const kid = "delivery-test-kid";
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
    "ngo-admin-1": {
      sub: "ngo-admin-1",
      email: "admin1@hope.org",
      emailVerified: true,
      name: "Hope Admin"
    },
    "centre-mgr-1": {
      sub: "centre-mgr-1",
      email: "cm1@hope.org",
      emailVerified: true,
      name: "Centre Manager 1"
    },
    "centre-mgr-2": {
      sub: "centre-mgr-2",
      email: "cm2@hope.org",
      emailVerified: true,
      name: "Centre Manager 2"
    },
    "shelter-mgr-1": {
      sub: "shelter-mgr-1",
      email: "sm1@hope.org",
      emailVerified: true,
      name: "Shelter Manager 1"
    },
    "shelter-mgr-2": {
      sub: "shelter-mgr-2",
      email: "sm2@hope.org",
      emailVerified: true,
      name: "Shelter Manager 2"
    },
    "vol-1": {
      sub: "vol-1",
      email: "vol1@hope.org",
      emailVerified: true,
      name: "Maya Patel"
    },
    "vol-2": {
      sub: "vol-2",
      email: "vol2@hope.org",
      emailVerified: true,
      name: "Rohan Verma"
    },
    "vol-pending": {
      sub: "vol-pending",
      email: "pending@hope.org",
      emailVerified: true,
      name: "Pending Volunteer"
    },
    "vol-other-org": {
      sub: "vol-other-org",
      email: "other@care.org",
      emailVerified: true,
      name: "Other Org Volunteer"
    }
  };

  const repos = createInMemoryTestRepositories();
  let currentNowMs = options?.initialTime ?? Date.parse("2026-12-18T10:00:00.000Z");

  const harnessEnv: ApiEnv =
    options && "otpSecret" in options
      ? { ...testEnv, otpHmacSecret: options.otpSecret }
      : testEnv;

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

  const app = createApp({
    env: harnessEnv,
    auth: authDeps,
    repositories: repos,
    storage: createUnconfiguredStorageAdapter(),
    inviteHmacSecret: "test-invite-hmac-secret-at-least-32-chars",
    otpHmacSecret:
      options && "otpSecret" in options ? options.otpSecret : TEST_OTP_SECRET,
    now: () => new Date(currentNowMs)
  });

  const ts = "2026-12-18T09:00:00.000Z";
  const seedAudit = {
    eventId: "seed-evt",
    orgScope: "PLATFORM",
    actorId: "super-1",
    action: "SEED",
    entityType: "Organisation",
    entityId: "seed",
    metadata: {},
    requestId: "seed-req",
    createdAt: ts
  };

  await repos.organisations.createApplicationAtomic({
    organisation: {
      organisationId: "org-hope",
      name: "Hope Foundation",
      representative: "Hope Admin",
      contact: { email: "admin1@hope.org", phone: "+919820000001" },
      address: "Mumbai",
      evidenceKeys: ["uploads/ngo-admin-1/doc.pdf"],
      status: "PENDING_REVIEW",
      createdBy: "ngo-admin-1",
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
      membershipId: "m-admin-1",
      organisationId: "org-hope",
      userId: "ngo-admin-1",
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
      organisationId: "org-care",
      name: "Care Relief",
      representative: "Care Admin",
      contact: { email: "care@care.org", phone: "+919820000002" },
      address: "Mumbai",
      evidenceKeys: ["uploads/other/doc.pdf"],
      status: "PENDING_REVIEW",
      createdBy: "care-admin",
      createdAt: ts,
      updatedAt: ts
    },
    uploadIdsToAttach: [],
    auditEvent: seedAudit
  });
  await repos.organisations.reviewApplicationAtomic({
    organisationId: "org-care",
    decision: "APPROVE",
    reviewerId: "super-1",
    firstAdminMembership: {
      membershipId: "m-admin-care",
      organisationId: "org-care",
      userId: "care-admin",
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

  await repos.centres.create(
    {
        location:{latitude:28.6,longitude:77.2,validationStatus:"PROVIDER_MATCHED" as const,formattedAddress:"Test hub",countryCode:"IN",updatedAt:new Date().toISOString()},
      centreId: "centre-1",
      organisationId: "org-hope",
      organisationName: "Hope Foundation",
      name: "Central Collection Centre",
      address: "24 Dadar West",
      city: "Mumbai",
      status: "ACTIVE",
      createdAt: ts,
      updatedAt: ts
    },
    seedAudit
  );
  await repos.centres.create(
    {
        location:{latitude:28.6,longitude:77.2,validationStatus:"PROVIDER_MATCHED" as const,formattedAddress:"Test hub",countryCode:"IN",updatedAt:new Date().toISOString()},
      centreId: "centre-2",
      organisationId: "org-hope",
      organisationName: "Hope Foundation",
      name: "North Collection Centre",
      address: "88 Borivali",
      city: "Mumbai",
      status: "ACTIVE",
      createdAt: ts,
      updatedAt: ts
    },
    seedAudit
  );

  await repos.shelters.create(
    {
      shelterId: "shelter-1",
      organisationId: "org-hope",
      name: "Eastside Warming Hall",
      address: "44 Station Approach",
      city: "Mumbai",
      status: "ACTIVE",
      createdAt: ts,
      updatedAt: ts
    },
    seedAudit
  );
  await repos.shelters.create(
    {
      shelterId: "shelter-2",
      organisationId: "org-hope",
      name: "West Night Shelter",
      address: "12 Link Road",
      city: "Mumbai",
      status: "ACTIVE",
      createdAt: ts,
      updatedAt: ts
    },
    seedAudit
  );

  const memberships = [
    {
      membershipId: "m-cm-1",
      organisationId: "org-hope",
      userId: "centre-mgr-1",
      role: "CENTRE_MANAGER" as const,
      scopeType: "CENTRE" as const,
      scopeId: "centre-1",
      status: "ACTIVE" as const
    },
    {
      membershipId: "m-cm-2",
      organisationId: "org-hope",
      userId: "centre-mgr-2",
      role: "CENTRE_MANAGER" as const,
      scopeType: "CENTRE" as const,
      scopeId: "centre-2",
      status: "ACTIVE" as const
    },
    {
      membershipId: "m-sm-1",
      organisationId: "org-hope",
      userId: "shelter-mgr-1",
      role: "SHELTER_MANAGER" as const,
      scopeType: "SHELTER" as const,
      scopeId: "shelter-1",
      status: "ACTIVE" as const
    },
    {
      membershipId: "m-sm-2",
      organisationId: "org-hope",
      userId: "shelter-mgr-2",
      role: "SHELTER_MANAGER" as const,
      scopeType: "SHELTER" as const,
      scopeId: "shelter-2",
      status: "ACTIVE" as const
    },
    {
      membershipId: "m-vol-1",
      organisationId: "org-hope",
      userId: "vol-1",
      role: "VOLUNTEER" as const,
      scopeType: "ORGANISATION" as const,
      scopeId: "ORGANISATION",
      status: "ACTIVE" as const
    },
    {
      membershipId: "m-vol-2",
      organisationId: "org-hope",
      userId: "vol-2",
      role: "VOLUNTEER" as const,
      scopeType: "ORGANISATION" as const,
      scopeId: "ORGANISATION",
      status: "ACTIVE" as const
    },
    {
      membershipId: "m-vol-pending",
      organisationId: "org-hope",
      userId: "vol-pending",
      role: "VOLUNTEER" as const,
      scopeType: "ORGANISATION" as const,
      scopeId: "ORGANISATION",
      status: "PENDING" as const
    },
    {
      membershipId: "m-vol-other",
      organisationId: "org-care",
      userId: "vol-other-org",
      role: "VOLUNTEER" as const,
      scopeType: "ORGANISATION" as const,
      scopeId: "ORGANISATION",
      status: "ACTIVE" as const
    }
  ];

  for (const m of memberships) {
    repos.memberships.seed({ ...m, createdAt: ts, updatedAt: ts });
  }

  repos.inventory.setBalance({
    organisationId: "org-hope",
    centreId: "centre-1",
    centreName: "Central Collection Centre",
    category: "blankets",
    available: 10,
    reserved: 0,
    inTransit: 0,
    delivered: 0,
    writtenOff: 0,
    acceptedTotal: 10,
    version: 1,
    updatedAt: ts
  });

  function tokenFor(sub: string): string {
    return signJwt({ privateKey, kid, sub });
  }

  async function seedAllocatedTask(quantity = 5): Promise<{
    requestId: string;
    allocationId: string;
    taskId: string;
  }> {
    const reqRes = await request(app)
      .post("/shelter-requests")
      .set("Authorization", `Bearer ${tokenFor("shelter-mgr-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", `req-${Math.random()}`)
      .send({
        shelterId: "shelter-1",
        category: "blankets",
        requestedQty: quantity
      })
      .expect(201);
    const requestId = reqRes.body.data.request.requestId as string;

    await request(app)
      .post(`/shelter-requests/${requestId}/review`)
      .set("Authorization", `Bearer ${tokenFor("ngo-admin-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", `rev-${Math.random()}`)
      .send({ decision: "APPROVE" })
      .expect(200);

    const allocRes = await request(app)
      .post("/allocations")
      .set("Authorization", `Bearer ${tokenFor("ngo-admin-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", `alloc-${Math.random()}`)
      .send({ requestId, centreId: "centre-1", quantity })
      .expect(201);

    return {
      requestId,
      allocationId: allocRes.body.data.allocation.allocationId as string,
      taskId: allocRes.body.data.task.taskId as string
    };
  }

  return {
    app,
    auth: authDeps,
    repos,
    tokenFor,
    seedAllocatedTask,
    advanceMs(ms: number) {
      currentNowMs += ms;
    }
  };
}

describe("WarmBridge Phase 7 WB-P7-T01 — Volunteer Pickups, Handover & OTP Delivery", () => {
  it("enforces volunteer RBAC, atomic concurrent claim racing, 2h pre-handover expiry, safe release, and IN_TRANSIT expiry immunity", async () => {
    const h = await createHarness();
    const { taskId, allocationId } = await h.seedAllocatedTask(5);

    // Unapproved / pending / wrong-org volunteers denied claiming
    await request(h.app)
      .post(`/pickups/${taskId}/claim`)
      .set("Authorization", `Bearer ${h.tokenFor("vol-pending")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "claim-pending")
      .send({origin:{latitude:28.6,longitude:77.2}})
      .expect(403);

    await request(h.app)
      .post(`/pickups/${taskId}/claim`)
      .set("Authorization", `Bearer ${h.tokenFor("vol-other-org")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "claim-wrong-org")
      .send({origin:{latitude:28.6,longitude:77.2}})
      .expect(403);

    // Two volunteers race concurrently to claim the same task
    const [r1, r2] = await Promise.all([
      request(h.app)
        .post(`/pickups/${taskId}/claim`)
        .set("Authorization", `Bearer ${h.tokenFor("vol-1")}`)
        .set("X-Organisation-Id", "org-hope")
        .set("Idempotency-Key", "claim-race-1")
        .send({origin:{latitude:28.6,longitude:77.2}}),
      request(h.app)
        .post(`/pickups/${taskId}/claim`)
        .set("Authorization", `Bearer ${h.tokenFor("vol-2")}`)
        .set("X-Organisation-Id", "org-hope")
        .set("Idempotency-Key", "claim-race-2")
        .send({origin:{latitude:28.6,longitude:77.2}})
    ]);
    expect([r1.status, r2.status].sort((a, b) => a - b)).toEqual([200, 409]);

    const winner = r1.status === 200 ? "vol-1" : "vol-2";
    const loser = winner === "vol-1" ? "vol-2" : "vol-1";

    // Loser cannot inspect or release winner's active claimed task
    await request(h.app)
      .get(`/pickups/${taskId}`)
      .set("Authorization", `Bearer ${h.tokenFor(loser)}`)
      .set("X-Organisation-Id", "org-hope")
      .expect(403);

    await request(h.app)
      .post(`/pickups/${taskId}/release`)
      .set("Authorization", `Bearer ${h.tokenFor(loser)}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "rel-loser")
      .send({})
      .expect(403);

    // Winner releases task -> AVAILABLE without touching reserved inventory (available=5, reserved=5)
    const releaseRes = await request(h.app)
      .post(`/pickups/${taskId}/release`)
      .set("Authorization", `Bearer ${h.tokenFor(winner)}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "rel-winner")
      .send({ reason: "Vehicle delay" })
      .expect(200);
    expect(releaseRes.body.data.task.status).toBe("AVAILABLE");
    expect(releaseRes.body.data.task.volunteerId).toBeUndefined();

    const balAfterRelease = await h.repos.inventory.getBalance(
      "org-hope",
      "centre-1",
      "blankets"
    );
    expect(balAfterRelease).toMatchObject({
      available: 5,
      reserved: 5,
      inTransit: 0,
      delivered: 0,
      acceptedTotal: 10
    });

    // Vol-1 claims; claim expires after 2h before handover
    await request(h.app)
      .post(`/pickups/${taskId}/claim`)
      .set("Authorization", `Bearer ${h.tokenFor("vol-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "claim-v1-a")
      .send({origin:{latitude:28.6,longitude:77.2}})
      .expect(200);

    // Advance 1h 59m: vol-2 cannot reclaim yet
    h.advanceMs(119 * 60 * 1000);
    await request(h.app)
      .post(`/pickups/${taskId}/claim`)
      .set("Authorization", `Bearer ${h.tokenFor("vol-2")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "claim-v2-early")
      .send({origin:{latitude:28.6,longitude:77.2}})
      .expect(409);

    // Advance another 2m (total 2h 01m): claim expired! Handover refused while expired, and vol-2 can reclaim
    h.advanceMs(2 * 60 * 1000);
    await request(h.app)
      .post(`/pickups/${taskId}/confirm-handover`)
      .set("Authorization", `Bearer ${h.tokenFor("centre-mgr-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "ho-expired")
      .send({})
      .expect(409);

    // Expired task appears in vol-2's AVAILABLE feed and can be reclaimed
    const availFeed = await request(h.app)
      .get("/pickups?status=AVAILABLE&lat=28.6&lng=77.2")
      .set("Authorization", `Bearer ${h.tokenFor("vol-2")}`)
      .set("X-Organisation-Id", "org-hope")
      .expect(200);
    expect(
      availFeed.body.data.items.some((t: { taskId: string }) => t.taskId === taskId)
    ).toBe(true);

    const reclaimRes = await request(h.app)
      .post(`/pickups/${taskId}/claim`)
      .set("Authorization", `Bearer ${h.tokenFor("vol-2")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "claim-v2-reclaim")
      .send({origin:{latitude:28.6,longitude:77.2}})
      .expect(200);
    expect(reclaimRes.body.data.task.volunteerId).toBe("vol-2");

    // Wrong centre manager (centre-2) denied handover; assigned centre-1 succeeds
    await request(h.app)
      .post(`/pickups/${taskId}/confirm-handover`)
      .set("Authorization", `Bearer ${h.tokenFor("centre-mgr-2")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "ho-wrong-cm")
      .send({})
      .expect(403);

    // Pre-handover OTP request must fail
    await request(h.app)
      .post(`/deliveries/${taskId}/request-otp`)
      .set("Authorization", `Bearer ${h.tokenFor("vol-2")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "otp-pre-handover")
      .send({})
      .expect(409);

    const hoRes = await request(h.app)
      .post(`/pickups/${taskId}/confirm-handover`)
      .set("Authorization", `Bearer ${h.tokenFor("centre-mgr-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "ho-valid-1")
      .send({ handoverNotes: "Loaded into compact SUV" })
      .expect(200);
    expect(hoRes.body.data.task.status).toBe("IN_TRANSIT");
    expect(hoRes.body.data.task.claimExpiresAt).toBeUndefined();
    expect(hoRes.body.data.balance).toMatchObject({
      available: 5,
      reserved: 0,
      inTransit: 5,
      delivered: 0,
      acceptedTotal: 10
    });
    assertInventoryInvariant(hoRes.body.data.balance);

    // Duplicate handover with new key is rejected; same key replays safely without touching stock
    await request(h.app)
      .post(`/pickups/${taskId}/confirm-handover`)
      .set("Authorization", `Bearer ${h.tokenFor("centre-mgr-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "ho-dup-new-key")
      .send({})
      .expect(409);

    await request(h.app)
      .post(`/pickups/${taskId}/confirm-handover`)
      .set("Authorization", `Bearer ${h.tokenFor("centre-mgr-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "ho-valid-1")
      .send({ handoverNotes: "Loaded into compact SUV" })
      .expect(200);

    // Advance clock 5 hours: IN_TRANSIT NEVER expires, releases, or cancels
    h.advanceMs(5 * 60 * 60 * 1000);
    await request(h.app)
      .post(`/pickups/${taskId}/claim`)
      .set("Authorization", `Bearer ${h.tokenFor("vol-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "claim-after-transit")
      .send({origin:{latitude:28.6,longitude:77.2}})
      .expect(409);
    await request(h.app)
      .post(`/pickups/${taskId}/release`)
      .set("Authorization", `Bearer ${h.tokenFor("vol-2")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "rel-after-transit")
      .send({})
      .expect(409);
    await request(h.app)
      .post(`/allocations/${allocationId}/cancel`)
      .set("Authorization", `Bearer ${h.tokenFor("ngo-admin-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "cancel-after-transit")
      .send({})
      .expect(409);
  });

  it("enforces recipient-owned OTP workflow (volunteer request -> shelter generate/regenerate -> volunteer verify), 10m expiry, RBAC, concurrency & replay safety", async () => {
    const h = await createHarness();
    const { taskId, requestId } = await h.seedAllocatedTask(4);

    await request(h.app)
      .post(`/pickups/${taskId}/claim`)
      .set("Authorization", `Bearer ${h.tokenFor("vol-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "c1")
      .send({origin:{latitude:28.6,longitude:77.2}})
      .expect(200);
    await request(h.app)
      .post(`/pickups/${taskId}/confirm-handover`)
      .set("Authorization", `Bearer ${h.tokenFor("centre-mgr-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "h1")
      .send({})
      .expect(200);

    // Shelter cannot generate OTP before assigned volunteer requests it (409 OTP_NOT_REQUESTED)
    const preReqGen = await request(h.app)
      .post(`/deliveries/${taskId}/generate-otp`)
      .set("Authorization", `Bearer ${h.tokenFor("shelter-mgr-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "gen-before-req")
      .send({})
      .expect(409);
    expect(preReqGen.body.error.code).toBe("OTP_NOT_REQUESTED");

    // Unassigned volunteer and shelter manager cannot request OTP
    await request(h.app)
      .post(`/deliveries/${taskId}/request-otp`)
      .set("Authorization", `Bearer ${h.tokenFor("vol-2")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "req-v2")
      .send({})
      .expect(403);
    await request(h.app)
      .post(`/deliveries/${taskId}/request-otp`)
      .set("Authorization", `Bearer ${h.tokenFor("shelter-mgr-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "req-sm")
      .send({})
      .expect(403);

    // Assigned volunteer requests OTP -> status REQUESTED, NO OTP code or hash returned
    const reqRes = await request(h.app)
      .post(`/deliveries/${taskId}/request-otp`)
      .set("Authorization", `Bearer ${h.tokenFor("vol-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "req-v1")
      .send({})
      .expect(200);
    expect(reqRes.body.data.status).toBe("REQUESTED");
    expect(reqRes.body.data.code).toBeUndefined();
    expect(reqRes.body.data.otpHash).toBeUndefined();

    // Removed volunteer /code route no longer exists (404)
    await request(h.app)
      .post(`/deliveries/${taskId}/code`)
      .set("Authorization", `Bearer ${h.tokenFor("vol-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "legacy-code")
      .send({})
      .expect(404);

    // Assigned volunteer, unassigned volunteer, NGO admin, and wrong shelter manager cannot generate OTP
    await request(h.app)
      .post(`/deliveries/${taskId}/generate-otp`)
      .set("Authorization", `Bearer ${h.tokenFor("vol-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "gen-v1")
      .send({})
      .expect(403);
    await request(h.app)
      .post(`/deliveries/${taskId}/generate-otp`)
      .set("Authorization", `Bearer ${h.tokenFor("shelter-mgr-2")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "gen-wrong-sm")
      .send({})
      .expect(403);
    await request(h.app)
      .post(`/deliveries/${taskId}/generate-otp`)
      .set("Authorization", `Bearer ${h.tokenFor("ngo-admin-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "gen-admin")
      .send({})
      .expect(403);

    // Destination Shelter Manager generates 6-digit OTP; storage holds HMAC hash only
    const otp1Res = await request(h.app)
      .post(`/deliveries/${taskId}/generate-otp`)
      .set("Authorization", `Bearer ${h.tokenFor("shelter-mgr-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "otp-1")
      .send({})
      .expect(200);
    const code1 = otp1Res.body.data.code as string;
    expect(code1).toMatch(/^\d{6}$/);
    expect(otp1Res.body.data.regenerated).toBe(false);

    const storedVerification =
      await h.repos.deliveryVerifications.getByTaskId("org-hope", taskId);
    expect(storedVerification?.status).toBe("ACTIVE");
    expect(storedVerification?.otpHash).toBeDefined();
    expect(storedVerification?.otpHash).not.toContain(code1);

    // Volunteer GET /pickups/:taskId and /deliveries/:taskId/otp-status NEVER expose code or otpHash
    const listRes = await request(h.app)
      .get(`/pickups/${taskId}`)
      .set("Authorization", `Bearer ${h.tokenFor("vol-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .expect(200);
    expect(JSON.stringify(listRes.body)).not.toContain(code1);
    expect(JSON.stringify(listRes.body)).not.toContain("otpHash");

    const volStatusRes = await request(h.app)
      .get(`/deliveries/${taskId}/otp-status`)
      .set("Authorization", `Bearer ${h.tokenFor("vol-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .expect(200);
    expect(volStatusRes.body.data.otpStatus).toBe("ACTIVE");
    expect(volStatusRes.body.data.code).toBeUndefined();
    expect(volStatusRes.body.data.otpHash).toBeUndefined();
    expect(JSON.stringify(volStatusRes.body)).not.toContain(code1);

    // Duplicate volunteer request-otp while ACTIVE & unexpired does NOT overwrite or invalidate code1
    const dupReqRes = await request(h.app)
      .post(`/deliveries/${taskId}/request-otp`)
      .set("Authorization", `Bearer ${h.tokenFor("vol-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "req-v1-dup")
      .send({})
      .expect(200);
    expect(dupReqRes.body.data.status).toBe("ACTIVE");
    const afterDupVerify =
      await h.repos.deliveryVerifications.getByTaskId("org-hope", taskId);
    expect(afterDupVerify?.otpHash).toBe(storedVerification?.otpHash);

    // Calling generate-otp without regenerate=true while unexpired does NOT overwrite code1 (409 OTP_ALREADY_ACTIVE)
    const noRegenRes = await request(h.app)
      .post(`/deliveries/${taskId}/generate-otp`)
      .set("Authorization", `Bearer ${h.tokenFor("shelter-mgr-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "otp-no-regen")
      .send({})
      .expect(409);
    expect(noRegenRes.body.error.code).toBe("OTP_ALREADY_ACTIVE");

    // Regenerate within 30s cooldown rate-limited (429 RATE_LIMITED)
    await request(h.app)
      .post(`/deliveries/${taskId}/generate-otp`)
      .set("Authorization", `Bearer ${h.tokenFor("shelter-mgr-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "otp-spam")
      .send({ regenerate: true })
      .expect(429);

    // Unassigned volunteer and shelter manager cannot verify OTP
    await request(h.app)
      .post(`/deliveries/${taskId}/verify`)
      .set("Authorization", `Bearer ${h.tokenFor("vol-2")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "v-wrong-vol")
      .send({ otp: code1 })
      .expect(403);
    await request(h.app)
      .post(`/deliveries/${taskId}/verify`)
      .set("Authorization", `Bearer ${h.tokenFor("shelter-mgr-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "v-sm-denied")
      .send({ otp: code1 })
      .expect(403);

    // Advance 10m + 1s -> expired (400 OTP_EXPIRED)
    h.advanceMs(10 * 60 * 1000 + 1000);
    const expRes = await request(h.app)
      .post(`/deliveries/${taskId}/verify`)
      .set("Authorization", `Bearer ${h.tokenFor("vol-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "v-expired")
      .send({ otp: code1 })
      .expect(400);
    expect(expRes.body.error.code).toBe("OTP_EXPIRED");

    // Shelter Manager regenerates OTP; old code invalid, new code completes delivery atomically
    const otp2Res = await request(h.app)
      .post(`/deliveries/${taskId}/generate-otp`)
      .set("Authorization", `Bearer ${h.tokenFor("shelter-mgr-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "otp-2")
      .send({ regenerate: true })
      .expect(200);
    const code2 = otp2Res.body.data.code as string;
    expect(otp2Res.body.data.regenerated).toBe(true);

    if (code2 !== code1) {
      const oldRes = await request(h.app)
        .post(`/deliveries/${taskId}/verify`)
        .set("Authorization", `Bearer ${h.tokenFor("vol-1")}`)
        .set("X-Organisation-Id", "org-hope")
        .set("Idempotency-Key", "v-old-code")
        .send({ otp: code1 })
        .expect(400);
      expect(oldRes.body.error.code).toBe("OTP_INVALID");
    }

    // Two concurrent verify calls with distinct keys -> exactly one 200 and one 409; delivered increments once
    const [v1, v2] = await Promise.all([
      request(h.app)
        .post(`/deliveries/${taskId}/verify`)
        .set("Authorization", `Bearer ${h.tokenFor("vol-1")}`)
        .set("X-Organisation-Id", "org-hope")
        .set("Idempotency-Key", "v-race-1")
        .send({ otp: code2 }),
      request(h.app)
        .post(`/deliveries/${taskId}/verify`)
        .set("Authorization", `Bearer ${h.tokenFor("vol-1")}`)
        .set("X-Organisation-Id", "org-hope")
        .set("Idempotency-Key", "v-race-2")
        .send({ otp: code2 })
    ]);
    expect([v1.status, v2.status].sort((a, b) => a - b)).toEqual([200, 409]);

    const winningBody = v1.status === 200 ? v1.body : v2.body;
    const winningKey = v1.status === 200 ? "v-race-1" : "v-race-2";
    expect(winningBody.data.task.status).toBe("DELIVERED");
    expect(winningBody.data.allocation.status).toBe("DELIVERED");
    expect(winningBody.data.request).toMatchObject({
      requestId,
      fulfilledQty: 4,
      status: "FULFILLED"
    });
    expect(winningBody.data.balance).toMatchObject({
      available: 6,
      reserved: 0,
      inTransit: 0,
      delivered: 4,
      acceptedTotal: 10
    });
    assertInventoryInvariant(winningBody.data.balance);

    // Same Idempotency-Key replay returns 200 without double counting
    const replayRes = await request(h.app)
      .post(`/deliveries/${taskId}/verify`)
      .set("Authorization", `Bearer ${h.tokenFor("vol-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", winningKey)
      .send({ otp: code2 })
      .expect(200);
    expect(replayRes.body.data.balance.delivered).toBe(4);

    // Audit trail must never contain raw OTP codes or hashes
    const audits = await h.repos.audits.listByOrgScope("org-hope");
    expect(JSON.stringify(audits)).not.toContain(code1);
    expect(JSON.stringify(audits)).not.toContain(code2);
    expect(JSON.stringify(audits)).not.toContain("otpHash");

    // Delivered task cannot be claimed, handed over, or re-generated again
    await request(h.app)
      .post(`/pickups/${taskId}/claim`)
      .set("Authorization", `Bearer ${h.tokenFor("vol-2")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "reclaim-done")
      .send({origin:{latitude:28.6,longitude:77.2}})
      .expect(409);
    await request(h.app)
      .post(`/pickups/${taskId}/confirm-handover`)
      .set("Authorization", `Bearer ${h.tokenFor("centre-mgr-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "reho-done")
      .send({})
      .expect(409);
    await request(h.app)
      .post(`/deliveries/${taskId}/generate-otp`)
      .set("Authorization", `Bearer ${h.tokenFor("shelter-mgr-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "regen-done")
      .send({ regenerate: true })
      .expect(409);
  });

  it("locks OTP verification after 5 failed attempts and fails closed when OTP_HMAC_SECRET or DynamoDB config is missing", async () => {
    const h = await createHarness();
    const { taskId } = await h.seedAllocatedTask(3);

    await request(h.app)
      .post(`/pickups/${taskId}/claim`)
      .set("Authorization", `Bearer ${h.tokenFor("vol-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "lock-c1")
      .send({origin:{latitude:28.6,longitude:77.2}})
      .expect(200);
    await request(h.app)
      .post(`/pickups/${taskId}/confirm-handover`)
      .set("Authorization", `Bearer ${h.tokenFor("centre-mgr-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "lock-h1")
      .send({})
      .expect(200);
    await request(h.app)
      .post(`/deliveries/${taskId}/request-otp`)
      .set("Authorization", `Bearer ${h.tokenFor("vol-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "lock-req")
      .send({})
      .expect(200);

    const otpRes = await request(h.app)
      .post(`/deliveries/${taskId}/generate-otp`)
      .set("Authorization", `Bearer ${h.tokenFor("shelter-mgr-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "lock-otp")
      .send({})
      .expect(200);
    const validCode = otpRes.body.data.code as string;
    const wrongCode = validCode === "000000" ? "111111" : "000000";

    for (let i = 1; i <= 4; i++) {
      const bad = await request(h.app)
        .post(`/deliveries/${taskId}/verify`)
        .set("Authorization", `Bearer ${h.tokenFor("vol-1")}`)
        .set("X-Organisation-Id", "org-hope")
        .set("Idempotency-Key", `bad-${i}`)
        .send({ otp: wrongCode })
        .expect(400);
      expect(bad.body.error.code).toBe("OTP_INVALID");
    }

    // 5th failed attempt locks verification (429 OTP_LOCKED)
    const lockAttempt = await request(h.app)
      .post(`/deliveries/${taskId}/verify`)
      .set("Authorization", `Bearer ${h.tokenFor("vol-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "bad-5")
      .send({ otp: wrongCode })
      .expect(429);
    expect(lockAttempt.body.error.code).toBe("OTP_LOCKED");

    // Subsequent valid OTP and regenerate attempts remain blocked while locked
    await request(h.app)
      .post(`/deliveries/${taskId}/verify`)
      .set("Authorization", `Bearer ${h.tokenFor("vol-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "valid-after-lock")
      .send({ otp: validCode })
      .expect(429);
    await request(h.app)
      .post(`/deliveries/${taskId}/generate-otp`)
      .set("Authorization", `Bearer ${h.tokenFor("shelter-mgr-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "reissue-after-lock")
      .send({ regenerate: true })
      .expect(429);

    const balUnchanged = await h.repos.inventory.getBalance(
      "org-hope",
      "centre-1",
      "blankets"
    );
    expect(balUnchanged).toMatchObject({
      available: 7,
      reserved: 0,
      inTransit: 3,
      delivered: 0,
      acceptedTotal: 10
    });

    // Missing OTP_HMAC_SECRET fails closed with 500
    const noSecretHarness = await createHarness({ otpSecret: undefined });
    const unconfTask = await noSecretHarness.seedAllocatedTask(2);
    await request(noSecretHarness.app)
      .post(`/pickups/${unconfTask.taskId}/claim`)
      .set("Authorization", `Bearer ${noSecretHarness.tokenFor("vol-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "ns-c")
      .send({origin:{latitude:28.6,longitude:77.2}})
      .expect(200);
    await request(noSecretHarness.app)
      .post(`/pickups/${unconfTask.taskId}/confirm-handover`)
      .set("Authorization", `Bearer ${noSecretHarness.tokenFor("centre-mgr-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "ns-h")
      .send({})
      .expect(200);
    await request(noSecretHarness.app)
      .post(`/deliveries/${unconfTask.taskId}/request-otp`)
      .set("Authorization", `Bearer ${noSecretHarness.tokenFor("vol-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "ns-req")
      .send({})
      .expect(500);
    await request(noSecretHarness.app)
      .post(`/deliveries/${unconfTask.taskId}/generate-otp`)
      .set("Authorization", `Bearer ${noSecretHarness.tokenFor("shelter-mgr-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "ns-gen")
      .send({})
      .expect(500);
    await request(noSecretHarness.app)
      .post(`/deliveries/${unconfTask.taskId}/verify`)
      .set("Authorization", `Bearer ${noSecretHarness.tokenFor("vol-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "ns-ver")
      .send({ otp: "123456" })
      .expect(500);
    await request(noSecretHarness.app).get("/health").expect(200);

    // Unconfigured DynamoDB persistence fails closed
    const unconfiguredApp = createApp({ env: testEnv, auth: h.auth });
    await request(unconfiguredApp)
      .get("/pickups")
      .set("Authorization", `Bearer ${h.tokenFor("vol-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .expect(500);
    await request(unconfiguredApp)
      .post("/deliveries/task-x/request-otp")
      .set("Authorization", `Bearer ${h.tokenFor("vol-1")}`)
      .set("X-Organisation-Id", "org-hope")
      .set("Idempotency-Key", "unconf-otp")
      .send({})
      .expect(500);
    await request(unconfiguredApp).get("/health").expect(200);
  });
});
