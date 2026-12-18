import {
  createSign,
  generateKeyPairSync,
  type KeyObject
} from "node:crypto";
import { CognitoJwtVerifier } from "aws-jwt-verify";
import { SimpleJwksCache } from "aws-jwt-verify/jwk";
import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import type { ApiEnv } from "../src/config/env.js";
import { requireAuth } from "../src/middleware/auth.js";
import { errorHandler, AppError } from "../src/middleware/errorHandler.js";
import {
  requireMembership,
  requirePlatformRole,
  type RbacRequest
} from "../src/middleware/rbac.js";
import { requestIdMiddleware } from "../src/middleware/requestId.js";
import {
  AwsCognitoAccessTokenVerifier,
  type AuthDependencies,
  type CognitoUserAttributes
} from "../src/modules/auth/cognito.js";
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

function createSignedJwt(params: {
  privateKey: KeyObject;
  kid: string;
  payload: Record<string, unknown>;
}): string {
  const header = Buffer.from(
    JSON.stringify({ alg: "RS256", typ: "JWT", kid: params.kid })
  ).toString("base64url");
  const body = Buffer.from(JSON.stringify(params.payload)).toString(
    "base64url"
  );
  const signingInput = `${header}.${body}`;
  const signer = createSign("RSA-SHA256");
  signer.update(signingInput);
  const signature = signer.sign(params.privateKey, "base64url");
  return `${signingInput}.${signature}`;
}

function createCryptoAuthFixture() {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048
  });
  const roguePair = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const kid = "wb-test-key-1";

  const publicJwk = publicKey.export({ format: "jwk" }) as {
    kty: string;
    n: string;
    e: string;
  };

  const { jwksUri } = CognitoJwtVerifier.parseUserPoolId(TEST_POOL_ID);
  const jwksCache = new SimpleJwksCache();
  jwksCache.addJwks(jwksUri, {
    keys: [
      {
        kty: publicJwk.kty,
        n: publicJwk.n,
        e: publicJwk.e,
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

  const signToken = (
    overrides: Record<string, unknown> = {},
    signingKey: KeyObject = privateKey
  ) => {
    const nowSec = Math.floor(Date.now() / 1000);
    return createSignedJwt({
      privateKey: signingKey,
      kid,
      payload: {
        sub: "user-donor-1",
        iss: TEST_ISSUER,
        client_id: TEST_CLIENT_ID,
        token_use: "access",
        scope: "aws.cognito.signin.user.admin openid email",
        auth_time: nowSec,
        iat: nowSec,
        exp: nowSec + 3600,
        username: "user-donor-1",
        ...overrides
      }
    });
  };

  return {
    verifier,
    signToken,
    roguePrivateKey: roguePair.privateKey
  };
}

describe("WarmBridge Cognito Authentication & Scoped RBAC", () => {
  it("fails closed on protected routes when Cognito config is missing while keeping GET /health up", async () => {
    const unconfiguredEnv: ApiEnv = {
      nodeEnv: "production",
      port: 4000,
      allowedOrigins: ["http://localhost:3000"],
      awsRegion: "ap-south-1"
    };
    const app = createApp(unconfiguredEnv);

    const healthRes = await request(app).get("/health");
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.data.status).toBe("ok");

    const syncRes = await request(app)
      .post("/auth/profile-sync")
      .set("Authorization", "Bearer dummy.token.value")
      .send({});
    expect(syncRes.status).toBe(401);
    expect(syncRes.body.error.code).toBe("UNAUTHORIZED");

    const membershipsRes = await request(app)
      .get("/me/memberships")
      .set("Authorization", "Bearer dummy.token.value");
    expect(membershipsRes.status).toBe(401);
    expect(membershipsRes.body.error.code).toBe("UNAUTHORIZED");
  });

  it("fails closed when persistence is unconfigured instead of substituting an in-memory store", async () => {
    const { verifier, signToken } = createCryptoAuthFixture();
    const auth: AuthDependencies = {
      verifier,
      profileFetcher: {
        async getUserByAccessToken(): Promise<CognitoUserAttributes> {
          return {
            sub: "user-donor-1",
            email: "donor@example.org",
            emailVerified: true
          };
        }
      }
    };
    const app = createApp({ env: testEnv, auth });
    const token = signToken();

    const res = await request(app)
      .post("/auth/profile-sync")
      .set("Authorization", `Bearer ${token}`)
      .send({});

    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe("INTERNAL_ERROR");
  });

  it("rejects missing, malformed, invalid-signature, expired, ID-token, wrong-issuer, and wrong-client tokens with 401", async () => {
    const { verifier, signToken, roguePrivateKey } = createCryptoAuthFixture();
    const repositories = createInMemoryTestRepositories();
    const app = createApp({
      env: testEnv,
      repositories,
      auth: {
        verifier,
        profileFetcher: {
          async getUserByAccessToken() {
            throw new Error("Should not call GetUser on invalid token");
          }
        }
      }
    });

    const missing = await request(app).get("/me/memberships");
    expect(missing.status).toBe(401);
    expect(missing.body.error.code).toBe("UNAUTHORIZED");

    const malformed = await request(app)
      .get("/me/memberships")
      .set("Authorization", "Bearer not-a-jwt");
    expect(malformed.status).toBe(401);

    const invalidSig = await request(app)
      .get("/me/memberships")
      .set("Authorization", `Bearer ${signToken({}, roguePrivateKey)}`);
    expect(invalidSig.status).toBe(401);

    const nowSec = Math.floor(Date.now() / 1000);
    const expired = await request(app)
      .get("/me/memberships")
      .set("Authorization", `Bearer ${signToken({ exp: nowSec - 120 })}`);
    expect(expired.status).toBe(401);

    const idTokenAsAccess = await request(app)
      .get("/me/memberships")
      .set(
        "Authorization",
        `Bearer ${signToken({ token_use: "id", aud: TEST_CLIENT_ID })}`
      );
    expect(idTokenAsAccess.status).toBe(401);

    const wrongIssuer = await request(app)
      .get("/me/memberships")
      .set(
        "Authorization",
        `Bearer ${signToken({
          iss: "https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_OtherPool"
        })}`
      );
    expect(wrongIssuer.status).toBe(401);

    const wrongClient = await request(app)
      .get("/me/memberships")
      .set(
        "Authorization",
        `Bearer ${signToken({ client_id: "untrusted-app-client" })}`
      );
    expect(wrongClient.status).toBe(401);
  });

  it("syncs verified Cognito user attributes idempotently with zero automatic admin privileges", async () => {
    const { verifier, signToken } = createCryptoAuthFixture();
    const repositories = createInMemoryTestRepositories();
    let getUserCalls = 0;

    const app = createApp({
      env: testEnv,
      repositories,
      auth: {
        verifier,
        profileFetcher: {
          async getUserByAccessToken(): Promise<CognitoUserAttributes> {
            getUserCalls += 1;
            return {
              sub: "user-donor-1",
              email: "Donor.One@Example.ORG",
              emailVerified: true,
              name: "Asha Donor"
            };
          }
        }
      }
    });

    const token = signToken();

    const first = await request(app)
      .post("/auth/profile-sync")
      .set("Authorization", `Bearer ${token}`)
      .send({ phone: "+91-9800000001" });

    expect(first.status).toBe(200);
    expect(first.headers["x-request-id"]).toBeTruthy();
    expect(first.body.data.user).toMatchObject({
      userId: "user-donor-1",
      email: "donor.one@example.org",
      emailVerified: true,
      name: "Asha Donor",
      phone: "+91-9800000001"
    });

    const second = await request(app)
      .post("/auth/profile-sync")
      .set("Authorization", `Bearer ${token}`)
      .send({});

    expect(second.status).toBe(200);
    expect(second.body.data.user.createdAt).toBe(
      first.body.data.user.createdAt
    );
    expect(getUserCalls).toBe(2);

    const memberships = await request(app)
      .get("/me/memberships")
      .set("Authorization", `Bearer ${token}`);
    expect(memberships.status).toBe(200);
    expect(memberships.body.data.items).toEqual([]);
  });

  it("denies unverified email, missing GetUser scope, and self-assigned SUPER_ADMIN attempts", async () => {
    const { verifier, signToken } = createCryptoAuthFixture();
    const repositories = createInMemoryTestRepositories();
    let emailVerified = false;

    const app = createApp({
      env: testEnv,
      repositories,
      auth: {
        verifier,
        profileFetcher: {
          async getUserByAccessToken(): Promise<CognitoUserAttributes> {
            return {
              sub: "user-donor-1",
              email: "unverified@example.org",
              emailVerified
            };
          }
        }
      }
    });

    const validToken = signToken();

    const unverifiedRes = await request(app)
      .post("/auth/profile-sync")
      .set("Authorization", `Bearer ${validToken}`)
      .send({});
    expect(unverifiedRes.status).toBe(403);
    expect(unverifiedRes.body.error.code).toBe("FORBIDDEN");
    expect(await repositories.users.getById("user-donor-1")).toBeNull();

    emailVerified = true;
    const missingScopeToken = signToken({ scope: "openid email" });
    const missingScopeRes = await request(app)
      .post("/auth/profile-sync")
      .set("Authorization", `Bearer ${missingScopeToken}`)
      .send({});
    expect(missingScopeRes.status).toBe(403);

    const selfAssignRole = await request(app)
      .post("/auth/profile-sync")
      .set("Authorization", `Bearer ${validToken}`)
      .send({ role: "SUPER_ADMIN" });
    expect(selfAssignRole.status).toBe(403);
    expect(selfAssignRole.body.error.code).toBe("FORBIDDEN");

    const spoofUserId = await request(app)
      .post("/auth/profile-sync")
      .set("Authorization", `Bearer ${validToken}`)
      .send({ userId: "admin-user" });
    expect(spoofUserId.status).toBe(403);
  });

  it("handles GetUser failures cleanly without leaking tokens or internal error stacks", async () => {
    const { verifier, signToken } = createCryptoAuthFixture();
    const repositories = createInMemoryTestRepositories();

    const app = createApp({
      env: testEnv,
      repositories,
      auth: {
        verifier,
        profileFetcher: {
          async getUserByAccessToken(): Promise<CognitoUserAttributes> {
            throw new AppError(
              401,
              "UNAUTHORIZED",
              "Cognito access token rejected."
            );
          }
        }
      }
    });

    const token = signToken();
    const res = await request(app)
      .post("/auth/profile-sync")
      .set("Authorization", `Bearer ${token}`)
      .send({});

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHORIZED");
    expect(JSON.stringify(res.body)).not.toContain(token);
    expect(JSON.stringify(res.body)).not.toContain("stack");
  });

  it("returns only the caller's ACTIVE memberships on GET /me/memberships", async () => {
    const { verifier, signToken } = createCryptoAuthFixture();
    const repositories = createInMemoryTestRepositories();

    repositories.memberships.seed({
      membershipId: "mem-active-1",
      organisationId: "org-1",
      userId: "user-1",
      role: "NGO_ADMIN",
      scopeType: "ORGANISATION",
      scopeId: "ORGANISATION",
      status: "ACTIVE",
      createdAt: "2026-12-18T00:00:00.000Z",
      updatedAt: "2026-12-18T00:00:00.000Z"
    });
    repositories.memberships.seed({
      membershipId: "mem-revoked-1",
      organisationId: "org-2",
      userId: "user-1",
      role: "VOLUNTEER",
      scopeType: "ORGANISATION",
      scopeId: "ORGANISATION",
      status: "REVOKED",
      createdAt: "2026-12-18T00:00:00.000Z",
      updatedAt: "2026-12-18T00:00:00.000Z"
    });
    repositories.memberships.seed({
      membershipId: "mem-other-user",
      organisationId: "org-1",
      userId: "user-2",
      role: "CENTRE_MANAGER",
      scopeType: "CENTRE",
      scopeId: "centre-99",
      status: "ACTIVE",
      createdAt: "2026-12-18T00:00:00.000Z",
      updatedAt: "2026-12-18T00:00:00.000Z"
    });

    const app = createApp({
      env: testEnv,
      repositories,
      auth: {
        verifier,
        profileFetcher: {
          async getUserByAccessToken() {
            throw new Error("Unused");
          }
        }
      }
    });

    const res = await request(app)
      .get("/me/memberships?userId=user-2")
      .set("Authorization", `Bearer ${signToken({ sub: "user-1" })}`);

    expect(res.status).toBe(200);
    expect(res.body.data.items).toHaveLength(1);
    expect(res.body.data.items[0]).toMatchObject({
      membershipId: "mem-active-1",
      organisationId: "org-1",
      userId: "user-1",
      role: "NGO_ADMIN",
      status: "ACTIVE"
    });
  });

  it("enforces X-Organisation-Id membership, scope, org status, and SUPER_ADMIN RBAC rules", async () => {
    const { verifier, signToken } = createCryptoAuthFixture();
    const repositories = createInMemoryTestRepositories();

    repositories.organisations.seed({
      organisationId: "org-approved",
      name: "WarmHands NGO",
      representative: "Admin One",
      contact: { email: "admin@warmhands.org", phone: "+91 9800000000" },
      address: "10 Relief Road, Mumbai",
      evidenceKeys: ["evidence/admin-1/doc.pdf"],
      status: "APPROVED",
      createdBy: "admin-1",
      approvedBy: "super-1",
      createdAt: "2026-12-18T00:00:00.000Z",
      updatedAt: "2026-12-18T00:00:00.000Z"
    });
    repositories.organisations.seed({
      organisationId: "org-pending",
      name: "Pending NGO",
      representative: "Admin Two",
      contact: { email: "admin@pending.org", phone: "+91 9800000002" },
      address: "20 Pending Road, Pune",
      evidenceKeys: ["evidence/admin-2/doc.pdf"],
      status: "PENDING_REVIEW",
      createdBy: "admin-2",
      createdAt: "2026-12-18T00:00:00.000Z",
      updatedAt: "2026-12-18T00:00:00.000Z"
    });

    repositories.memberships.seed({
      membershipId: "m-centre-active",
      organisationId: "org-approved",
      userId: "user-centre",
      role: "CENTRE_MANAGER",
      scopeType: "CENTRE",
      scopeId: "centre-1",
      status: "ACTIVE",
      createdAt: "2026-12-18T00:00:00.000Z",
      updatedAt: "2026-12-18T00:00:00.000Z"
    });
    repositories.memberships.seed({
      membershipId: "m-revoked",
      organisationId: "org-approved",
      userId: "user-revoked",
      role: "NGO_ADMIN",
      scopeType: "ORGANISATION",
      scopeId: "ORGANISATION",
      status: "REVOKED",
      createdAt: "2026-12-18T00:00:00.000Z",
      updatedAt: "2026-12-18T00:00:00.000Z"
    });
    repositories.memberships.seed({
      membershipId: "m-pending-org-admin",
      organisationId: "org-pending",
      userId: "user-pending-org",
      role: "NGO_ADMIN",
      scopeType: "ORGANISATION",
      scopeId: "ORGANISATION",
      status: "ACTIVE",
      createdAt: "2026-12-18T00:00:00.000Z",
      updatedAt: "2026-12-18T00:00:00.000Z"
    });
    repositories.memberships.seed({
      membershipId: "m-super",
      organisationId: "PLATFORM",
      userId: "user-super",
      role: "SUPER_ADMIN",
      scopeType: "PLATFORM",
      scopeId: "PLATFORM",
      status: "ACTIVE",
      createdAt: "2026-12-18T00:00:00.000Z",
      updatedAt: "2026-12-18T00:00:00.000Z"
    });

    const rbacApp = express();
    rbacApp.use(requestIdMiddleware);
    rbacApp.use(express.json());
    rbacApp.get(
      "/test/centres/:centreId/stock",
      requireAuth(verifier),
      requireMembership({
        membershipRepo: repositories.memberships,
        organisationRepo: repositories.organisations,
        allowedRoles: ["NGO_ADMIN", "CENTRE_MANAGER"],
        resolveScopeId: (req) => String(req.params.centreId)
      }),
      (req, res) => {
        const ctx = (req as RbacRequest).orgContext;
        res.status(200).json({ data: { orgId: ctx?.organisation.organisationId } });
      }
    );
    rbacApp.get(
      "/test/platform/audit",
      requireAuth(verifier),
      requirePlatformRole(repositories.memberships),
      (_req, res) => {
        res.status(200).json({ data: { allowed: true } });
      }
    );
    rbacApp.use(errorHandler);

    // Assigned centre allowed
    const allowedCentre = await request(rbacApp)
      .get("/test/centres/centre-1/stock")
      .set("Authorization", `Bearer ${signToken({ sub: "user-centre" })}`)
      .set("X-Organisation-Id", "org-approved");
    expect(allowedCentre.status).toBe(200);

    // Different centre in same org denied
    const wrongCentre = await request(rbacApp)
      .get("/test/centres/centre-2/stock")
      .set("Authorization", `Bearer ${signToken({ sub: "user-centre" })}`)
      .set("X-Organisation-Id", "org-approved");
    expect(wrongCentre.status).toBe(403);

    // Cross-org denied
    const crossOrg = await request(rbacApp)
      .get("/test/centres/centre-1/stock")
      .set("Authorization", `Bearer ${signToken({ sub: "user-centre" })}`)
      .set("X-Organisation-Id", "org-other");
    expect(crossOrg.status).toBe(403);

    // Revoked membership denied
    const revoked = await request(rbacApp)
      .get("/test/centres/centre-1/stock")
      .set("Authorization", `Bearer ${signToken({ sub: "user-revoked" })}`)
      .set("X-Organisation-Id", "org-approved");
    expect(revoked.status).toBe(403);

    // Unapproved org denied
    const unapprovedOrg = await request(rbacApp)
      .get("/test/centres/centre-1/stock")
      .set("Authorization", `Bearer ${signToken({ sub: "user-pending-org" })}`)
      .set("X-Organisation-Id", "org-pending");
    expect(unapprovedOrg.status).toBe(403);

    // Non-super-admin denied platform route
    const nonSuper = await request(rbacApp)
      .get("/test/platform/audit")
      .set("Authorization", `Bearer ${signToken({ sub: "user-centre" })}`);
    expect(nonSuper.status).toBe(403);

    // Active super-admin allowed platform route
    const superOk = await request(rbacApp)
      .get("/test/platform/audit")
      .set("Authorization", `Bearer ${signToken({ sub: "user-super" })}`);
    expect(superOk.status).toBe(200);
    expect(superOk.body.data.allowed).toBe(true);
  });
});
