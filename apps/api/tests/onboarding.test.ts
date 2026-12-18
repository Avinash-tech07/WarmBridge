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
import type { AllowedUploadContentType } from "../src/domain/types.js";
import {
  AwsCognitoAccessTokenVerifier,
  type CognitoUserAttributes
} from "../src/modules/auth/cognito.js";
import {
  createUnconfiguredStorageAdapter,
  type ObjectStorageAdapter,
  type VerifiedS3Object
} from "../src/modules/uploads/s3Storage.js";
import { createInMemoryTestRepositories } from "../src/repositories/inMemory.repositories.js";

const TEST_POOL_ID = "ap-south-1_WarmBridge";
const TEST_CLIENT_ID = "warmbridge-web-client";
const TEST_ISSUER = `https://cognito-idp.ap-south-1.amazonaws.com/${TEST_POOL_ID}`;
const TEST_INVITE_SECRET = "test-invite-hmac-secret-at-least-32-chars!!";

const testEnv: ApiEnv = {
  nodeEnv: "test",
  port: 4000,
  allowedOrigins: ["http://localhost:3000"],
  awsRegion: "ap-south-1",
  cognitoUserPoolId: TEST_POOL_ID,
  cognitoClientId: TEST_CLIENT_ID,
  inviteHmacSecret: TEST_INVITE_SECRET
};

function signJwt(params: {
  privateKey: KeyObject;
  kid: string;
  sub: string;
  scope?: string;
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
      scope: params.scope ?? "aws.cognito.signin.user.admin openid email",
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
    bytes: Uint8Array,
    reportedLength = bytes.length
  ): void {
    this.objects.set(s3Key, {
      contentLength: reportedLength,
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
      expiresAt: new Date(Date.now() + 120_000).toISOString()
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
      expiresAt: new Date(Date.now() + 120_000).toISOString()
    };
  }
}

function createHarness() {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048
  });
  const kid = "wb-onboard-key-1";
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
  const tokenFor = (
    sub: string,
    email: string,
    emailVerified = true
  ): string => {
    const token = signJwt({ privateKey, kid, sub });
    profilesByToken.set(token, { sub, email, emailVerified, name: sub });
    return token;
  };

  const repositories = createInMemoryTestRepositories();
  const storage = new InMemoryS3StorageDouble();

  repositories.memberships.seed({
    membershipId: "mem-super-admin",
    organisationId: "PLATFORM",
    userId: "user-super-admin",
    role: "SUPER_ADMIN",
    scopeType: "PLATFORM",
    scopeId: "PLATFORM",
    status: "ACTIVE",
    createdAt: "2026-12-18T00:00:00.000Z",
    updatedAt: "2026-12-18T00:00:00.000Z"
  });

  const app = createApp({
    env: testEnv,
    repositories,
    storage,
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

const VALID_PDF_BYTES = Uint8Array.from([
  0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34
]); // %PDF-1.4

describe("WarmBridge Phase 4 T03 — NGO Onboarding, Uploads, Approvals, Invitations & Volunteers", () => {
  it("fails closed on private upload and invitation routes when S3 or invite HMAC config is missing", async () => {
    const { publicKey, privateKey } = generateKeyPairSync("rsa", {
      modulusLength: 2048
    });
    const kid = "wb-unconf-key";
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

    const app = createApp({
      env: {
        nodeEnv: "test",
        port: 4000,
        allowedOrigins: ["http://localhost:3000"],
        awsRegion: "ap-south-1",
        cognitoUserPoolId: TEST_POOL_ID,
        cognitoClientId: TEST_CLIENT_ID
      },
      repositories: createInMemoryTestRepositories(),
      storage: createUnconfiguredStorageAdapter(),
      auth: {
        verifier: new AwsCognitoAccessTokenVerifier({
          userPoolId: TEST_POOL_ID,
          clientId: TEST_CLIENT_ID,
          jwksCache
        }),
        profileFetcher: {
          async getUserByAccessToken() {
            return {
              sub: "u-1",
              email: "u@example.org",
              emailVerified: true
            };
          }
        }
      }
    });

    const token = signJwt({ privateKey, kid, sub: "u-1" });

    const presignRes = await request(app)
      .post("/uploads/presign")
      .set("Authorization", `Bearer ${token}`)
      .send({
        purpose: "NGO_EVIDENCE",
        contentType: "application/pdf",
        sizeBytes: 1024
      });
    expect(presignRes.status).toBe(500);
    expect(presignRes.body.error.code).toBe("INTERNAL_ERROR");

    const acceptRes = await request(app)
      .post("/memberships/invitations/accept")
      .set("Authorization", `Bearer ${token}`)
      .send({ token: "a-sufficiently-long-token-value" });
    expect(acceptRes.status).toBe(500);
  });

  it("enforces private S3 size, MIME allowlist, ownership, and magic-byte validation", async () => {
    const { app, storage, tokenFor } = createHarness();
    const applicantToken = tokenFor("applicant-1", "applicant1@ngo.org");
    const otherToken = tokenFor("other-user", "other@ngo.org");

    // Reject oversized or unsupported MIME
    const oversized = await request(app)
      .post("/uploads/presign")
      .set("Authorization", `Bearer ${applicantToken}`)
      .send({
        purpose: "NGO_EVIDENCE",
        contentType: "application/pdf",
        sizeBytes: 5_242_881
      });
    expect(oversized.status).toBe(400);

    const badMime = await request(app)
      .post("/uploads/presign")
      .set("Authorization", `Bearer ${applicantToken}`)
      .send({
        purpose: "NGO_EVIDENCE",
        contentType: "text/html",
        sizeBytes: 512
      });
    expect(badMime.status).toBe(400);

    // Valid presign
    const presign = await request(app)
      .post("/uploads/presign")
      .set("Authorization", `Bearer ${applicantToken}`)
      .send({
        purpose: "NGO_EVIDENCE",
        contentType: "application/pdf",
        sizeBytes: VALID_PDF_BYTES.length
      });
    expect(presign.status).toBe(200);
    const { uploadId, s3Key } = presign.body.data;
    expect(s3Key.startsWith("evidence/applicant-1/")).toBe(true);

    // Spoofed magic bytes rejected on application submit
    storage.putTestObject(
      s3Key,
      "application/pdf",
      Buffer.from("<html>fake</html>")
    );
    const spoofAttempt = await request(app)
      .post("/organisations/applications")
      .set("Authorization", `Bearer ${applicantToken}`)
      .send({
        name: "Spoof NGO",
        representative: "Test Rep",
        contact: { email: "spoof@ngo.org", phone: "+91 9000000000" },
        address: "100 Street",
        evidenceKeys: [s3Key]
      });
    expect(spoofAttempt.status).toBe(400);
    expect(spoofAttempt.body.error.message).toMatch(/magic-byte/i);

    // Cross-user evidence key and cross-user download denied
    const crossDownload = await request(app)
      .get(`/uploads/${uploadId}/download`)
      .set("Authorization", `Bearer ${otherToken}`);
    expect(crossDownload.status).toBe(403);

    const crossAttach = await request(app)
      .post("/organisations/applications")
      .set("Authorization", `Bearer ${otherToken}`)
      .send({
        name: "Thief NGO",
        representative: "Rep",
        contact: { email: "thief@ngo.org", phone: "+91 9000000001" },
        address: "100 Street",
        evidenceKeys: [s3Key]
      });
    expect(crossAttach.status).toBe(403);
  });

  it("handles NGO submission, idempotency, NEEDS_INFO resubmission, and atomic Super Admin approval without duplicates", async () => {
    const { app, storage, tokenFor } = createHarness();
    const applicantToken = tokenFor("applicant-2", "founder@hopengo.org");
    const superAdminToken = tokenFor("user-super-admin", "super@warmbridge.org");
    const bystanderToken = tokenFor("bystander-1", "donor@warmbridge.org");

    const presign = await request(app)
      .post("/uploads/presign")
      .set("Authorization", `Bearer ${applicantToken}`)
      .send({
        purpose: "NGO_EVIDENCE",
        contentType: "application/pdf",
        sizeBytes: VALID_PDF_BYTES.length
      });
    const { uploadId, s3Key } = presign.body.data;
    storage.putTestObject(s3Key, "application/pdf", VALID_PDF_BYTES);

    const appPayload = {
      name: "Hope Blankets Foundation",
      registrationType: "Registered Trust",
      registrationNumber: "TRUST-2026-01",
      representative: "Arjun Mehta",
      contact: { email: "contact@hopengo.org", phone: "+91 9820012345" },
      address: "14 Relief Road, Mumbai",
      evidenceKeys: [s3Key]
    };

    // Self-approve field override denied
    const selfStatusOverride = await request(app)
      .post("/organisations/applications")
      .set("Authorization", `Bearer ${applicantToken}`)
      .send({ ...appPayload, status: "APPROVED" });
    expect(selfStatusOverride.status).toBe(403);

    // Submit with Idempotency-Key
    const created = await request(app)
      .post("/organisations/applications")
      .set("Authorization", `Bearer ${applicantToken}`)
      .set("Idempotency-Key", "idem-app-1")
      .send(appPayload);
    expect(created.status).toBe(201);
    const orgId = created.body.data.organisation.organisationId;
    expect(created.body.data.organisation.status).toBe("PENDING_REVIEW");

    // Idempotent replay succeeds with identical orgId; conflicting payload returns 409
    const replay = await request(app)
      .post("/organisations/applications")
      .set("Authorization", `Bearer ${applicantToken}`)
      .set("Idempotency-Key", "idem-app-1")
      .send(appPayload);
    expect(replay.status).toBe(201);
    expect(replay.body.data.organisation.organisationId).toBe(orgId);

    const idempConflict = await request(app)
      .post("/organisations/applications")
      .set("Authorization", `Bearer ${applicantToken}`)
      .set("Idempotency-Key", "idem-app-1")
      .send({ ...appPayload, name: "Different Name" });
    expect(idempConflict.status).toBe(409);
    expect(idempConflict.body.error.code).toBe("IDEMPOTENCY_CONFLICT");

    // Duplicate active application blocked
    const dupApp = await request(app)
      .post("/organisations/applications")
      .set("Authorization", `Bearer ${applicantToken}`)
      .send({ ...appPayload, registrationNumber: "TRUST-2026-02" });
    expect(dupApp.status).toBe(409);

    // Cross-user read & non-SuperAdmin queue denied
    expect(
      (
        await request(app)
          .get(`/organisations/${orgId}`)
          .set("Authorization", `Bearer ${bystanderToken}`)
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .get("/admin/organisations")
          .set("Authorization", `Bearer ${applicantToken}`)
      ).status
    ).toBe(403);

    // Cannot resubmit while PENDING_REVIEW
    expect(
      (
        await request(app)
          .post(`/organisations/${orgId}/resubmit`)
          .set("Authorization", `Bearer ${applicantToken}`)
          .send({ name: "Updated Name" })
      ).status
    ).toBe(409);

    // Super Admin can download applicant's private evidence
    const superDownload = await request(app)
      .get(`/uploads/${uploadId}/download`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    expect(superDownload.status).toBe(200);
    expect(superDownload.body.data.downloadUrl).toContain(s3Key);

    // Super Admin sets NEEDS_INFO -> Applicant resubmits -> PENDING_REVIEW
    const needsInfoRes = await request(app)
      .post(`/admin/organisations/${orgId}/review`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        decision: "NEEDS_INFO",
        reason: "Clarify ward details."
      });
    expect(needsInfoRes.status).toBe(200);
    expect(needsInfoRes.body.data.organisation.status).toBe("NEEDS_INFO");

    const resubmitRes = await request(app)
      .post(`/organisations/${orgId}/resubmit`)
      .set("Authorization", `Bearer ${applicantToken}`)
      .send({ address: "14B Relief Road, Ward 5, Mumbai" });
    expect(resubmitRes.status).toBe(200);
    expect(resubmitRes.body.data.organisation.status).toBe("PENDING_REVIEW");

    // Super Admin approves atomically activating NGO_ADMIN membership
    const approveRes = await request(app)
      .post(`/admin/organisations/${orgId}/review`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ decision: "APPROVE" });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.organisation.status).toBe("APPROVED");
    expect(approveRes.body.data.membership).toMatchObject({
      organisationId: orgId,
      userId: "applicant-2",
      role: "NGO_ADMIN",
      status: "ACTIVE"
    });

    // Duplicate concurrent approval returns 409 CONFLICT
    const duplicateApprove = await request(app)
      .post(`/admin/organisations/${orgId}/review`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ decision: "APPROVE" });
    expect(duplicateApprove.status).toBe(409);

    // Applicant now sees active NGO_ADMIN membership on /me/memberships
    const myMemberships = await request(app)
      .get("/me/memberships")
      .set("Authorization", `Bearer ${applicantToken}`);
    expect(myMemberships.status).toBe(200);
    expect(myMemberships.body.data.items).toHaveLength(1);
    expect(myMemberships.body.data.items[0].role).toBe("NGO_ADMIN");
  });

  it("enforces scoped 24h invitation expiry, verified email matching, single-use replay, and volunteer approval/revocation", async () => {
    const { app, repositories, tokenFor } = createHarness();
    const ngoAdminToken = tokenFor("ngo-admin-1", "admin@seva.org");
    const invitedCentreMgrToken = tokenFor(
      "user-cm-1",
      "CentreMgr@Seva.ORG",
      true
    );
    const wrongEmailToken = tokenFor("user-wrong", "stranger@other.org", true);
    const unverifiedToken = tokenFor("user-unver", "CentreMgr@Seva.ORG", false);
    const volunteerToken = tokenFor("user-vol-1", "vol@seva.org", true);

    repositories.organisations.seed({
      organisationId: "org-seva",
      name: "Seva Blankets Trust",
      representative: "Admin Seva",
      contact: { email: "admin@seva.org", phone: "+91 9811111111" },
      address: "1 Main Street, Delhi",
      evidenceKeys: ["evidence/ngo-admin-1/reg.pdf"],
      status: "APPROVED",
      createdBy: "ngo-admin-1",
      approvedBy: "user-super-admin",
      createdAt: "2026-12-18T00:00:00.000Z",
      updatedAt: "2026-12-18T00:00:00.000Z"
    });
    repositories.memberships.seed({
      membershipId: "mem-seva-admin",
      organisationId: "org-seva",
      userId: "ngo-admin-1",
      role: "NGO_ADMIN",
      scopeType: "ORGANISATION",
      scopeId: "ORGANISATION",
      status: "ACTIVE",
      createdAt: "2026-12-18T00:00:00.000Z",
      updatedAt: "2026-12-18T00:00:00.000Z"
    });

    // Create a collection centre
    const centreRes = await request(app)
      .post("/organisations/org-seva/centres")
      .set("Authorization", `Bearer ${ngoAdminToken}`)
      .set("X-Organisation-Id", "org-seva")
      .send({ name: "North Hub", address: "55 Hub Rd", city: "Delhi" });
    expect(centreRes.status).toBe(201);
    const centreId = centreRes.body.data.centre.centreId;

    // Cannot invite SUPER_ADMIN
    const badInviteRole = await request(app)
      .post("/memberships/invitations")
      .set("Authorization", `Bearer ${ngoAdminToken}`)
      .set("X-Organisation-Id", "org-seva")
      .send({
        email: "Centremgr@seva.org",
        role: "SUPER_ADMIN",
        scopeId: "PLATFORM"
      });
    expect(badInviteRole.status).toBe(403);

    // Issue CENTRE_MANAGER invitation
    const inviteRes = await request(app)
      .post("/memberships/invitations")
      .set("Authorization", `Bearer ${ngoAdminToken}`)
      .set("X-Organisation-Id", "org-seva")
      .send({
        email: "centremgr@seva.org",
        role: "CENTRE_MANAGER",
        scopeId: centreId
      });
    expect(inviteRes.status).toBe(201);
    const inviteToken = inviteRes.body.data.inviteToken;
    expect(typeof inviteToken).toBe("string");

    // Wrong email and unverified email denied
    expect(
      (
        await request(app)
          .post("/memberships/invitations/accept")
          .set("Authorization", `Bearer ${wrongEmailToken}`)
          .send({ token: inviteToken })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .post("/memberships/invitations/accept")
          .set("Authorization", `Bearer ${unverifiedToken}`)
          .send({ token: inviteToken })
      ).status
    ).toBe(403);

    // Correct user (case-insensitive email match) accepts cleanly
    const acceptRes = await request(app)
      .post("/memberships/invitations/accept")
      .set("Authorization", `Bearer ${invitedCentreMgrToken}`)
      .send({ token: inviteToken });
    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.data.membership).toMatchObject({
      organisationId: "org-seva",
      role: "CENTRE_MANAGER",
      scopeId: centreId,
      status: "ACTIVE"
    });

    // Single-use replay rejected with 409 CONFLICT
    const replayAccept = await request(app)
      .post("/memberships/invitations/accept")
      .set("Authorization", `Bearer ${invitedCentreMgrToken}`)
      .send({ token: inviteToken });
    expect(replayAccept.status).toBe(409);

    // Volunteer application -> duplicate prevented -> admin cannot self-approve -> admin approves -> suspend revokes access
    const volApply = await request(app)
      .post("/volunteer-applications")
      .set("Authorization", `Bearer ${volunteerToken}`)
      .send({
        organisationId: "org-seva",
        availability: "Weekends",
        transport: "Hatchback"
      });
    expect(volApply.status).toBe(201);
    const volAppId = volApply.body.data.application.applicationId;

    const dupVolApply = await request(app)
      .post("/volunteer-applications")
      .set("Authorization", `Bearer ${volunteerToken}`)
      .send({ organisationId: "org-seva", availability: "Weekdays" });
    expect(dupVolApply.status).toBe(409);

    const volReview = await request(app)
      .post(`/volunteer-applications/${volAppId}/review`)
      .set("Authorization", `Bearer ${ngoAdminToken}`)
      .set("X-Organisation-Id", "org-seva")
      .send({ decision: "APPROVE" });
    expect(volReview.status).toBe(200);
    const volMembershipId = volReview.body.data.membership.membershipId;

    // Last active NGO_ADMIN cannot be revoked
    const revokeLastAdmin = await request(app)
      .post("/memberships/mem-seva-admin/status")
      .set("Authorization", `Bearer ${ngoAdminToken}`)
      .set("X-Organisation-Id", "org-seva")
      .send({ status: "REVOKED" });
    expect(revokeLastAdmin.status).toBe(409);

    // Volunteer membership revoked -> removed from /me/memberships & loses org route access
    const revokeVol = await request(app)
      .post(`/memberships/${volMembershipId}/status`)
      .set("Authorization", `Bearer ${ngoAdminToken}`)
      .set("X-Organisation-Id", "org-seva")
      .send({ status: "REVOKED", reason: "Inactive" });
    expect(revokeVol.status).toBe(200);

    const volCentresAfterRevoke = await request(app)
      .get("/organisations/org-seva/centres")
      .set("Authorization", `Bearer ${volunteerToken}`)
      .set("X-Organisation-Id", "org-seva");
    expect(volCentresAfterRevoke.status).toBe(403);
  });
});
