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

const testEnv: ApiEnv = {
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

function createHarness() {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048
  });
  const jwk = publicKey.export({ format: "jwk" }) as {
    kty: string;
    n: string;
    e: string;
  };
  const kid = "alloc-test-kid";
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

  const profiles = new Map<string, CognitoUserAttributes>();
  const repos = createInMemoryTestRepositories();
  const app = createApp({
    env: testEnv,
    auth: {
      verifier,
      profileFetcher: {
        getUserByAccessToken: async (token: string) => {
          const payload = JSON.parse(
            Buffer.from(token.split(".")[1]!, "base64url").toString("utf8")
          ) as { sub: string };
          const profile = profiles.get(payload.sub);
          if (!profile) {
            throw new Error("Unknown user");
          }
          return profile;
        }
      }
    },
    repositories: repos,
    storage: createUnconfiguredStorageAdapter()
  });

  const now = "2026-12-18T10:00:00.000Z";
  const seedAudit = {
    eventId: "seed-evt",
    orgScope: "PLATFORM",
    actorId: "super-1",
    action: "SEED",
    entityType: "Seed",
    entityId: "seed",
    metadata: {},
    requestId: "seed-req",
    createdAt: now
  };

  const seed = async () => {
    await repos.organisations.createApplicationAtomic({
      organisation: {
        organisationId: "org-1",
        name: "Hope Foundation",
        representative: "Arjun Mehta",
        contact: { email: "ops@hope.org", phone: "9999900001" },
        address: "Mumbai",
        evidenceKeys: ["evidence/admin-1/doc.pdf"],
        status: "PENDING_REVIEW",
        createdBy: "admin-1",
        createdAt: now,
        updatedAt: now
      },
      uploadIdsToAttach: [],
      auditEvent: seedAudit
    });
    await repos.organisations.reviewApplicationAtomic({
      organisationId: "org-1",
      decision: "APPROVE",
      reviewerId: "super-1",
      firstAdminMembership: {
        membershipId: "m-admin-1",
        organisationId: "org-1",
        userId: "admin-1",
        role: "NGO_ADMIN",
        scopeType: "ORGANISATION",
        scopeId: "ORGANISATION",
        status: "ACTIVE",
        createdAt: now,
        updatedAt: now
      },
      auditEvent: seedAudit,
      nowIso: now
    });

    await repos.organisations.createApplicationAtomic({
      organisation: {
        organisationId: "org-2",
        name: "Other Relief Org",
        representative: "Meera Nair",
        contact: { email: "ops@other.org", phone: "9999900002" },
        address: "Delhi",
        evidenceKeys: ["evidence/admin-2/doc.pdf"],
        status: "PENDING_REVIEW",
        createdBy: "admin-2",
        createdAt: now,
        updatedAt: now
      },
      uploadIdsToAttach: [],
      auditEvent: seedAudit
    });
    await repos.organisations.reviewApplicationAtomic({
      organisationId: "org-2",
      decision: "APPROVE",
      reviewerId: "super-1",
      firstAdminMembership: {
        membershipId: "m-admin-2",
        organisationId: "org-2",
        userId: "admin-2",
        role: "NGO_ADMIN",
        scopeType: "ORGANISATION",
        scopeId: "ORGANISATION",
        status: "ACTIVE",
        createdAt: now,
        updatedAt: now
      },
      auditEvent: seedAudit,
      nowIso: now
    });

    await repos.centres.create(
      {
        centreId: "centre-1",
        organisationId: "org-1",
        organisationName: "Hope Foundation",
        name: "Central Collection Centre",
        address: "140 Oak St",
        city: "Mumbai",
        status: "ACTIVE",
        createdAt: now,
        updatedAt: now
      },
      seedAudit
    );
    await repos.centres.create(
      {
        centreId: "centre-2",
        organisationId: "org-1",
        organisationName: "Hope Foundation",
        name: "North Depot",
        address: "48 River Rd",
        city: "Thane",
        status: "ACTIVE",
        createdAt: now,
        updatedAt: now
      },
      seedAudit
    );
    await repos.centres.create(
      {
        centreId: "centre-other",
        organisationId: "org-2",
        organisationName: "Other Relief Org",
        name: "Delhi Depot",
        address: "10 Ring Rd",
        city: "Delhi",
        status: "ACTIVE",
        createdAt: now,
        updatedAt: now
      },
      seedAudit
    );

    await repos.shelters.create(
      {
        shelterId: "shelter-1",
        organisationId: "org-1",
        name: "Eastside Warming Hall",
        address: "44 Station Approach",
        city: "Mumbai",
        status: "ACTIVE",
        createdAt: now,
        updatedAt: now
      },
      seedAudit
    );
    await repos.shelters.create(
      {
        shelterId: "shelter-2",
        organisationId: "org-1",
        name: "Harborview Night Shelter",
        address: "12 Port Lane",
        city: "Mumbai",
        status: "ACTIVE",
        createdAt: now,
        updatedAt: now
      },
      seedAudit
    );

    // Seed accepted physical blanket inventory directly (matching Phase 5 invariant).
    repos.inventory.setBalance({
      organisationId: "org-1",
      centreId: "centre-1",
      centreName: "Central Collection Centre",
      category: "blankets",
      available: 9,
      reserved: 0,
      inTransit: 0,
      delivered: 0,
      writtenOff: 0,
      acceptedTotal: 9,
      version: 1,
      updatedAt: now
    });
    repos.inventory.setBalance({
      organisationId: "org-1",
      centreId: "centre-2",
      centreName: "North Depot",
      category: "blankets",
      available: 3,
      reserved: 2,
      inTransit: 1,
      delivered: 0,
      writtenOff: 0,
      acceptedTotal: 6,
      version: 1,
      updatedAt: now
    });
    repos.inventory.setBalance({
      organisationId: "org-2",
      centreId: "centre-other",
      centreName: "Delhi Depot",
      category: "blankets",
      available: 50,
      reserved: 0,
      inTransit: 0,
      delivered: 0,
      writtenOff: 0,
      acceptedTotal: 50,
      version: 1,
      updatedAt: now
    });
  };

  repos.memberships.seed({
    membershipId: "m-sm-1",
    organisationId: "org-1",
    userId: "sm-1",
    role: "SHELTER_MANAGER",
    scopeType: "SHELTER",
    scopeId: "shelter-1",
    status: "ACTIVE",
    createdAt: now,
    updatedAt: now
  });
  repos.memberships.seed({
    membershipId: "m-sm-2",
    organisationId: "org-1",
    userId: "sm-2",
    role: "SHELTER_MANAGER",
    scopeType: "SHELTER",
    scopeId: "shelter-2",
    status: "ACTIVE",
    createdAt: now,
    updatedAt: now
  });

  return {
    app,
    repos,
    seed,
    tokenFor: (sub: string) => signJwt({ privateKey, kid, sub })
  };
}

describe("WarmBridge Phase 6 WB-P6-T01 — Shelter Requests & Atomic Stock Allocation", () => {
  it("enforces shelter request auth, cross-shelter/org isolation, invalid transitions, and pre-allocation cancellation", async () => {
    const h = createHarness();
    await h.seed();
    const sm1Token = h.tokenFor("sm-1");
    const sm2Token = h.tokenFor("sm-2");
    const admin1Token = h.tokenFor("admin-1");
    const admin2Token = h.tokenFor("admin-2");

    // Unauthenticated rejected
    const unauth = await request(h.app).post("/shelter-requests").send({
      shelterId: "shelter-1",
      category: "blankets",
      requestedQty: 5
    });
    expect(unauth.status).toBe(401);

    // Invalid quantity and non-blanket category rejected
    const badQty = await request(h.app)
      .post("/shelter-requests")
      .set("Authorization", `Bearer ${sm1Token}`)
      .set("X-Organisation-Id", "org-1")
      .set("Idempotency-Key", "req-bad-qty")
      .send({ shelterId: "shelter-1", category: "blankets", requestedQty: 0 });
    expect(badQty.status).toBe(400);

    const badCategory = await request(h.app)
      .post("/shelter-requests")
      .set("Authorization", `Bearer ${sm1Token}`)
      .set("X-Organisation-Id", "org-1")
      .set("Idempotency-Key", "req-bad-cat")
      .send({ shelterId: "shelter-1", category: "coats", requestedQty: 5 });
    expect(badCategory.status).toBe(400);

    // Cross-shelter attempt by sm-1 targeting shelter-2 denied 403
    const crossShelter = await request(h.app)
      .post("/shelter-requests")
      .set("Authorization", `Bearer ${sm1Token}`)
      .set("X-Organisation-Id", "org-1")
      .set("Idempotency-Key", "req-cross-shelter")
      .send({
        shelterId: "shelter-2",
        category: "blankets",
        requestedQty: 5
      });
    expect(crossShelter.status).toBe(403);

    // Valid shelter request creation + idempotent replay
    const created = await request(h.app)
      .post("/shelter-requests")
      .set("Authorization", `Bearer ${sm1Token}`)
      .set("X-Organisation-Id", "org-1")
      .set("Idempotency-Key", "req-ok-1")
      .send({
        shelterId: "shelter-1",
        category: "blankets",
        requestedQty: 8,
        urgency: "HIGH"
      });
    expect(created.status).toBe(201);
    const reqId = created.body.data.request.requestId as string;
    expect(created.body.data.request.status).toBe("SUBMITTED");
    expect(created.body.data.request.approvedQty).toBe(0);

    const replay = await request(h.app)
      .post("/shelter-requests")
      .set("Authorization", `Bearer ${sm1Token}`)
      .set("X-Organisation-Id", "org-1")
      .set("Idempotency-Key", "req-ok-1")
      .send({
        shelterId: "shelter-1",
        category: "blankets",
        requestedQty: 8,
        urgency: "HIGH"
      });
    expect(replay.status).toBe(201);
    expect(replay.body.data.request.requestId).toBe(reqId);

    // Cross-shelter read and cross-org review denied
    const sm2Detail = await request(h.app)
      .get(`/shelter-requests/${reqId}`)
      .set("Authorization", `Bearer ${sm2Token}`)
      .set("X-Organisation-Id", "org-1");
    expect(sm2Detail.status).toBe(403);

    const smReview = await request(h.app)
      .post(`/shelter-requests/${reqId}/review`)
      .set("Authorization", `Bearer ${sm1Token}`)
      .set("X-Organisation-Id", "org-1")
      .set("Idempotency-Key", "rev-unauth")
      .send({ decision: "APPROVE" });
    expect(smReview.status).toBe(403);

    const crossOrgReview = await request(h.app)
      .post(`/shelter-requests/${reqId}/review`)
      .set("Authorization", `Bearer ${admin2Token}`)
      .set("X-Organisation-Id", "org-2")
      .set("Idempotency-Key", "rev-cross-org")
      .send({ decision: "APPROVE" });
    expect(crossOrgReview.status).toBe(404);

    // Partial approval -> PARTIALLY_APPROVED
    const partial = await request(h.app)
      .post(`/shelter-requests/${reqId}/review`)
      .set("Authorization", `Bearer ${admin1Token}`)
      .set("X-Organisation-Id", "org-1")
      .set("Idempotency-Key", "rev-partial-1")
      .send({
        decision: "PARTIALLY_APPROVE",
        approvedQty: 6,
        reason: "Matching centre stock levels"
      });
    expect(partial.status).toBe(200);
    expect(partial.body.data.request.status).toBe("PARTIALLY_APPROVED");
    expect(partial.body.data.request.approvedQty).toBe(6);

    // Second review on already reviewed request rejected 409
    const doubleReview = await request(h.app)
      .post(`/shelter-requests/${reqId}/review`)
      .set("Authorization", `Bearer ${admin1Token}`)
      .set("X-Organisation-Id", "org-1")
      .set("Idempotency-Key", "rev-double")
      .send({ decision: "APPROVE" });
    expect(doubleReview.status).toBe(409);

    // Cancel unallocated request -> CANCELLED
    const cancelled = await request(h.app)
      .post(`/shelter-requests/${reqId}/cancel`)
      .set("Authorization", `Bearer ${sm1Token}`)
      .set("X-Organisation-Id", "org-1")
      .set("Idempotency-Key", "cancel-unalloc-1")
      .send({ reason: "No longer needed" });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.data.request.status).toBe("CANCELLED");

    // Verify public discovery has zero private shelter data
    const pubCentres = await request(h.app).get("/public/centres");
    expect(pubCentres.status).toBe(200);
    expect(JSON.stringify(pubCentres.body)).not.toContain("shelter-1");
    expect(JSON.stringify(pubCentres.body)).not.toContain("Eastside Warming Hall");
  });

  it("provides read-only deterministic suggestions, executes atomic allocation (available -> reserved) + PickupTask, prevents oversubscription & concurrency races, and enforces pre-handover cancellation", async () => {
    const h = createHarness();
    await h.seed();
    const sm1Token = h.tokenFor("sm-1");
    const admin1Token = h.tokenFor("admin-1");
    const admin2Token = h.tokenFor("admin-2");

    // 1. Create and approve request for 10 blankets
    const created = await request(h.app)
      .post("/shelter-requests")
      .set("Authorization", `Bearer ${sm1Token}`)
      .set("X-Organisation-Id", "org-1")
      .set("Idempotency-Key", "req-alloc-1")
      .send({
        shelterId: "shelter-1",
        category: "blankets",
        requestedQty: 10
      });
    expect(created.status).toBe(201);
    const reqId = created.body.data.request.requestId as string;

    const approved = await request(h.app)
      .post(`/shelter-requests/${reqId}/review`)
      .set("Authorization", `Bearer ${admin1Token}`)
      .set("X-Organisation-Id", "org-1")
      .set("Idempotency-Key", "rev-alloc-1")
      .send({ decision: "APPROVE" });
    expect(approved.status).toBe(200);

    // 2. Read-only suggestions: deterministic ordering (centre-1: 9 avail, centre-2: 3 avail); zero stock reserved yet
    const sugg = await request(h.app)
      .post("/allocations/suggestions")
      .set("Authorization", `Bearer ${admin1Token}`)
      .set("X-Organisation-Id", "org-1")
      .send({ requestId: reqId });
    expect(sugg.status).toBe(200);
    expect(sugg.body.data.remainingQty).toBe(10);
    expect(sugg.body.data.sources).toEqual([
      {
        centreId: "centre-1",
        centreName: "Central Collection Centre",
        available: 9,
        suggestedQty: 9
      },
      {
        centreId: "centre-2",
        centreName: "North Depot",
        available: 3,
        suggestedQty: 1
      }
    ]);
    // Confirm read-only: balances & tasks completely untouched!
    expect((await h.repos.inventory.getBalance("org-1", "centre-1", "blankets"))!.available).toBe(9);
    expect(h.repos.pickupTasks.tasks.size).toBe(0);

    // 3. Cross-org centre allocation or insufficient stock rejected
    const crossOrgCentre = await request(h.app)
      .post("/allocations")
      .set("Authorization", `Bearer ${admin1Token}`)
      .set("X-Organisation-Id", "org-1")
      .set("Idempotency-Key", "alloc-cross-centre")
      .send({ requestId: reqId, centreId: "centre-other", quantity: 5 });
    expect(crossOrgCentre.status).toBe(404);

    const tooMuchStock = await request(h.app)
      .post("/allocations")
      .set("Authorization", `Bearer ${admin1Token}`)
      .set("X-Organisation-Id", "org-1")
      .set("Idempotency-Key", "alloc-insufficient")
      .send({ requestId: reqId, centreId: "centre-2", quantity: 5 });
    expect(tooMuchStock.status).toBe(409);
    expect(tooMuchStock.body.error.code).toBe("STOCK_INSUFFICIENT");

    const crossOrgAdmin = await request(h.app)
      .post("/allocations")
      .set("Authorization", `Bearer ${admin2Token}`)
      .set("X-Organisation-Id", "org-2")
      .set("Idempotency-Key", "alloc-cross-org")
      .send({ requestId: reqId, centreId: "centre-1", quantity: 5 });
    expect(crossOrgAdmin.status).toBe(404);

    // 4. Atomic allocation of 5 blankets from centre-1 -> available 9->4, reserved 0->5, PickupTask AVAILABLE
    const alloc1 = await request(h.app)
      .post("/allocations")
      .set("Authorization", `Bearer ${admin1Token}`)
      .set("X-Organisation-Id", "org-1")
      .set("Idempotency-Key", "alloc-ok-1")
      .send({ requestId: reqId, centreId: "centre-1", quantity: 5 });
    expect(alloc1.status).toBe(201);
    const alloc1Id = alloc1.body.data.allocation.allocationId as string;
    const task1Id = alloc1.body.data.task.taskId as string;
    expect(alloc1.body.data.allocation.status).toBe("RESERVED");
    expect(alloc1.body.data.task.status).toBe("AVAILABLE");
    expect(alloc1.body.data.balance.available).toBe(4);
    expect(alloc1.body.data.balance.reserved).toBe(5);
    expect(alloc1.body.data.request.allocatedQty).toBe(5);
    assertInventoryInvariant(alloc1.body.data.balance);

    // Idempotency replay does not double-reserve
    const allocReplay = await request(h.app)
      .post("/allocations")
      .set("Authorization", `Bearer ${admin1Token}`)
      .set("X-Organisation-Id", "org-1")
      .set("Idempotency-Key", "alloc-ok-1")
      .send({ requestId: reqId, centreId: "centre-1", quantity: 5 });
    expect(allocReplay.status).toBe(201);
    expect(allocReplay.body.data.allocation.allocationId).toBe(alloc1Id);
    expect((await h.repos.inventory.getBalance("org-1", "centre-1", "blankets"))!.available).toBe(4);

    // 5. Concurrent allocation race for 4 remaining blankets at centre-1 (3 blankets requested each -> only 1 succeeds!)
    const [raceA, raceB] = await Promise.all([
      request(h.app)
        .post("/allocations")
        .set("Authorization", `Bearer ${admin1Token}`)
        .set("X-Organisation-Id", "org-1")
        .set("Idempotency-Key", "race-alloc-a")
        .send({ requestId: reqId, centreId: "centre-1", quantity: 3 }),
      request(h.app)
        .post("/allocations")
        .set("Authorization", `Bearer ${admin1Token}`)
        .set("X-Organisation-Id", "org-1")
        .set("Idempotency-Key", "race-alloc-b")
        .send({ requestId: reqId, centreId: "centre-1", quantity: 3 })
    ]);
    const raceStatuses = [raceA.status, raceB.status].sort((a, b) => a - b);
    expect(raceStatuses).toEqual([201, 409]);
    const balAfterRace = (await h.repos.inventory.getBalance("org-1", "centre-1", "blankets"))!;
    expect(balAfterRace.available).toBe(1);
    expect(balAfterRace.reserved).toBe(8);
    assertInventoryInvariant(balAfterRace);

    // 6. Safe pre-handover cancellation restores stock exactly once
    const cancelAlloc1 = await request(h.app)
      .post(`/allocations/${alloc1Id}/cancel`)
      .set("Authorization", `Bearer ${admin1Token}`)
      .set("X-Organisation-Id", "org-1")
      .set("Idempotency-Key", "cancel-alloc-1")
      .send({ reason: "Rescheduling centre dispatch" });
    expect(cancelAlloc1.status).toBe(200);
    expect(cancelAlloc1.body.data.allocation.status).toBe("CANCELLED");
    expect(cancelAlloc1.body.data.task.status).toBe("CANCELLED");
    expect(cancelAlloc1.body.data.balance.available).toBe(6);
    expect(cancelAlloc1.body.data.balance.reserved).toBe(3);
    expect(cancelAlloc1.body.data.request.allocatedQty).toBe(3);
    assertInventoryInvariant(cancelAlloc1.body.data.balance);

    // Duplicate cancel with different key fails 409 and never inflates available
    const dupCancel = await request(h.app)
      .post(`/allocations/${alloc1Id}/cancel`)
      .set("Authorization", `Bearer ${admin1Token}`)
      .set("X-Organisation-Id", "org-1")
      .set("Idempotency-Key", "cancel-alloc-dup")
      .send({});
    expect(dupCancel.status).toBe(409);
    expect((await h.repos.inventory.getBalance("org-1", "centre-1", "blankets"))!.available).toBe(6);

    // 7. Never cancel IN_TRANSIT / PICKUP_IN_PROGRESS stock!
    const winnerAllocId = (
      raceA.status === 201 ? raceA.body : raceB.body
    ).data.allocation.allocationId as string;
    const winnerTaskId = (
      raceA.status === 201 ? raceA.body : raceB.body
    ).data.task.taskId as string;

    const storedAlloc = h.repos.allocations.allocations.get(`org-1#${winnerAllocId}`)!;
    storedAlloc.status = "PICKUP_IN_PROGRESS";
    const storedTask = h.repos.pickupTasks.tasks.get(`org-1#${winnerTaskId}`)!;
    storedTask.status = "IN_TRANSIT";

    const cancelInTransit = await request(h.app)
      .post(`/allocations/${winnerAllocId}/cancel`)
      .set("Authorization", `Bearer ${admin1Token}`)
      .set("X-Organisation-Id", "org-1")
      .set("Idempotency-Key", "cancel-in-transit")
      .send({ reason: "Should be blocked" });
    expect(cancelInTransit.status).toBe(409);
    expect(cancelInTransit.body.error.message).toMatch(/IN_TRANSIT/i);

    // Pickups read-only endpoint exposes created task metadata scoped safely
    const pickupsRes = await request(h.app)
      .get("/pickups")
      .set("Authorization", `Bearer ${admin1Token}`)
      .set("X-Organisation-Id", "org-1");
    expect(pickupsRes.status).toBe(200);
    expect(pickupsRes.body.data.items.some((t: { taskId: string }) => t.taskId === task1Id)).toBe(true);
  });

  it("fails closed when DynamoDB persistence is unconfigured on shelter-requests and allocations", async () => {
    const h = createHarness();
    const token = h.tokenFor("sm-1");
    const unconfiguredApp = createApp({
      env: testEnv,
      auth: {
        verifier: {
          verifyAccessToken: async () => ({
            sub: "sm-1",
            scopes: ["aws.cognito.signin.user.admin"],
            tokenUse: "access",
            clientId: TEST_CLIENT_ID
          })
        },
        profileFetcher: {
          getUserByAccessToken: async () => ({
            sub: "sm-1",
            email: "sm1@hope.org",
            emailVerified: true,
            name: "SM 1"
          })
        }
      }
    });

    const res = await request(unconfiguredApp)
      .post("/shelter-requests")
      .set("Authorization", `Bearer ${token}`)
      .set("X-Organisation-Id", "org-1")
      .set("Idempotency-Key", "unconf-1")
      .send({ shelterId: "shelter-1", category: "blankets", requestedQty: 5 });
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe("INTERNAL_ERROR");
  });
});
