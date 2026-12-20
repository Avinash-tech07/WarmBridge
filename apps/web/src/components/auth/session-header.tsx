"use client";
import {NotificationBell} from "@/components/live/realtime";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOut, ArrowLeftRight, UserCircle } from "lucide-react";
import { useOptionalAuthSession } from "@/components/auth/auth-session-provider";
import { PublicPageContainer } from "@/components/layout/containers";
import { WarmBridgeLogoMark } from "@/components/layout/public-header";
import { ICON_SIZES } from "@/components/shared/icon";
import { UserAvatar } from "@/components/shared/user-avatar";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  clearSession,
  getSafeRedirectTarget,
  restoreAndSyncSession,
  type SessionLoadResult
} from "@/lib/session";

export interface AuthenticatedContextState {
  status: "loading" | "authenticated" | "error";
  accessToken?: string;
  user?: Extract<SessionLoadResult, { status: "authenticated" }>["user"];
  memberships?: Extract<
    SessionLoadResult,
    { status: "authenticated" }
  >["memberships"];
  avatarUrl?: string | null;
  avatarExpiresAt?: string | null;
  expiresAtMs?: number;
  errorMessage?: string;
}

export function useAuthenticatedSession(): AuthenticatedContextState & {
  reload: () => Promise<void>;
} {
  const router = useRouter();
  const pathname = usePathname();
  const sharedAuth = useOptionalAuthSession();
  const [fallbackState, setFallbackState] =
    React.useState<AuthenticatedContextState>({
      status: "loading"
    });

  const buildLoginRedirectUrl = React.useCallback(
    (expired?: boolean) => {
      const search =
        typeof window !== "undefined" ? window.location.search : "";
      const candidate = `${pathname ?? ""}${search}`;
      const safeNext = getSafeRedirectTarget(candidate);
      const qs = new URLSearchParams();
      if (expired) {
        qs.set("expired", "1");
      }
      if (safeNext) {
        qs.set("next", safeNext);
      }
      const query = qs.toString();
      return query ? `/login?${query}` : "/login";
    },
    [pathname]
  );

  const loadFallback = React.useCallback(async () => {
    setFallbackState({ status: "loading" });
    const sessionRes = await restoreAndSyncSession();
    if (sessionRes.status === "unauthenticated") {
      router.replace(buildLoginRedirectUrl(false));
      return;
    }
    if (sessionRes.status === "expired") {
      router.replace(buildLoginRedirectUrl(true));
      return;
    }
    if (sessionRes.status === "error") {
      setFallbackState({ status: "error", errorMessage: sessionRes.message });
      return;
    }

    setFallbackState({
      status: "authenticated",
      accessToken: sessionRes.accessToken,
      user: sessionRes.user,
      memberships: sessionRes.memberships,
      avatarUrl: sessionRes.avatarUrl ?? null,
      avatarExpiresAt: sessionRes.avatarExpiresAt ?? null,
      expiresAtMs: sessionRes.expiresAtMs
    });
  }, [buildLoginRedirectUrl, router]);

  React.useEffect(() => {
    if (sharedAuth) {
      if (sharedAuth.state.status === "unauthenticated") {
        router.replace(buildLoginRedirectUrl(false));
      } else if (sharedAuth.state.status === "expired") {
        router.replace(buildLoginRedirectUrl(true));
      } else {
        void sharedAuth.ensureSession();
      }
      return;
    }

    let active = true;
    void restoreAndSyncSession().then((sessionRes) => {
      if (!active) return;
      if (sessionRes.status === "unauthenticated") {
        router.replace(buildLoginRedirectUrl(false));
        return;
      }
      if (sessionRes.status === "expired") {
        router.replace(buildLoginRedirectUrl(true));
        return;
      }
      if (sessionRes.status === "error") {
        setFallbackState({ status: "error", errorMessage: sessionRes.message });
        return;
      }

      setFallbackState({
        status: "authenticated",
        accessToken: sessionRes.accessToken,
        user: sessionRes.user,
        memberships: sessionRes.memberships,
        avatarUrl: sessionRes.avatarUrl ?? null,
        avatarExpiresAt: sessionRes.avatarExpiresAt ?? null,
        expiresAtMs: sessionRes.expiresAtMs
      });
    });

    return () => {
      active = false;
    };
  }, [buildLoginRedirectUrl, router, sharedAuth]);

  if (sharedAuth) {
    const shared = sharedAuth.state;
    if (shared.status === "authenticated") {
      return {
        status: "authenticated",
        accessToken: shared.accessToken,
        user: shared.user,
        memberships: shared.memberships,
        avatarUrl: shared.avatarUrl ?? null,
        avatarExpiresAt: shared.avatarExpiresAt ?? null,
        expiresAtMs: shared.expiresAtMs,
        reload: sharedAuth.reload
      };
    }
    if (shared.status === "error") {
      return {
        status: "error",
        errorMessage: shared.message,
        reload: sharedAuth.reload
      };
    }
    return {
      status: "loading",
      reload: sharedAuth.reload
    };
  }

  return { ...fallbackState, reload: loadFallback };
}

export function WorkspaceTopBar({
  userName,
  userEmail,
  rightLinkHref = "/workspaces",
  rightLinkLabel = "Switch Workspace"
}: {
  userName?: string;
  userEmail?: string;
  rightLinkHref?: string;
  rightLinkLabel?: string;
}) {
  const router = useRouter();
  const sharedAuth = useOptionalAuthSession();
  const authUser =
    sharedAuth?.state.status === "authenticated" ? sharedAuth.state.user : null;
  const authAvatarUrl =
    sharedAuth?.state.status === "authenticated"
      ? sharedAuth.state.avatarUrl
      : null;
  const effectiveName = authUser?.name || userName;
  const effectiveEmail = authUser?.email || userEmail;

  async function handleSignOut() {
    await clearSession();
    router.push("/login?signedOut=1");
  }

  return (
    <header className="h-16 border-b border-light-border bg-light-surface lg:h-20">
      <PublicPageContainer className="flex h-full items-center justify-between gap-wb-sm lg:gap-wb-md">
        <Link
          href="/"
          className="flex items-center gap-wb-sm rounded-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bright-blue lg:gap-wb-md"
        >
          <WarmBridgeLogoMark size={34} />
          <span className="text-title-md text-primary-blue lg:text-title-lg">
            WarmBridge
          </span>
        </Link>

        <div className="flex items-center gap-wb-sm lg:gap-wb-md">
          <NotificationBell/>
          {effectiveName && effectiveEmail ? (
            <Link
              href="/profile"
              className="flex items-center gap-wb-sm rounded-btn px-wb-xs py-wb-xs transition-colors hover:bg-primary-tint/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bright-blue"
            >
              <UserAvatar
                size="sm"
                name={effectiveName}
                email={effectiveEmail}
                avatarUrl={authAvatarUrl}
              />
              <div className="hidden flex-col items-start sm:flex">
                <span className="text-label-md text-light-on-surface">
                  {effectiveName}
                </span>
                <span className="text-body-sm text-light-on-surface-muted">
                  {effectiveEmail}
                </span>
              </div>
            </Link>
          ) : (
            <Link
              href="/profile"
              className={buttonVariants({ variant: "ghost", size: "compact" })}
            >
              <UserCircle size={ICON_SIZES.badge} aria-hidden="true" />
              <span className="hidden sm:inline">My Profile</span>
            </Link>
          )}

          <Link
            href={rightLinkHref}
            className={buttonVariants({ variant: "outline", size: "compact" })}
          >
            <ArrowLeftRight size={ICON_SIZES.badge} aria-hidden="true" />
            <span className="hidden sm:inline">{rightLinkLabel}</span>
            <span className="sm:hidden">Workspaces</span>
          </Link>

          <Button
            type="button"
            variant="destructive-outline"
            size="compact"
            onClick={() => void handleSignOut()}
            aria-label="Sign Out"
            className="gap-wb-xs"
          >
            <LogOut size={ICON_SIZES.badge} aria-hidden="true" />
            <span className="hidden sm:inline">Sign Out</span>
          </Button>
        </div>
      </PublicPageContainer>
    </header>
  );
}
