"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  Building2,
  Loader2,
  LogOut,
  MailPlus,
  PackagePlus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Truck
} from "lucide-react";
import { PublicPageContainer } from "@/components/layout/containers";
import { WarmBridgeLogoMark } from "@/components/layout/public-header";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { StatusPill } from "@/components/shared/status-pill";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import {
  clearSession,
  restoreAndSyncSession,
  type SessionLoadResult
} from "@/lib/session";

export default function WelcomePage() {
  const router = useRouter();
  const [sessionState, setSessionState] = React.useState<
    SessionLoadResult | { status: "loading" }
  >({ status: "loading" });

  const loadSession = React.useCallback(async () => {
    setSessionState({ status: "loading" });
    const result = await restoreAndSyncSession();

    if (result.status === "unauthenticated") {
      router.replace("/login");
      return;
    }

    if (result.status === "expired") {
      router.replace("/login?expired=1");
      return;
    }

    setSessionState(result);
  }, [router]);

  React.useEffect(() => {
    let active = true;

    void restoreAndSyncSession().then((result) => {
      if (!active) return;

      if (result.status === "unauthenticated") {
        router.replace("/login");
        return;
      }

      if (result.status === "expired") {
        router.replace("/login?expired=1");
        return;
      }

      setSessionState(result);
    });

    return () => {
      active = false;
    };
  }, [router]);

  async function handleSignOut() {
    await clearSession();
    router.push("/login?signedOut=1");
  }

  return (
    <div className="flex min-h-screen flex-col justify-between bg-light-surface-subtle text-light-on-surface">
      <header className="h-16 border-b border-light-border bg-light-surface lg:h-20">
        <PublicPageContainer className="flex h-full items-center justify-between gap-wb-md">
          <Link
            href="/"
            className="flex items-center gap-wb-sm rounded-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bright-blue lg:gap-wb-md"
          >
            <WarmBridgeLogoMark size={36} />
            <span className="text-title-md text-primary-blue lg:text-title-lg">
              WarmBridge
            </span>
          </Link>

          <div className="flex items-center gap-wb-sm lg:gap-wb-md">
            {sessionState.status === "authenticated" ? (
              <StatusPill
                tone="success"
                icon={ShieldCheck}
                label="Email Verified"
              />
            ) : null}
            <Link
              href="/workspaces"
              className={buttonVariants({ variant: "outline", size: "compact" })}
            >
              <span>Workspaces</span>
            </Link>
            <Button
              type="button"
              variant="outline"
              size="compact"
              onClick={handleSignOut}
              className="gap-wb-xs"
            >
              <LogOut size={ICON_SIZES.badge} aria-hidden="true" />
              <span>Sign Out</span>
            </Button>
          </div>
        </PublicPageContainer>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-wb-xl px-wb-base py-wb-xl lg:gap-wb-2xl lg:px-wb-xl lg:py-wb-3xl">
        {sessionState.status === "loading" ? (
          <Card padding="feature" elevation="default" spacing="tight">
            <div className="flex items-center gap-wb-md text-body-md text-light-on-surface-muted">
              <Loader2
                size={ICON_SIZES.header}
                className="animate-spin text-primary-blue"
                aria-hidden="true"
              />
              <span>Restoring your verified WarmBridge session...</span>
            </div>
          </Card>
        ) : sessionState.status === "error" ? (
          <div className="flex flex-col gap-wb-md">
            <AlertBanner
              tone="error"
              icon={AlertCircle}
              title="Backend session synchronization failed"
            >
              <p>{sessionState.message}</p>
              {sessionState.requestId ? (
                <p className="mt-wb-xs text-label-sm">
                  Request ID:{" "}
                  <code className="font-mono">{sessionState.requestId}</code>
                </p>
              ) : null}
            </AlertBanner>
            <div className="flex flex-wrap gap-wb-sm">
              <Button
                type="button"
                variant="default"
                size="action"
                onClick={() => void loadSession()}
                className="gap-wb-xs"
              >
                <RefreshCw size={ICON_SIZES.ui} aria-hidden="true" />
                <span>Retry Sync</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="action"
                onClick={handleSignOut}
              >
                Sign Out
              </Button>
            </div>
          </div>
        ) : sessionState.status === "authenticated" ? (
          <>
            <div className="flex max-w-3xl flex-col gap-wb-sm">
              <span className="text-label-sm uppercase tracking-wider text-primary-blue">
                Account Ready
              </span>
              <h1 className="text-display-lg-mobile lg:text-display-lg text-light-on-surface">
                Welcome to WarmBridge, {sessionState.user.name}
              </h1>
              <p className="text-body-md lg:text-body-lg text-light-on-surface-muted">
                Signed in as{" "}
                <strong className="font-semibold text-light-on-surface">
                  {sessionState.user.email}
                </strong>
                . Your identity is active with default Donor permissions.
              </p>
            </div>

            <AlertBanner
              tone="info"
              icon={ShieldAlert}
              title="Role governance enforced on backend"
            >
              Volunteer access requires partner NGO approval, and NGO
              organisation workspaces require Super Admin platform verification
              before operational routes become active.
            </AlertBanner>

            <Card padding="standard" elevation="default" spacing="tight">
              <div className="flex flex-wrap items-center justify-between gap-wb-sm">
                <h2 className="text-title-lg text-light-on-surface">
                  Synchronized Profile &amp; Active Memberships
                </h2>
                <StatusPill tone="primary" label="Default Context: DONOR" />
              </div>

              {sessionState.memberships.length === 0 ? (
                <p className="text-body-sm text-light-on-surface-muted">
                  No organisation, centre, shelter, volunteer, or platform
                  memberships assigned yet. Operating safely in default Donor
                  context.
                </p>
              ) : (
                <ul className="flex flex-col gap-wb-sm">
                  {sessionState.memberships.map((m) => (
                    <li
                      key={m.membershipId}
                      className="flex flex-wrap items-center justify-between gap-wb-sm rounded-md border border-light-border bg-light-surface-subtle px-wb-base py-wb-md"
                    >
                      <div className="flex flex-col">
                        <span className="text-title-md text-light-on-surface">
                          {m.role} • {m.organisationId}
                        </span>
                        <span className="text-body-sm text-light-on-surface-muted">
                          Scope: {m.scopeType} ({m.scopeId})
                        </span>
                      </div>
                      <StatusPill tone="success" label={m.status} />
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <div className="grid grid-cols-1 gap-wb-lg lg:grid-cols-3">
              <Card
                padding="feature"
                elevation="default"
                spacing="relaxed"
                className="justify-between"
              >
                <div className="flex flex-col gap-wb-md">
                  <div className="flex items-center justify-between">
                    <div className="flex h-12 w-12 items-center justify-center rounded-md bg-primary-tint text-primary-blue">
                      <PackagePlus size={ICON_SIZES.feature} aria-hidden="true" />
                    </div>
                    <StatusPill tone="primary" label="Immediate Access" />
                  </div>
                  <h2 className="text-headline-md text-light-on-surface">
                    Donate Blankets
                  </h2>
                  <p className="text-body-md text-light-on-surface-muted">
                    Pledge winter blankets to approved NGO collection hubs and
                    follow inspection status.
                  </p>
                </div>
                <div className="flex flex-col gap-wb-sm border-t border-light-border pt-wb-base">
                  <Link
                    href="/donor/pledge"
                    className={cn(
                      buttonVariants({ variant: "default", size: "action" }),
                      "w-full justify-between"
                    )}
                  >
                    <span>Donate Blankets</span>
                    <ArrowRight size={ICON_SIZES.ui} aria-hidden="true" />
                  </Link>
                  <Link
                    href="/donor"
                    className="text-label-sm text-primary-blue hover:underline"
                  >
                    Open Donor Dashboard &amp; History
                  </Link>
                </div>
              </Card>

              <Card
                padding="feature"
                elevation="default"
                spacing="relaxed"
                className="justify-between"
              >
                <div className="flex flex-col gap-wb-md">
                  <div className="flex items-center justify-between">
                    <div className="flex h-12 w-12 items-center justify-center rounded-md bg-amber-tint text-on-amber-tint">
                      <Truck size={ICON_SIZES.feature} aria-hidden="true" />
                    </div>
                    <StatusPill tone="amber" label="Requires Approval" />
                  </div>
                  <h2 className="text-headline-md text-light-on-surface">
                    Become a Volunteer
                  </h2>
                  <p className="text-body-md text-light-on-surface-muted">
                    Apply to join an approved partner NGO and handle verified
                    blanket pickups.
                  </p>
                </div>
                <div className="flex flex-col gap-wb-sm border-t border-light-border pt-wb-base">
                  <Link
                    href="/volunteer/apply"
                    className={cn(
                      buttonVariants({ variant: "secondary", size: "action" }),
                      "w-full justify-between"
                    )}
                  >
                    <span>Apply as Volunteer</span>
                    <ArrowRight size={ICON_SIZES.ui} aria-hidden="true" />
                  </Link>
                  <Link
                    href="/invitations/accept"
                    className="inline-flex items-center gap-wb-xs text-label-sm text-primary-blue hover:underline"
                  >
                    <MailPlus size={ICON_SIZES.badge} aria-hidden="true" />
                    <span>Have an invitation token? Accept here</span>
                  </Link>
                </div>
              </Card>

              <Card
                padding="feature"
                elevation="default"
                spacing="relaxed"
                className="justify-between"
              >
                <div className="flex flex-col gap-wb-md">
                  <div className="flex items-center justify-between">
                    <div className="flex h-12 w-12 items-center justify-center rounded-md bg-bright-blue-tint text-on-bright-blue-tint">
                      <Building2 size={ICON_SIZES.feature} aria-hidden="true" />
                    </div>
                    <StatusPill tone="berry" label="Platform Review" />
                  </div>
                  <h2 className="text-headline-md text-light-on-surface">
                    Register Your NGO
                  </h2>
                  <p className="text-body-md text-light-on-surface-muted">
                    Submit organisation details for Super Admin review to manage
                    centres and shelters.
                  </p>
                </div>
                <div className="flex flex-col gap-wb-sm border-t border-light-border pt-wb-base">
                  <Link
                    href="/ngo/apply"
                    className={cn(
                      buttonVariants({ variant: "outline", size: "action" }),
                      "w-full justify-between text-primary-blue"
                    )}
                  >
                    <span>Submit NGO Application</span>
                    <ArrowRight size={ICON_SIZES.ui} aria-hidden="true" />
                  </Link>
                  <Link
                    href="/ngo/application"
                    className="text-label-sm text-primary-blue hover:underline"
                  >
                    Track existing NGO application
                  </Link>
                </div>
              </Card>
            </div>
          </>
        ) : null}
      </main>

      <footer className="mx-auto w-full max-w-6xl border-t border-light-border px-wb-base py-wb-lg text-center lg:px-wb-xl">
        <p className="text-body-sm text-light-on-surface-muted">
          WarmBridge Humanitarian Relief Coordination • Single Identity
          Session
        </p>
      </footer>
    </div>
  );
}
