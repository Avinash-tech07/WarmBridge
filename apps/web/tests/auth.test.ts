import assert from "node:assert/strict";
import test from "node:test";
import {
  ApiError,
  assertAccessTokenJwt,
  fetchMyMemberships,
  syncUserProfile
} from "../src/lib/api-client";
import {
  AmazonCognitoAuthAdapter,
  AuthServiceError,
  evaluatePasswordPolicy,
  mapCognitoError,
  maskEmailForDisplay,
  validateEmail,
  validateVerificationCode,
  type CognitoAuthAdapter,
  type CognitoAuthSession
} from "../src/lib/cognito-auth";
import { resolvePublicEnv } from "../src/lib/env";
import {
  clearSession,
  restoreAndSyncSession,
  signInAndEstablishSession
} from "../src/lib/session";

function makeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString(
    "base64url"
  );
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.mock-signature`;
}

test("resolvePublicEnv treats placeholder Cognito values as unconfigured", () => {
  const unconfigured = resolvePublicEnv({
    NEXT_PUBLIC_API_BASE_URL: "http://localhost:4000/",
    NEXT_PUBLIC_AWS_REGION: "ap-south-1",
    NEXT_PUBLIC_COGNITO_USER_POOL_ID: "replace-with-cognito-user-pool-id",
    NEXT_PUBLIC_COGNITO_CLIENT_ID: "replace-with-cognito-client-id"
  });
  assert.equal(unconfigured.isCognitoConfigured, false);
  assert.equal(unconfigured.cognitoUserPoolId, undefined);
  assert.equal(unconfigured.apiBaseUrl, "http://localhost:4000");

  const configured = resolvePublicEnv({
    NEXT_PUBLIC_API_BASE_URL: "http://localhost:4000",
    NEXT_PUBLIC_AWS_REGION: "ap-south-1",
    NEXT_PUBLIC_COGNITO_USER_POOL_ID: "ap-south-1_TestPool1",
    NEXT_PUBLIC_COGNITO_CLIENT_ID: "client123abc"
  });
  assert.equal(configured.isCognitoConfigured, true);
  assert.equal(configured.cognitoUserPoolId, "ap-south-1_TestPool1");
});

test("signup, email validation, password complexity, and 6-digit code validators behave accurately", () => {
  assert.equal(validateEmail("not-an-email"), "Enter a valid email address.");
  assert.equal(validateEmail("  Maya@Example.ORG "), null);

  const weak = evaluatePasswordPolicy("short");
  assert.equal(weak.isValid, false);

  const strong = evaluatePasswordPolicy("WarmBridge#2026");
  assert.equal(strong.isValid, true);

  assert.notEqual(validateVerificationCode("12ab"), null);
  assert.equal(validateVerificationCode(" 482916 "), null);
  assert.equal(maskEmailForDisplay("maya.patel@warmbridge.org"), "m***l@warmbridge.org");
});

test("unconfigured AmazonCognitoAuthAdapter fails closed instead of allowing mock login", async () => {
  const adapter = new AmazonCognitoAuthAdapter({
    apiBaseUrl: "http://localhost:4000",
    awsRegion: "ap-south-1",
    isCognitoConfigured: false
  });
  assert.equal(adapter.isConfigured(), false);

  await assert.rejects(
    () =>
      adapter.signIn({
        email: "donor@example.org",
        password: "Password123!"
      }),
    (err: unknown) =>
      err instanceof AuthServiceError && err.code === "AUTH_UNCONFIGURED"
  );

  assert.equal(await adapter.getValidSession(), null);
});

test("Cognito error mapper handles login failures, unverified users, expired codes, and non-enumerating recovery", () => {
  const wrongPw = mapCognitoError(
    { code: "NotAuthorizedException" },
    "login"
  );
  assert.equal(wrongPw.code, "INVALID_CREDENTIALS");

  const unconfirmed = mapCognitoError(
    { code: "UserNotConfirmedException" },
    "login"
  );
  assert.equal(unconfirmed.code, "USER_NOT_CONFIRMED");

  const badCode = mapCognitoError({ code: "CodeMismatchException" }, "verify");
  assert.equal(badCode.code, "INVALID_CODE");

  const expiredCode = mapCognitoError(
    { code: "ExpiredCodeException" },
    "verify"
  );
  assert.equal(expiredCode.code, "EXPIRED_CODE");

  const recoveryErr = mapCognitoError(
    { code: "InternalErrorException" },
    "forgot"
  );
  assert.doesNotMatch(recoveryErr.message, /not found|does not exist/i);
});

test("assertAccessTokenJwt rejects Cognito ID tokens and permits valid access tokens only", () => {
  const idToken = makeJwt({ sub: "u-1", token_use: "id" });
  const accessToken = makeJwt({
    sub: "u-1",
    token_use: "access",
    scope: "aws.cognito.signin.user.admin"
  });

  assert.throws(
    () => assertAccessTokenJwt(idToken),
    (err: unknown) => err instanceof ApiError && err.status === 401
  );

  assert.equal(assertAccessTokenJwt(accessToken), accessToken);
});

test("syncUserProfile and fetchMyMemberships send Bearer access token with zero self-assigned privileged roles", async () => {
  const accessToken = makeJwt({
    sub: "user-1",
    token_use: "access",
    scope: "aws.cognito.signin.user.admin"
  });

  let capturedSyncHeaders: Record<string, string> | undefined;
  let capturedSyncBody = "";

  const synced = await syncUserProfile(
    accessToken,
    { name: "Asha Donor" },
    {
      baseUrl: "http://localhost:4000",
      fetchImpl: async (_input, init) => {
        capturedSyncHeaders = init?.headers as Record<string, string>;
        capturedSyncBody = String(init?.body ?? "");
        return new Response(
          JSON.stringify({
            data: {
              user: {
                userId: "user-1",
                email: "asha@example.org",
                emailVerified: true,
                name: "Asha Donor",
                phone: null,
                createdAt: "2026-12-18T00:00:00.000Z",
                updatedAt: "2026-12-18T00:00:00.000Z"
              }
            }
          }),
          {
            status: 200,
            headers: {
              "content-type": "application/json",
              "x-request-id": "req-sync-1"
            }
          }
        );
      }
    }
  );

  assert.equal(
    capturedSyncHeaders?.Authorization,
    `Bearer ${accessToken}`
  );
  assert.deepEqual(JSON.parse(capturedSyncBody), { name: "Asha Donor" });
  assert.equal(synced.user.userId, "user-1");
  assert.equal(synced.requestId, "req-sync-1");

  const memberships = await fetchMyMemberships(accessToken, {
    baseUrl: "http://localhost:4000",
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          data: {
            items: []
          }
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
  });

  assert.deepEqual(memberships.items, []);
});

test("signInAndEstablishSession, restoreAndSyncSession, expired-session cleanup, and clearSession work safely", async () => {
  const accessToken = makeJwt({
    sub: "user-2",
    token_use: "access",
    scope: "aws.cognito.signin.user.admin"
  });
  let currentSession: CognitoAuthSession | null = null;
  let signOutCount = 0;

  const mockAdapter: CognitoAuthAdapter = {
    isConfigured: () => true,
    async signUp({ email }) {
      return { userConfirmed: false, email };
    },
    async confirmSignUp() {},
    async resendConfirmationCode() {},
    async signIn({ email }) {
      currentSession = {
        accessToken,
        expiresAtMs: Date.now() + 3600_000,
        username: email
      };
      return currentSession;
    },
    async forgotPassword() {},
    async confirmPassword() {},
    async getValidSession() {
      return currentSession;
    },
    signOut() {
      signOutCount += 1;
      currentSession = null;
    }
  };

  const loginResult = await signInAndEstablishSession(
    { email: "donor@example.org", password: "Password123!" },
    {
      authAdapter: mockAdapter,
      syncProfileFn: async () => ({
        user: {
          userId: "user-2",
          email: "donor@example.org",
          emailVerified: true,
          name: "Donor Two",
          phone: null,
          createdAt: "2026-12-18T00:00:00.000Z",
          updatedAt: "2026-12-18T00:00:00.000Z"
        },
        requestId: "req-1"
      }),
      fetchMembershipsFn: async () => ({
        items: [],
        requestId: "req-2"
      })
    }
  );
  assert.equal(loginResult.status, "authenticated");

  // Browser refresh restoration succeeds cleanly
  const restored = await restoreAndSyncSession({
    authAdapter: mockAdapter,
    syncProfileFn: async () => ({
      user: {
        userId: "user-2",
        email: "donor@example.org",
        emailVerified: true,
        name: "Donor Two",
        phone: null,
        createdAt: "2026-12-18T00:00:00.000Z",
        updatedAt: "2026-12-18T00:00:00.000Z"
      },
      requestId: "req-3"
    }),
    fetchMembershipsFn: async () => ({
      items: [],
      requestId: "req-4"
    })
  });
  assert.equal(restored.status, "authenticated");

  // Expired token 401 from backend clears local Cognito session and signals expired
  const expiredResult = await restoreAndSyncSession({
    authAdapter: mockAdapter,
    syncProfileFn: async () => {
      throw new ApiError({
        status: 401,
        code: "UNAUTHORIZED",
        message: "Token expired"
      });
    }
  });
  assert.equal(expiredResult.status, "expired");
  assert.equal(signOutCount, 1);

  // Subsequent restore sees unauthenticated
  const afterSignOut = await restoreAndSyncSession({ authAdapter: mockAdapter });
  assert.equal(afterSignOut.status, "unauthenticated");

  // Network error on backend surfaces honest error status and signs out partial login
  const networkErrResult = await signInAndEstablishSession(
    { email: "donor@example.org", password: "Password123!" },
    {
      authAdapter: mockAdapter,
      syncProfileFn: async () => {
        throw new ApiError({
          status: 0,
          code: "NETWORK_ERROR",
          message: "Unable to reach backend API."
        });
      }
    }
  );
  assert.equal(networkErrResult.status, "error");
  assert.equal(networkErrResult.code, "NETWORK_ERROR");
  assert.equal(signOutCount, 2);

  await clearSession(mockAdapter);
  assert.equal(signOutCount, 3);
});
