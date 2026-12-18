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

async function syncWithBackend(
  accessToken: string,
  expiresAtMs: number,
  authAdapter: CognitoAuthAdapter,
  deps: SessionIntegrationDeps
): Promise<SessionLoadResult> {
  const syncProfile = deps.syncProfileFn ?? syncUserProfile;
  const loadMemberships = deps.fetchMembershipsFn ?? fetchMyMemberships;

  try {
    const { user, requestId } = await syncProfile(
      accessToken,
      {},
      deps.apiOptions
    );
    const { items: memberships, requestId: membershipsReqId } =
      await loadMemberships(accessToken, deps.apiOptions);

    return {
      status: "authenticated",
      user,
      memberships,
      expiresAtMs,
      requestId: membershipsReqId ?? requestId
    };
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.status === 401) {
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

  const cognitoSession = await authAdapter.getValidSession();
  if (!cognitoSession) {
    return { status: "unauthenticated" };
  }

  return syncWithBackend(
    cognitoSession.accessToken,
    cognitoSession.expiresAtMs,
    authAdapter,
    deps
  );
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
    deps
  );

  if (result.status !== "authenticated") {
    // Do not keep a stale local Cognito session if backend verification fails.
    await authAdapter.signOut();
  }

  return result;
}

export async function clearSession(
  authAdapter: CognitoAuthAdapter = defaultCognitoAuthAdapter
): Promise<void> {
  await authAdapter.signOut();
}
