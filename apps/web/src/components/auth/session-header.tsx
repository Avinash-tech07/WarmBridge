"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LogOut, ArrowLeftRight } from "lucide-react";
import { PublicPageContainer } from "@/components/layout/containers";
import { WarmBridgeLogoMark } from "@/components/layout/public-header";
import { ICON_SIZES } from "@/components/shared/icon";
import { Button, buttonVariants } from "@/components/ui/button";
import { defaultCognitoAuthAdapter } from "@/lib/cognito-auth";
import {
  clearSession,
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
  errorMessage?: string;
}

export function useAuthenticatedSession(): AuthenticatedContextState & {
  reload: () => Promise<void>;
} {
  const router = useRouter();
  const [state, setState] = React.useState<AuthenticatedContextState>({
    status: "loading"
  });

  const load = React.useCallback(async () => {
    setState({ status: "loading" });
    const sessionRes = await restoreAndSyncSession();
    if (sessionRes.status === "unauthenticated") {
      router.replace("/login");
      return;
    }
    if (sessionRes.status === "expired") {
      router.replace("/login?expired=1");
      return;
    }
    if (sessionRes.status === "error") {
      setState({ status: "error", errorMessage: sessionRes.message });
      return;
    }

    const cognitoSession = await defaultCognitoAuthAdapter.getValidSession();
    if (!cognitoSession) {
      router.replace("/login");
      return;
    }

    setState({
      status: "authenticated",
      accessToken: cognitoSession.accessToken,
      user: sessionRes.user,
      memberships: sessionRes.memberships
    });
  }, [router]);

  React.useEffect(() => {
    let active = true;
    void restoreAndSyncSession().then(async (sessionRes) => {
      if (!active) return;
      if (sessionRes.status === "unauthenticated") {
        router.replace("/login");
        return;
      }
      if (sessionRes.status === "expired") {
        router.replace("/login?expired=1");
        return;
      }
      if (sessionRes.status === "error") {
        setState({ status: "error", errorMessage: sessionRes.message });
        return;
      }

      const cognitoSession = await defaultCognitoAuthAdapter.getValidSession();
      if (!active) return;
      if (!cognitoSession) {
        router.replace("/login");
        return;
      }

      setState({
        status: "authenticated",
        accessToken: cognitoSession.accessToken,
        user: sessionRes.user,
        memberships: sessionRes.memberships
      });
    });

    return () => {
      active = false;
    };
  }, [router]);

  return { ...state, reload: load };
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
          {userName && userEmail ? (
            <div className="hidden flex-col items-end sm:flex">
              <span className="text-label-md text-light-on-surface">
                {userName}
              </span>
              <span className="text-body-sm text-light-on-surface-muted">
                {userEmail}
              </span>
            </div>
          ) : null}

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
