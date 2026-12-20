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
  const kid = "donations-test-kid";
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

  const now = "2026-12-18T08:00:00.000Z";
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

  void (async () => {})();

  const seed = async () => {
    await repos.organisations.createApplicationAtomic({
      organisation: {
        organisationId: "org-approved",
        name: "Hope Foundation",
        representative: "Asha Rao",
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
      organisationId: "org-approved",
      decision: "APPROVE",
      reviewerId: "super-1",
      firstAdminMembership: {
        membershipId: "m-admin-1",
        organisationId: "org-approved",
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
        organisationId: "org-pending",
        name: "Pending Trust",
        representative: "Dev Verma",
        contact: { email: "pending@trust.org", phone: "9999900002" },
        address: "Pune",
        evidenceKeys: ["evidence/admin-2/doc.pdf"],
        status: "PENDING_REVIEW",
        createdBy: "admin-2",
        createdAt: now,
        updatedAt: now
      },
      uploadIdsToAttach: [],
      auditEvent: seedAudit
    });

    await repos.centres.create(
      {
        location:{latitude:28.6,longitude:77.2,validationStatus:"PROVIDER_MATCHED" as const,formattedAddress:"Test hub",countryCode:"IN",updatedAt:new Date().toISOString()},
        centreId: "centre-1",
        organisationId: "org-approved",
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
        location:{latitude:28.6,longitude:77.2,validationStatus:"PROVIDER_MATCHED" as const,formattedAddress:"Test hub",countryCode:"IN",updatedAt:new Date().toISOString()},
        centreId: "centre-2",
        organisationId: "org-approved",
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
        location:{latitude:28.6,longitude:77.2,validationStatus:"PROVIDER_MATCHED" as const,formattedAddress:"Test hub",countryCode:"IN",updatedAt:new Date().toISOString()},
        centreId: "centre-inactive",
        organisationId: "org-approved",
        organisationName: "Hope Foundation",
        name: "Closed Annex",
        address: "12 Old Lane",
        city: "Mumbai",
        status: "INACTIVE",
        createdAt: now,
        updatedAt: now
      },
      seedAudit
    );
    await repos.centres.create(
      {
        location:{latitude:28.6,longitude:77.2,validationStatus:"PROVIDER_MATCHED" as const,formattedAddress:"Test hub",countryCode:"IN",updatedAt:new Date().toISOString()},
        centreId: "centre-pending",
        organisationId: "org-pending",
        organisationName: "Pending Trust",
        name: "Unapproved Centre",
        address: "1 Wait Rd",
        city: "Pune",
        status: "ACTIVE",
        createdAt: now,
        updatedAt: now
      },
      seedAudit
    );
  };

  repos.memberships.seed({
    membershipId: "m-cm-1",
    organisationId: "org-approved",
    userId: "cm-1",
    role: "CENTRE_MANAGER",
    scopeType: "CENTRE",
    scopeId: "centre-1",
    status: "ACTIVE",
    createdAt: now,
    updatedAt: now
  });
  repos.memberships.seed({
    membershipId: "m-cm-2",
    organisationId: "org-approved",
    userId: "cm-2",
    role: "CENTRE_MANAGER",
    scopeType: "CENTRE",
    scopeId: "centre-2",
    status: "ACTIVE",
    createdAt: now,
    updatedAt: now
  });
  repos.memberships.seed({
    membershipId: "m-cm-revoked",
    organisationId: "org-approved",
    userId: "cm-revoked",
    role: "CENTRE_MANAGER",
    scopeType: "CENTRE",
    scopeId: "centre-1",
    status: "REVOKED",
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

describe("WarmBridge Phase 5 WB-P5-T01 — Blanket Pledges, Walk-Ins & Inventory Ledger", () => {
  it("validates blanket pledges, enforces idempotency, leaves stock at zero, and enforces donor ownership on view/cancel", async () => {
    const h = createHarness();
    await h.seed();
    const donor1Token = h.tokenFor("donor-1");
    const donor2Token = h.tokenFor("donor-2");
    const adminToken = h.tokenFor("admin-1");

    // Non-blanket category rejected
    const nonBlanket = await request(h.app)
      .post("/donations/pledges")
      .set("Authorization", `Bearer ${donor1Token}`)
      .set("Idempotency-Key", "pledge-invalid-cat")
      .send({
        organisationId: "org-approved",
        centreId: "centre-1",
        category: "jackets",
        origin:{latitude:28.6,longitude:77.2}, pledgedQty: 5
      });
    expect(nonBlanket.status).toBe(400);
    expect(nonBlanket.body.error.code).toBe("VALIDATION_ERROR");

    // Zero or negative quantity rejected
    const badQty = await request(h.app)
      .post("/donations/pledges")
      .set("Authorization", `Bearer ${donor1Token}`)
      .set("Idempotency-Key", "pledge-invalid-qty")
      .send({
        organisationId: "org-approved",
        centreId: "centre-1",
        category: "blankets",
        origin:{latitude:28.6,longitude:77.2}, pledgedQty: 0
      });
    expect(badQty.status).toBe(400);

    // Unapproved organisation and inactive centre rejected
    const unapprovedOrg = await request(h.app)
      .post("/donations/pledges")
      .set("Authorization", `Bearer ${donor1Token}`)
      .set("Idempotency-Key", "pledge-unapproved-org")
      .send({
        organisationId: "org-pending",
        centreId: "centre-pending",
        category: "blankets",
        origin:{latitude:28.6,longitude:77.2}, pledgedQty: 4
      });
    expect(unapprovedOrg.status).toBe(403);

    const inactiveCentre = await request(h.app)
      .post("/donations/pledges")
      .set("Authorization", `Bearer ${donor1Token}`)
      .set("Idempotency-Key", "pledge-inactive-centre")
      .send({
        organisationId: "org-approved",
        centreId: "centre-inactive",
        category: "blankets",
        origin:{latitude:28.6,longitude:77.2}, pledgedQty: 4
      });
    expect(inactiveCentre.status).toBe(409);

    // Restricted fields (e.g. trying to create ACCEPTED status or fake donorId) rejected
    const forgedPledge = await request(h.app)
      .post("/donations/pledges")
      .set("Authorization", `Bearer ${donor1Token}`)
      .set("Idempotency-Key", "pledge-forged")
      .send({
        organisationId: "org-approved",
        centreId: "centre-1",
        category: "blankets",
        origin:{latitude:28.6,longitude:77.2}, pledgedQty: 10,
        status: "ACCEPTED"
      });
    expect(forgedPledge.status).toBe(403);

    // Valid blanket pledge for 10 blankets
    const created = await request(h.app)
      .post("/donations/pledges")
      .set("Authorization", `Bearer ${donor1Token}`)
      .set("Idempotency-Key", "pledge-k1")
      .send({
        organisationId: "org-approved",
        centreId: "centre-1",
        category: "blankets",
        origin:{latitude:28.6,longitude:77.2}, pledgedQty: 10
      });
    expect(created.status).toBe(201);
    const donationId = created.body.data.donation.donationId as string;
    expect(created.body.data.donation.status).toBe("PLEDGED");
    expect(created.body.data.donation.donorId).toBe("donor-1");
    expect(created.body.data.donation.pledgedQty).toBe(10);

    // Idempotency replay returns same donation without creating a second record
    const replay = await request(h.app)
      .post("/donations/pledges")
      .set("Authorization", `Bearer ${donor1Token}`)
      .set("Idempotency-Key", "pledge-k1")
      .send({
        organisationId: "org-approved",
        centreId: "centre-1",
        category: "blankets",
        origin:{latitude:28.6,longitude:77.2}, pledgedQty: 10
      });
    expect(replay.status).toBe(201);
    expect(replay.body.data.donation.donationId).toBe(donationId);
    expect(h.repos.donations.donations.size).toBe(1);

    // Same Idempotency-Key with different payload -> 409 IDEMPOTENCY_CONFLICT
    const conflict = await request(h.app)
      .post("/donations/pledges")
      .set("Authorization", `Bearer ${donor1Token}`)
      .set("Idempotency-Key", "pledge-k1")
      .send({
        organisationId: "org-approved",
        centreId: "centre-1",
        category: "blankets",
        origin:{latitude:28.6,longitude:77.2}, pledgedQty: 12
      });
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe("IDEMPOTENCY_CONFLICT");

    // Creating a pledge must NOT increase available or acceptedTotal stock
    const invRes = await request(h.app)
      .get("/inventory?centreId=centre-1")
      .set("Authorization", `Bearer ${adminToken}`)
      .set("X-Organisation-Id", "org-approved");
    expect(invRes.status).toBe(200);
    expect(invRes.body.data.items[0].available).toBe(0);
    expect(invRes.body.data.items[0].acceptedTotal).toBe(0);
    assertInventoryInvariant(invRes.body.data.items[0]);

    // Other donor cannot inspect or cancel donor-1's pledge
    const otherView = await request(h.app)
      .get(`/donations/${donationId}`)
      .set("Authorization", `Bearer ${donor2Token}`);
    expect(otherView.status).toBe(404);

    const otherCancel = await request(h.app)
      .post(`/donations/${donationId}/cancel`)
      .set("Authorization", `Bearer ${donor2Token}`)
      .set("Idempotency-Key", "cancel-other")
      .send({});
    expect(otherCancel.status).toBe(404);

    // Donor-1 lists own pledges and cancels before receipt
    const myList = await request(h.app)
      .get("/donations?mine=true")
      .set("Authorization", `Bearer ${donor1Token}`);
    expect(myList.status).toBe(200);
    expect(myList.body.data.items).toHaveLength(1);

    const cancelOk = await request(h.app)
      .post(`/donations/${donationId}/cancel`)
      .set("Authorization", `Bearer ${donor1Token}`)
      .set("Idempotency-Key", "cancel-own")
      .send({ reason: "Rescheduling drop-off" });
    expect(cancelOk.status).toBe(200);
    expect(cancelOk.body.data.donation.status).toBe("CLOSED");
    expect(h.repos.inventory.movements).toHaveLength(0);
  });

  it("executes inspect-and-receive reconciliation (10 pledged -> 9 accepted, 1 rejected), prevents duplicate inspection & double counting", async () => {
    const h = createHarness();
    await h.seed();
    const donorToken = h.tokenFor("donor-1");
    const cm1Token = h.tokenFor("cm-1");
    const cm2Token = h.tokenFor("cm-2");
    const cmRevokedToken = h.tokenFor("cm-revoked");
    const adminToken = h.tokenFor("admin-1");

    const pledge = await request(h.app)
      .post("/donations/pledges")
      .set("Authorization", `Bearer ${donorToken}`)
      .set("Idempotency-Key", "p-inspect-1")
      .send({
        organisationId: "org-approved",
        centreId: "centre-1",
        category: "blankets",
        origin:{latitude:28.6,longitude:77.2}, pledgedQty: 10
      });
    expect(pledge.status).toBe(201);
    const donationId = pledge.body.data.donation.donationId as string;

    // Cross-centre manager, NGO_ADMIN (non-CENTRE_MANAGER), and revoked manager rejected
    const crossCentre = await request(h.app)
      .post(`/donations/${donationId}/inspect-and-receive`)
      .set("Authorization", `Bearer ${cm2Token}`)
      .set("X-Organisation-Id", "org-approved")
      .set("Idempotency-Key", "insp-cross")
      .send({ receivedQty: 10, acceptedQty: 9, rejectedQty: 1 });
    expect(crossCentre.status).toBe(403);

    const revoked = await request(h.app)
      .post(`/donations/${donationId}/inspect-and-receive`)
      .set("Authorization", `Bearer ${cmRevokedToken}`)
      .set("X-Organisation-Id", "org-approved")
      .set("Idempotency-Key", "insp-revoked")
      .send({ receivedQty: 10, acceptedQty: 9, rejectedQty: 1 });
    expect(revoked.status).toBe(403);

    const adminNotCentreMgr = await request(h.app)
      .post(`/donations/${donationId}/inspect-and-receive`)
      .set("Authorization", `Bearer ${adminToken}`)
      .set("X-Organisation-Id", "org-approved")
      .set("Idempotency-Key", "insp-admin")
      .send({ receivedQty: 10, acceptedQty: 9, rejectedQty: 1 });
    expect(adminNotCentreMgr.status).toBe(403);

    // Mismatched accepted + rejected != received or negative rejected
    const mismatch = await request(h.app)
      .post(`/donations/${donationId}/inspect-and-receive`)
      .set("Authorization", `Bearer ${cm1Token}`)
      .set("X-Organisation-Id", "org-approved")
      .set("Idempotency-Key", "insp-bad-sum")
      .send({ receivedQty: 10, acceptedQty: 8, rejectedQty: 1 });
    expect(mismatch.status).toBe(400);

    const negative = await request(h.app)
      .post(`/donations/${donationId}/inspect-and-receive`)
      .set("Authorization", `Bearer ${cm1Token}`)
      .set("X-Organisation-Id", "org-approved")
      .set("Idempotency-Key", "insp-neg")
      .send({ receivedQty: 10, acceptedQty: 11, rejectedQty: -1 });
    expect(negative.status).toBe(400);

    // Valid inspection: 10 received -> 9 accepted, 1 rejected
    const inspected = await request(h.app)
      .post(`/donations/${donationId}/inspect-and-receive`)
      .set("Authorization", `Bearer ${cm1Token}`)
      .set("X-Organisation-Id", "org-approved")
      .set("Idempotency-Key", "insp-ok-1")
      .send({
        receivedQty: 10,
        acceptedQty: 9,
        rejectedQty: 1,
        rejectionReason: "1 torn woollen seam"
      });
    expect(inspected.status).toBe(200);
    expect(inspected.body.data.donation.status).toBe("PARTIALLY_ACCEPTED");
    expect(inspected.body.data.balance.available).toBe(9);
    expect(inspected.body.data.balance.acceptedTotal).toBe(9);
    assertInventoryInvariant(inspected.body.data.balance);

    // Exact same Idempotency-Key replays cached response WITHOUT increasing stock
    const replay = await request(h.app)
      .post(`/donations/${donationId}/inspect-and-receive`)
      .set("Authorization", `Bearer ${cm1Token}`)
      .set("X-Organisation-Id", "org-approved")
      .set("Idempotency-Key", "insp-ok-1")
      .send({
        receivedQty: 10,
        acceptedQty: 9,
        rejectedQty: 1,
        rejectionReason: "1 torn woollen seam"
      });
    expect(replay.status).toBe(200);
    expect(replay.body.data.balance.available).toBe(9);

    // Second inspection attempt with DIFFERENT Idempotency-Key fails with 409 CONFLICT
    const duplicate = await request(h.app)
      .post(`/donations/${donationId}/inspect-and-receive`)
      .set("Authorization", `Bearer ${cm1Token}`)
      .set("X-Organisation-Id", "org-approved")
      .set("Idempotency-Key", "insp-ok-2")
      .send({ receivedQty: 10, acceptedQty: 9, rejectedQty: 1 });
    expect(duplicate.status).toBe(409);

    // Verify movement & NGO_ADMIN read-only balance visibility
    const movRes = await request(h.app)
      .get("/inventory/movements?centreId=centre-1")
      .set("Authorization", `Bearer ${adminToken}`)
      .set("X-Organisation-Id", "org-approved");
    expect(movRes.status).toBe(200);
    expect(movRes.body.data.items).toHaveLength(1);
    expect(movRes.body.data.items[0].movementType).toBe("RECEIVE_ACCEPTED");
    expect(movRes.body.data.items[0].quantity).toBe(9);
  });

  it("handles walk-in intake with approved non-PII donorNote, blocks PII & cross-centre access, and rejects concurrent double inspection", async () => {
    const h = createHarness();
    await h.seed();
    const donorToken = h.tokenFor("donor-1");
    const cm1Token = h.tokenFor("cm-1");
    const cm2Token = h.tokenFor("cm-2");

    // PII fields must be rejected on walk-in intake
    const piiAttempt = await request(h.app)
      .post("/centres/centre-1/donations/walk-in")
      .set("Authorization", `Bearer ${cm1Token}`)
      .set("X-Organisation-Id", "org-approved")
      .set("Idempotency-Key", "walkin-pii")
      .send({
        category: "blankets",
        receivedQty: 4,
        acceptedQty: 4,
        rejectedQty: 0,
        donorName: "John Doe"
      });
    expect(piiAttempt.status).toBe(400);

    // Manager for centre-2 cannot record walk-in at centre-1
    const wrongCentre = await request(h.app)
      .post("/centres/centre-1/donations/walk-in")
      .set("Authorization", `Bearer ${cm2Token}`)
      .set("X-Organisation-Id", "org-approved")
      .set("Idempotency-Key", "walkin-wrong-centre")
      .send({
        category: "blankets",
        receivedQty: 4,
        acceptedQty: 4,
        rejectedQty: 0
      });
    expect(wrongCentre.status).toBe(403);

    // Valid walk-in: 4 received, 0 accepted, 4 rejected -> stock remains 0 & zero RECEIVE_ACCEPTED movement
    const allRejected = await request(h.app)
      .post("/centres/centre-1/donations/walk-in")
      .set("Authorization", `Bearer ${cm1Token}`)
      .set("X-Organisation-Id", "org-approved")
      .set("Idempotency-Key", "walkin-rej-only")
      .send({
        category: "blankets",
        receivedQty: 4,
        acceptedQty: 0,
        rejectedQty: 4,
        donorNote: "Damp storage bag"
      });
    expect(allRejected.status).toBe(201);
    expect(allRejected.body.data.donation.status).toBe("REJECTED");
    expect(allRejected.body.data.balance.available).toBe(0);
    expect(h.repos.inventory.movements).toHaveLength(0);

    // Valid walk-in with 6 accepted blankets + idempotent replay
    const walkInOk = await request(h.app)
      .post("/centres/centre-1/donations/walk-in")
      .set("Authorization", `Bearer ${cm1Token}`)
      .set("X-Organisation-Id", "org-approved")
      .set("Idempotency-Key", "walkin-ok-1")
      .send({
        category: "blankets",
        receivedQty: 6,
        acceptedQty: 6,
        rejectedQty: 0,
        donorNote: "Clean sealed carton"
      });
    expect(walkInOk.status).toBe(201);
    expect(walkInOk.body.data.donation.status).toBe("ACCEPTED");
    expect(walkInOk.body.data.balance.available).toBe(6);
    expect(walkInOk.body.data.balance.acceptedTotal).toBe(6);

    const walkInReplay = await request(h.app)
      .post("/centres/centre-1/donations/walk-in")
      .set("Authorization", `Bearer ${cm1Token}`)
      .set("X-Organisation-Id", "org-approved")
      .set("Idempotency-Key", "walkin-ok-1")
      .send({
        category: "blankets",
        receivedQty: 6,
        acceptedQty: 6,
        rejectedQty: 0,
        donorNote: "Clean sealed carton"
      });
    expect(walkInReplay.status).toBe(201);
    expect(h.repos.inventory.movements).toHaveLength(1);

    // Concurrent inspection race on a new pledge: exactly 1 succeeds (200), 1 fails (409)
    const p2 = await request(h.app)
      .post("/donations/pledges")
      .set("Authorization", `Bearer ${donorToken}`)
      .set("Idempotency-Key", "pledge-race")
      .send({
        organisationId: "org-approved",
        centreId: "centre-1",
        category: "blankets",
        origin:{latitude:28.6,longitude:77.2}, pledgedQty: 5
      });
    const d2Id = p2.body.data.donation.donationId as string;

    const [rA, rB] = await Promise.all([
      request(h.app)
        .post(`/donations/${d2Id}/inspect-and-receive`)
        .set("Authorization", `Bearer ${cm1Token}`)
        .set("X-Organisation-Id", "org-approved")
        .set("Idempotency-Key", "race-a")
        .send({ receivedQty: 5, acceptedQty: 5, rejectedQty: 0 }),
      request(h.app)
        .post(`/donations/${d2Id}/inspect-and-receive`)
        .set("Authorization", `Bearer ${cm1Token}`)
        .set("X-Organisation-Id", "org-approved")
        .set("Idempotency-Key", "race-b")
        .send({ receivedQty: 5, acceptedQty: 5, rejectedQty: 0 })
    ]);
    const statuses = [rA.status, rB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    // Total inventory for centre-1 must be 6 + 5 = 11 (never 16!)
    const inv = await request(h.app)
      .get("/inventory")
      .set("Authorization", `Bearer ${cm1Token}`)
      .set("X-Organisation-Id", "org-approved");
    expect(inv.status).toBe(200);
    expect(inv.body.data.items).toHaveLength(1);
    expect(inv.body.data.items[0].available).toBe(11);
    expect(inv.body.data.items[0].acceptedTotal).toBe(11);
    assertInventoryInvariant(inv.body.data.items[0]);

    // CENTRE_MANAGER attempting to query another centre in org is rejected 403
    const otherCentreQuery = await request(h.app)
      .get("/donations?centreId=centre-2")
      .set("Authorization", `Bearer ${cm1Token}`)
      .set("X-Organisation-Id", "org-approved");
    expect(otherCentreQuery.status).toBe(403);
  });

  it("fails closed on donation and inventory routes when DynamoDB persistence is unconfigured", async () => {
    const h = createHarness();
    const donorToken = h.tokenFor("donor-1");
    const unconfiguredApp = createApp({
      env: testEnv,
      auth: {
        verifier: {
          verifyAccessToken: async () => ({
            sub: "donor-1",
            scopes: ["aws.cognito.signin.user.admin"],
            tokenUse: "access",
            clientId: TEST_CLIENT_ID
          })
        },
        profileFetcher: {
          getUserByAccessToken: async () => ({
            sub: "donor-1",
            email: "donor@example.com",
            emailVerified: true,
            name: "Donor"
          })
        }
      }
    });

    const res = await request(unconfiguredApp)
      .post("/donations/pledges")
      .set("Authorization", `Bearer ${donorToken}`)
      .set("Idempotency-Key", "unconfigured-pledge")
      .send({
        organisationId: "org-approved",
        centreId: "centre-1",
        category: "blankets",
        origin:{latitude:28.6,longitude:77.2}, pledgedQty: 5
      });
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe("INTERNAL_ERROR");
  });
});
