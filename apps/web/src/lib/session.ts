import {
  ApiError,
  fetchMyMemberships,
  syncUserProfile,
  type ApiRequestOptions,
  type MembershipSummary,
  type UserProfile
} from "./api-client";
import {
  AuthServiceError,
  defaultCognitoAuthAdapter,
  type CognitoAuthAdapter,
  type CognitoAuthSession
} from "./cognito-auth";

export type SessionLoadResult =
  | {
      status: "authenticated";
      accessToken: string;
      user: UserProfile;
      memberships: MembershipSummary[];
      expiresAtMs: number;
      requestId: string | null;
    }
  | { status: "unauthenticated" }
  | { status: "expired"; message: string }
  | { status: "error"; code: string; message: string; requestId?: string };

export interface SessionIntegrationDeps {
  authAdapter?: CognitoAuthAdapter;
  syncProfileFn?: typeof syncUserProfile;
  fetchMembershipsFn?: typeof fetchMyMemberships;
  apiOptions?: Omit<ApiRequestOptions, "method" | "body">;
}

export function getSafeRedirectTarget(
  rawNext: string | null | undefined
): string | null {
  const value = rawNext?.trim();
  if (!value || !value.startsWith("/") || value.startsWith("//")) {
    return null;
  }
  if (
    value === "/login" ||
    value.startsWith("/login?") ||
    value === "/register" ||
    value.startsWith("/register?")
  ) {
    return null;
  }
  return value;
}

export function resolveMembershipTarget(
  role: string,
  organisationId: string,
  scopeId?: string
): string {
  if (role === "SUPER_ADMIN") return "/admin";
  if (role === "NGO_ADMIN") {
    return `/ngo/overview?orgId=${encodeURIComponent(organisationId)}`;
  }
  if (role === "CENTRE_MANAGER") {
    const qs = new URLSearchParams({
      orgId: organisationId,
      ...(scopeId ? { centreId: scopeId } : {})
    });
    return `/centre?${qs.toString()}`;
  }
  if (role === "SHELTER_MANAGER") {
    const qs = new URLSearchParams({
      orgId: organisationId,
      ...(scopeId ? { shelterId: scopeId } : {})
    });
    return `/shelter?${qs.toString()}`;
  }
  if (role === "VOLUNTEER") {
    return `/volunteer?orgId=${encodeURIComponent(organisationId)}`;
  }
  return "/donor";
}

export function resolveDefaultPostLoginRoute(
  memberships: MembershipSummary[],
  nextParam?: string | null
): string {
  const safeNext = getSafeRedirectTarget(nextParam);
  if (safeNext) {
    return safeNext;
  }

  const active = memberships.filter((m) => m.status === "ACTIVE");
  const hasSuperAdmin = active.some((m) => m.role === "SUPER_ADMIN");
  const operational = active.filter(
    (m) =>
      m.role !== "SUPER_ADMIN" &&
      m.role !== "DONOR" &&
      m.role !== "APPLICANT"
  );

  if (hasSuperAdmin && operational.length === 0) {
    return "/admin";
  }

  if (!hasSuperAdmin && operational.length === 1) {
    const only = operational[0]!;
    return resolveMembershipTarget(
      only.role,
      only.organisationId,
      only.scopeId
    );
  }

  if ((hasSuperAdmin && operational.length > 0) || operational.length > 1) {
    return "/workspaces";
  }

  return "/welcome";
}

type SessionStoreListener = (event: {
  type: "authenticated" | "cleared";
  session?: Extract<SessionLoadResult, { status: "authenticated" }>;
}) => void;

const sessionListeners = new Set<SessionStoreListener>();

export function subscribeSessionEvents(
  listener: SessionStoreListener
): () => void {
  sessionListeners.add(listener);
  return () => {
    sessionListeners.delete(listener);
  };
}

function notifySessionAuthenticated(
  session: Extract<SessionLoadResult, { status: "authenticated" }>
): void {
  for (const listener of sessionListeners) {
    listener({ type: "authenticated", session });
  }
}

function notifySessionCleared(): void {
  for (const listener of sessionListeners) {
    listener({ type: "cleared" });
  }
}

async function performBackendSync(
  accessToken: string,
  expiresAtMs: number,
  deps: SessionIntegrationDeps
): Promise<Extract<SessionLoadResult, { status: "authenticated" }>> {
  const syncProfile = deps.syncProfileFn ?? syncUserProfile;
  const loadMemberships = deps.fetchMembershipsFn ?? fetchMyMemberships;

  const { user, requestId } = await syncProfile(
    accessToken,
    {},
    deps.apiOptions
  );
  const { items: memberships, requestId: membershipsReqId } =
    await loadMemberships(accessToken, deps.apiOptions);

  return {
    status: "authenticated",
    accessToken,
    user,
    memberships,
    expiresAtMs,
    requestId: membershipsReqId ?? requestId
  };
}

async function syncWithBackend(
  accessToken: string,
  expiresAtMs: number,
  authAdapter: CognitoAuthAdapter,
  deps: SessionIntegrationDeps,
  options: { allowRefreshOn401: boolean }
): Promise<SessionLoadResult> {
  try {
    return await performBackendSync(accessToken, expiresAtMs, deps);
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.status === 401) {
        if (options.allowRefreshOn401 && authAdapter.refreshSession) {
          let refreshed: CognitoAuthSession | null = null;
          try {
            refreshed = await authAdapter.refreshSession();
          } catch (refreshError) {
            return {
              status: "error",
              code:
                refreshError instanceof AuthServiceError
                  ? refreshError.code
                  : "NETWORK_ERROR",
              message:
                refreshError instanceof Error
                  ? refreshError.message
                  : "Unable to refresh your Cognito session right now."
            };
          }

          if (refreshed?.accessToken) {
            try {
              return await performBackendSync(
                refreshed.accessToken,
                refreshed.expiresAtMs,
                deps
              );
            } catch (retryError) {
              if (retryError instanceof ApiError && retryError.status !== 401) {
                return {
                  status: "error",
                  code: retryError.code,
                  message: retryError.message,
                  requestId: retryError.requestId
                };
              }
              if (!(retryError instanceof ApiError)) {
                return {
                  status: "error",
                  code: "NETWORK_ERROR",
                  message:
                    "Unable to synchronize your WarmBridge session with the backend."
                };
              }
            }
          }
        }

        await authAdapter.signOut();
        return {
          status: "expired",
          message:
            "Your Cognito session has expired or is no longer valid. Please sign in again."
        };
      }

      return {
        status: "error",
        code: error.code,
        message: error.message,
        requestId: error.requestId
      };
    }

    return {
      status: "error",
      code: "NETWORK_ERROR",
      message: "Unable to synchronize your WarmBridge session with the backend."
    };
  }
}

export async function restoreAndSyncSession(
  deps: SessionIntegrationDeps = {}
): Promise<SessionLoadResult> {
  const authAdapter = deps.authAdapter ?? defaultCognitoAuthAdapter;
  if (!authAdapter.isConfigured()) {
    return { status: "unauthenticated" };
  }

  let cognitoSession: CognitoAuthSession | null = null;
  try {
    cognitoSession = await authAdapter.getValidSession();
  } catch (error) {
    return {
      status: "error",
      code:
        error instanceof AuthServiceError ? error.code : "NETWORK_ERROR",
      message:
        error instanceof Error
          ? error.message
          : "Unable to verify your local Cognito session."
    };
  }

  if (!cognitoSession) {
    return { status: "unauthenticated" };
  }

  const result = await syncWithBackend(
    cognitoSession.accessToken,
    cognitoSession.expiresAtMs,
    authAdapter,
    deps,
    { allowRefreshOn401: true }
  );

  if (result.status === "authenticated" && !deps.authAdapter) {
    notifySessionAuthenticated(result);
  } else if (result.status === "expired" && !deps.authAdapter) {
    notifySessionCleared();
  }

  return result;
}

export async function signInAndEstablishSession(
  credentials: { email: string; password: string },
  deps: SessionIntegrationDeps = {}
): Promise<SessionLoadResult> {
  const authAdapter = deps.authAdapter ?? defaultCognitoAuthAdapter;
  let cognitoSession: CognitoAuthSession;

  try {
    cognitoSession = await authAdapter.signIn(credentials);
  } catch (error) {
    if (error instanceof AuthServiceError) {
      return {
        status: "error",
        code: error.code,
        message: error.message
      };
    }

    return {
      status: "error",
      code: "UNKNOWN_ERROR",
      message: "Sign-in failed. Please try again."
    };
  }

  const result = await syncWithBackend(
    cognitoSession.accessToken,
    cognitoSession.expiresAtMs,
    authAdapter,
    deps,
    { allowRefreshOn401: false }
  );

  if (result.status !== "authenticated") {
    // Do not keep a stale local Cognito session if backend verification fails.
    await authAdapter.signOut();
    if (!deps.authAdapter) {
      notifySessionCleared();
    }
  } else if (!deps.authAdapter) {
    notifySessionAuthenticated(result);
  }

  return result;
}

export async function clearSession(
  authAdapter: CognitoAuthAdapter = defaultCognitoAuthAdapter
): Promise<void> {
  await authAdapter.signOut();
  if (authAdapter === defaultCognitoAuthAdapter) {
    notifySessionCleared();
  }
}
