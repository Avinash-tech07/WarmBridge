"use client";
import {fetchMyMemberships} from "@/lib/api-client";

import * as React from "react";
import type { MembershipSummary, UserProfile } from "@/lib/api-client";
import {
  clearSession,
  restoreAndSyncSession,
  subscribeSessionEvents,
  type SessionLoadResult
} from "@/lib/session";

export type SharedAuthSessionState =
  | { status: "loading" }
  | {
      status: "authenticated";
      accessToken: string;
      user: UserProfile;
      memberships: MembershipSummary[];
      avatarUrl: string | null;
      avatarExpiresAt: string | null;
      expiresAtMs: number;
    }
  | { status: "unauthenticated" }
  | { status: "expired"; message: string }
  | { status: "error"; message: string };

interface AuthSessionContextValue {
  refreshRoles:()=>Promise<void>;
  state: SharedAuthSessionState;
  ensureSession: (options?: { force?: boolean }) => Promise<void>;
  reload: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthSessionContext = React.createContext<AuthSessionContextValue | null>(
  null
);

const TOKEN_REFRESH_LEAD_MS = 60_000;

function mapLoadResultToSharedState(
  result: SessionLoadResult
): SharedAuthSessionState {
  if (result.status === "authenticated") {
    return {
      status: "authenticated",
      accessToken: result.accessToken,
      user: result.user,
      memberships: result.memberships,
      avatarUrl: result.avatarUrl ?? null,
      avatarExpiresAt: result.avatarExpiresAt ?? null,
      expiresAtMs: result.expiresAtMs
    };
  }
  if (result.status === "expired") {
    return { status: "expired", message: result.message };
  }
  if (result.status === "error") {
    return { status: "error", message: result.message };
  }
  return { status: "unauthenticated" };
}

export function AuthSessionProvider({
  children
}: {
  children: React.ReactNode;
}) {
  const [state, setState] = React.useState<SharedAuthSessionState>({
    status: "loading"
  });
  const stateRef = React.useRef<SharedAuthSessionState>(state);
  const inFlightRef = React.useRef<Promise<void> | null>(null);
  const mountedRef = React.useRef(true);

  const commitState = React.useCallback((next: SharedAuthSessionState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  React.useEffect(() => {
    stateRef.current = state;
  }, [state]);

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const ensureSession = React.useCallback(
    async (options?: { force?: boolean }) => {
      const current = stateRef.current;
      const force = options?.force === true;

      if (
        !force &&
        current.status === "authenticated" &&
        current.expiresAtMs > Date.now() + TOKEN_REFRESH_LEAD_MS
      ) {
        return;
      }

      if (inFlightRef.current && !force) {
        return inFlightRef.current;
      }

      if (force || current.status !== "authenticated") {
        if (current.status !== "authenticated" || force) {
          commitState({ status: "loading" });
        }
      }

      const task = (async () => {
        let result = await restoreAndSyncSession();
        // Retry once transparently on transient network/cold-start failure.
        if (result.status === "error" && result.code === "NETWORK_ERROR") {
          await new Promise((resolve) => setTimeout(resolve, 600));
          result = await restoreAndSyncSession();
        }
        if (!mountedRef.current) return;
        commitState(mapLoadResultToSharedState(result));
      })().finally(() => {
        if (inFlightRef.current === task) {
          inFlightRef.current = null;
        }
      });

      inFlightRef.current = task;
      return task;
    },
    [commitState]
  );

  const roleSequence=React.useRef(0);
  const refreshRoles=React.useCallback(async()=>{
    const current=stateRef.current;
    if(current.status!=="authenticated")return;
    const seq=++roleSequence.current;
    try{
      const {items}=await fetchMyMemberships(current.accessToken);
      const latest=stateRef.current;
      if(mountedRef.current && seq===roleSequence.current && latest.status==="authenticated" && current.accessToken===latest.accessToken && JSON.stringify(items)!==JSON.stringify(latest.memberships)){
        commitState({...latest,memberships:items});
      }
    }catch{/* Revalidate on reconnect or focus. */}
  },[commitState]);

  const reload = React.useCallback(async () => {
    await ensureSession({ force: true });
  }, [ensureSession]);

  const signOut = React.useCallback(async () => {
    await clearSession();
    if (mountedRef.current) {
      commitState({ status: "unauthenticated" });
    }
  }, [commitState]);

  React.useEffect(() => {
    void ensureSession();

    const unsubscribe = subscribeSessionEvents((event) => {
      if (!mountedRef.current) return;
      if (event.type === "cleared") {
        commitState({ status: "unauthenticated" });
      } else if (event.type === "authenticated" && event.session) {
        commitState({
          status: "authenticated",
          accessToken: event.session.accessToken,
          user: event.session.user,
          memberships: event.session.memberships,
          avatarUrl: event.session.avatarUrl ?? null,
          avatarExpiresAt: event.session.avatarExpiresAt ?? null,
          expiresAtMs: event.session.expiresAtMs
        });
      }
    });

    const handleStorage = (event: StorageEvent) => {
      if (
        event.key &&
        event.key.startsWith("CognitoIdentityServiceProvider.")
      ) {
        void ensureSession({ force: true });
      }
    };

    window.addEventListener("storage", handleStorage);
    return () => {
      unsubscribe();
      window.removeEventListener("storage", handleStorage);
    };
  }, [commitState, ensureSession]);

  const value = React.useMemo<AuthSessionContextValue>(
    () => ({
      state,
      refreshRoles,ensureSession,
      reload,
      signOut
    }),
    [state, ensureSession, reload, signOut,refreshRoles]
  );

  return (
    <AuthSessionContext.Provider value={value}>
      {children}
    </AuthSessionContext.Provider>
  );
}

export function useOptionalAuthSession(): AuthSessionContextValue | null {
  return React.useContext(AuthSessionContext);
}
