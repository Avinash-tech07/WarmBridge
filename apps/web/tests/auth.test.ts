import assert from "node:assert/strict";
import test from "node:test";
import { ApiError, assertAccessTokenJwt, fetchMyMemberships, syncUserProfile, type MembershipSummary } from "../src/lib/api-client";
import {
  formatRoleDisplayName,
  resolveEffectiveAccountCapabilities
} from "../src/lib/effective-role";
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
  getSafeRedirectTarget,
  resolveDefaultPostLoginRoute,
  resolveMembershipTarget,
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

  const alreadyAuth = mapCognitoError(
    { name: "UserAlreadyAuthenticatedException" },
    "login"
  );
  assert.equal(alreadyAuth.code, "ALREADY_AUTHENTICATED");

  const pwResetReq = mapCognitoError(
    { name: "PasswordResetRequiredException" },
    "login"
  );
  assert.equal(pwResetReq.code, "PASSWORD_RESET_REQUIRED");

  const restartReq = mapCognitoError(
    { name: "SignInRestartRequiredException" },
    "login"
  );
  assert.equal(restartReq.code, "INVALID_CREDENTIALS");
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
        avatarUrl: null,
        avatarExpiresAt: null,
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
      avatarUrl: null,
      avatarExpiresAt: null,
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

test("restoreAndSyncSession refreshes expired 401 tokens before logging out and preserves session across 403/500/network errors", async () => {
  const staleToken = makeJwt({
    sub: "user-3",
    token_use: "access",
    scope: "aws.cognito.signin.user.admin"
  });
  const freshToken = makeJwt({
    sub: "user-3",
    token_use: "access",
    scope: "aws.cognito.signin.user.admin",
    refreshed: true
  });

  let activeSession: CognitoAuthSession | null = {
    accessToken: staleToken,
    expiresAtMs: Date.now() + 3600_000,
    username: "admin@example.org"
  };
  let signOutCount = 0;
  let refreshCount = 0;

  const refreshAdapter: CognitoAuthAdapter = {
    isConfigured: () => true,
    async signUp({ email }) {
      return { userConfirmed: false, email };
    },
    async confirmSignUp() {},
    async resendConfirmationCode() {},
    async signIn({ email }) {
      return {
        accessToken: freshToken,
        expiresAtMs: Date.now() + 3600_000,
        username: email
      };
    },
    async forgotPassword() {},
    async confirmPassword() {},
    async getValidSession() {
      return activeSession;
    },
    async refreshSession() {
      refreshCount += 1;
      activeSession = {
        accessToken: freshToken,
        expiresAtMs: Date.now() + 3600_000,
        username: "admin@example.org"
      };
      return activeSession;
    },
    signOut() {
      signOutCount += 1;
      activeSession = null;
    }
  };

  // Initial sync sees 401 with stale token, refreshes once, and recovers session without signing out.
  const recovered = await restoreAndSyncSession({
    authAdapter: refreshAdapter,
    syncProfileFn: async (token) => {
      if (token === staleToken) {
        throw new ApiError({
          status: 401,
          code: "UNAUTHORIZED",
          message: "Stale access token"
        });
      }
      return {
        user: {
          userId: "user-3",
          email: "admin@example.org",
          emailVerified: true,
          name: "Super Admin",
          phone: null,
          createdAt: "2026-12-18T00:00:00.000Z",
          updatedAt: "2026-12-18T00:00:00.000Z"
        },
        avatarUrl: null,
        avatarExpiresAt: null,
        requestId: "req-refresh-1"
      };
    },
    fetchMembershipsFn: async () => ({
      items: [
        {
          membershipId: "mem_super_1",
          organisationId: "PLATFORM",
          userId: "user-3",
          role: "SUPER_ADMIN",
          scopeType: "PLATFORM",
          scopeId: "PLATFORM",
          status: "ACTIVE",
          createdAt: "2026-12-18T00:00:00.000Z",
          updatedAt: "2026-12-18T00:00:00.000Z"
        }
      ],
      requestId: "req-refresh-2"
    })
  });

  assert.equal(recovered.status, "authenticated");
  assert.equal(refreshCount, 1);
  assert.equal(signOutCount, 0);
  if (recovered.status === "authenticated") {
    assert.equal(recovered.memberships[0]?.role, "SUPER_ADMIN");
  }

  // Transient 500, 403, or network failure during restore keeps local Cognito credentials intact.
  for (const err of [
    new ApiError({ status: 403, code: "FORBIDDEN", message: "Forbidden" }),
    new ApiError({ status: 500, code: "INTERNAL_ERROR", message: "Server down" }),
    new ApiError({ status: 0, code: "NETWORK_ERROR", message: "Timeout" })
  ]) {
    const res = await restoreAndSyncSession({
      authAdapter: refreshAdapter,
      syncProfileFn: async () => {
        throw err;
      }
    });
    assert.equal(res.status, "error");
    assert.equal(signOutCount, 0);
    assert.notEqual(activeSession, null);
  }
});

test("AmazonCognitoAuthAdapter dynamically reads browser localStorage across reloads and clears stale keys on signOut", async () => {
  const storageMap = new Map<string, string>();
  const mockLocalStorage = {
    get length() {
      return storageMap.size;
    },
    key(index: number) {
      return Array.from(storageMap.keys())[index] ?? null;
    },
    getItem(key: string) {
      return storageMap.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      storageMap.set(key, value);
    },
    removeItem(key: string) {
      storageMap.delete(key);
    }
  };

  // Construct adapter BEFORE window exists (simulating Next.js SSR module load),
  // then attach browser window.localStorage afterwards.
  const previousWindow = (globalThis as Record<string, unknown>).window;
  delete (globalThis as Record<string, unknown>).window;

  const adapter = new AmazonCognitoAuthAdapter({
    apiBaseUrl: "http://localhost:4000",
    awsRegion: "ap-south-1",
    cognitoUserPoolId: "ap-south-1_TestPool1",
    cognitoClientId: "client123abc",
    isCognitoConfigured: true
  });

  try {
    (globalThis as Record<string, unknown>).window = {
      localStorage: mockLocalStorage
    };

    const accessJwt = makeJwt({
      sub: "user-sub-1",
      token_use: "access",
      scope: "aws.cognito.signin.user.admin",
      exp: Math.floor(Date.now() / 1000) + 3600
    });
    storageMap.set(
      "CognitoIdentityServiceProvider.client123abc.LastAuthUser",
      "user-sub-1"
    );
    storageMap.set(
      "CognitoIdentityServiceProvider.client123abc.user-sub-1.accessToken",
      accessJwt
    );

    const restored = await adapter.getValidSession();
    assert.ok(restored);
    assert.equal(restored.accessToken, accessJwt);

    await adapter.signOut();
    assert.equal(storageMap.size, 0);
  } finally {
    if (previousWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = previousWindow;
    }
  }
});

test("role-aware post-login routing directs SUPER_ADMIN to /admin and validates safe redirect targets", () => {
  assert.equal(getSafeRedirectTarget("/admin/applications/org_123"), "/admin/applications/org_123");
  assert.equal(getSafeRedirectTarget("//evil.example"), null);
  assert.equal(getSafeRedirectTarget("https://evil.example"), null);
  assert.equal(getSafeRedirectTarget("/login?expired=1"), null);

  assert.equal(
    resolveDefaultPostLoginRoute([
      {
        membershipId: "mem_super_1",
        organisationId: "PLATFORM",
        userId: "u-admin",
        role: "SUPER_ADMIN",
        scopeType: "PLATFORM",
        scopeId: "PLATFORM",
        status: "ACTIVE",
        createdAt: "2026-12-18T00:00:00.000Z",
        updatedAt: "2026-12-18T00:00:00.000Z"
      }
    ]),
    "/admin"
  );

  assert.equal(
    resolveDefaultPostLoginRoute(
      [
        {
          membershipId: "mem_super_1",
          organisationId: "PLATFORM",
          userId: "u-admin",
          role: "SUPER_ADMIN",
          scopeType: "PLATFORM",
          scopeId: "PLATFORM",
          status: "ACTIVE",
          createdAt: "2026-12-18T00:00:00.000Z",
          updatedAt: "2026-12-18T00:00:00.000Z"
        }
      ],
      "/admin/applications"
    ),
    "/admin/applications"
  );

  assert.equal(resolveDefaultPostLoginRoute([]), "/welcome");
  assert.equal(resolveMembershipTarget("SUPER_ADMIN", "PLATFORM"), "/admin");
  assert.equal(
    resolveMembershipTarget("NGO_ADMIN", "org_42"),
    "/ngo/overview?orgId=org_42"
  );

  // Single approved NGO_ADMIN routes directly to their dedicated NGO Overview workspace.
  assert.equal(
    resolveDefaultPostLoginRoute([
      {
        membershipId: "mem_ngo_1",
        organisationId: "org_pet_1",
        userId: "u-ngo",
        role: "NGO_ADMIN",
        scopeType: "ORGANISATION",
        scopeId: "ORGANISATION",
        status: "ACTIVE",
        createdAt: "2026-12-19T00:00:00.000Z",
        updatedAt: "2026-12-19T00:00:00.000Z"
      }
    ]),
    "/ngo/overview?orgId=org_pet_1"
  );

  // Multi-role users (e.g. SUPER_ADMIN + NGO_ADMIN) route cleanly to /workspaces to choose their workspace.
  assert.equal(
    resolveDefaultPostLoginRoute([
      {
        membershipId: "mem_super_1",
        organisationId: "PLATFORM",
        userId: "u-multi",
        role: "SUPER_ADMIN",
        scopeType: "PLATFORM",
        scopeId: "PLATFORM",
        status: "ACTIVE",
        createdAt: "2026-12-19T00:00:00.000Z",
        updatedAt: "2026-12-19T00:00:00.000Z"
      },
      {
        membershipId: "mem_ngo_1",
        organisationId: "org_pet_1",
        userId: "u-multi",
        role: "NGO_ADMIN",
        scopeType: "ORGANISATION",
        scopeId: "ORGANISATION",
        status: "ACTIVE",
        createdAt: "2026-12-19T00:00:00.000Z",
        updatedAt: "2026-12-19T00:00:00.000Z"
      }
    ]),
    "/workspaces"
  );
});

test("restoreAndSyncSession preserves Cognito session if refreshSession fails with NETWORK_ERROR during 401 recovery", async () => {
  const token = makeJwt({
    sub: "user-net-1",
    token_use: "access",
    scope: "aws.cognito.signin.user.admin"
  });
  let signOutCalled = 0;

  const adapter: CognitoAuthAdapter = {
    isConfigured: () => true,
    async signUp({ email }) {
      return { userConfirmed: false, email };
    },
    async confirmSignUp() {},
    async resendConfirmationCode() {},
    async signIn({ email }) {
      return { accessToken: token, expiresAtMs: Date.now() + 3600_000, username: email };
    },
    async forgotPassword() {},
    async confirmPassword() {},
    async getValidSession() {
      return { accessToken: token, expiresAtMs: Date.now() + 3600_000, username: "user@example.org" };
    },
    async refreshSession() {
      throw new AuthServiceError(
        "NETWORK_ERROR",
        "Unable to reach Amazon Cognito. Check your connection and try again."
      );
    },
    signOut() {
      signOutCalled += 1;
    }
  };

  const res = await restoreAndSyncSession({
    authAdapter: adapter,
    syncProfileFn: async () => {
      throw new ApiError({
        status: 401,
        code: "UNAUTHORIZED",
        message: "Token expired"
      });
    }
  });

  assert.equal(res.status, "error");
  if (res.status === "error") {
    assert.equal(res.code, "NETWORK_ERROR");
  }
  assert.equal(signOutCalled, 0);
});

test("resolveEffectiveAccountCapabilities enforces 6-role permissions, overrides legacy DONOR fallback, and ignores non-ACTIVE specialized roles", () => {
  const mk = (
    role: MembershipSummary["role"],
    status: MembershipSummary["status"] = "ACTIVE",
    organisationId = "org_1",
    scopeType: MembershipSummary["scopeType"] = "ORGANISATION",
    scopeId = "ORGANISATION"
  ): MembershipSummary => ({
    membershipId: `mem_${role}_${status}`,
    organisationId,
    userId: "user-cap",
    role,
    scopeType,
    scopeId,
    status,
    createdAt: "2026-12-20T00:00:00.000Z",
    updatedAt: "2026-12-20T00:00:00.000Z"
  });

  // 1. Default user / non-ACTIVE specialized memberships => DONOR with full personal capabilities
  const donorCaps = resolveEffectiveAccountCapabilities([
    mk("DONOR", "ACTIVE"),
    mk("NGO_ADMIN", "REVOKED"),
    mk("VOLUNTEER", "PENDING"),
    mk("CENTRE_MANAGER", "SUSPENDED", "org_1", "CENTRE", "centre_1")
  ]);
  assert.equal(donorCaps.effectiveAccountRole, "DONOR");
  assert.equal(donorCaps.hasSpecializedRole, false);
  assert.equal(donorCaps.canDonateMoney, true);
  assert.equal(donorCaps.canDonateBlankets, true);
  assert.equal(donorCaps.canViewPersonalDonations, true);
  assert.equal(donorCaps.canApplyAsVolunteer, true);
  assert.equal(donorCaps.canRegisterNgo, true);
  assert.equal(donorCaps.canAcceptRoleInvitation, true);
  assert.equal(donorCaps.defaultWorkspaceHref, "/welcome");
  assert.equal(formatRoleDisplayName(donorCaps.effectiveAccountRole), "Donor");

  // 2. All 5 ACTIVE specialized roles strictly block personal Donor & onboarding capabilities
  const specializedCases: Array<{
    memberships: MembershipSummary[];
    expectedRole: MembershipSummary["role"];
    expectedHref: string;
  }> = [
    {
      memberships: [mk("SUPER_ADMIN", "ACTIVE", "PLATFORM", "PLATFORM", "PLATFORM")],
      expectedRole: "SUPER_ADMIN",
      expectedHref: "/admin"
    },
    {
      memberships: [mk("NGO_ADMIN", "ACTIVE", "org_hope")],
      expectedRole: "NGO_ADMIN",
      expectedHref: "/ngo/overview?orgId=org_hope"
    },
    {
      memberships: [
        mk("CENTRE_MANAGER", "ACTIVE", "org_hope", "CENTRE", "centre_9")
      ],
      expectedRole: "CENTRE_MANAGER",
      expectedHref: "/centre?orgId=org_hope&centreId=centre_9"
    },
    {
      memberships: [
        mk("SHELTER_MANAGER", "ACTIVE", "org_hope", "SHELTER", "shelter_4")
      ],
      expectedRole: "SHELTER_MANAGER",
      expectedHref: "/shelter?orgId=org_hope&shelterId=shelter_4"
    },
    {
      memberships: [mk("VOLUNTEER", "ACTIVE", "org_hope")],
      expectedRole: "VOLUNTEER",
      expectedHref: "/volunteer?orgId=org_hope"
    },
    // Legacy DONOR + ACTIVE NGO_ADMIN coexistence MUST resolve to NGO_ADMIN and disable DONOR actions
    {
      memberships: [
        mk("DONOR", "ACTIVE", "org_hope"),
        mk("NGO_ADMIN", "ACTIVE", "org_hope")
      ],
      expectedRole: "NGO_ADMIN",
      expectedHref: "/ngo/overview?orgId=org_hope"
    }
  ];

  for (const c of specializedCases) {
    const caps = resolveEffectiveAccountCapabilities(c.memberships);
    assert.equal(caps.effectiveAccountRole, c.expectedRole);
    assert.equal(caps.hasSpecializedRole, true);
    assert.equal(caps.canDonateMoney, false);
    assert.equal(caps.canDonateBlankets, false);
    assert.equal(caps.canViewPersonalDonations, false);
    assert.equal(caps.canApplyAsVolunteer, false);
    assert.equal(caps.canRegisterNgo, false);
    assert.equal(caps.canAcceptRoleInvitation, false);
    assert.equal(caps.defaultWorkspaceHref, c.expectedHref);
    assert.equal(resolveDefaultPostLoginRoute(c.memberships), c.expectedHref);
  }

  // 3. Multi-specialized role user goes to /workspaces and keeps specialized restriction
  const multiCaps = resolveEffectiveAccountCapabilities([
    mk("NGO_ADMIN", "ACTIVE", "org_hope"),
    mk("VOLUNTEER", "ACTIVE", "org_hope")
  ]);
  assert.equal(multiCaps.isMultiSpecializedRole, true);
  assert.equal(multiCaps.effectiveAccountRole, "NGO_ADMIN");
  assert.equal(multiCaps.defaultWorkspaceHref, "/workspaces");
  assert.equal(multiCaps.canDonateBlankets, false);
});
