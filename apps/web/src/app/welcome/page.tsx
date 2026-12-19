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
import {
  useAuthenticatedSession
} from "@/components/auth/session-header";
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
  resolveMembershipTarget
} from "@/lib/session";

export default function WelcomePage() {
  const router = useRouter();
  const sessionState = useAuthenticatedSession();

  const activeMemberships = (sessionState.memberships ?? []).filter(
    (m) => m.status === "ACTIVE"
  );
  const isSuperAdmin = activeMemberships.some((m) => m.role === "SUPER_ADMIN");
  const activeNgoAdmins = activeMemberships.filter((m) => m.role === "NGO_ADMIN");
  const hasOperationalRole = activeMemberships.some(
    (m) => m.role !== "DONOR" && m.role !== "APPLICANT"
  );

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
              <p>{sessionState.errorMessage}</p>
            </AlertBanner>
            <div className="flex flex-wrap gap-wb-sm">
              <Button
                type="button"
                variant="default"
                size="action"
                onClick={() => void sessionState.reload()}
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
        ) : sessionState.status === "authenticated" && sessionState.user ? (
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
                .{" "}
                {isSuperAdmin
                  ? "Your Super Admin platform authority is active. Use the governance panel below or Switch Workspace for other roles."
                  : activeNgoAdmins.length > 0
                    ? "Your approved NGO Admin workspace is active. Use the NGO panel below to manage centres and operations, or switch to Personal Donor mode anytime."
                    : "Your identity is active with default Donor permissions."}
              </p>
            </div>

            {activeNgoAdmins.length > 0 ? (
              <Card
                padding="feature"
                elevation="default"
                spacing="tight"
                className="border-primary-blue bg-light-surface"
              >
                <div className="flex flex-wrap items-center justify-between gap-wb-sm">
                  <div className="flex items-center gap-wb-sm">
                    <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary-tint text-primary-blue">
                      <Building2 size={ICON_SIZES.header} aria-hidden="true" />
                    </div>
                    <div>
                      <span className="text-label-sm uppercase tracking-wider text-primary-blue">
                        Approved Organisation Workspace
                      </span>
                      <h2 className="text-headline-md text-light-on-surface">
                        NGO Admin Command Dashboard
                      </h2>
                    </div>
                  </div>
                  <StatusPill tone="success" label="NGO_ADMIN ACTIVE" />
                </div>
                <p className="text-body-md text-light-on-surface-muted">
                  Manage your NGO&apos;s collection centres, shelters, volunteers,
                  blanket inventory, shelter allocations, and financial ledger
                  separately from personal Donor activities.
                </p>
                <div className="flex flex-wrap gap-wb-sm pt-wb-xs">
                  {activeNgoAdmins.map((ngo) => (
                    <React.Fragment key={ngo.membershipId}>
                      <Link
                        href={`/ngo/overview?orgId=${encodeURIComponent(ngo.organisationId)}`}
                        className={buttonVariants({ variant: "default", size: "action" })}
                      >
                        <span>Open NGO Overview ({ngo.organisationId})</span>
                        <ArrowRight size={ICON_SIZES.ui} aria-hidden="true" />
                      </Link>
                      <Link
                        href={`/ngo/centres?orgId=${encodeURIComponent(ngo.organisationId)}`}
                        className={buttonVariants({ variant: "secondary", size: "action" })}
                      >
                        <span>Manage Collection Centres</span>
                      </Link>
                    </React.Fragment>
                  ))}
                  <Link
                    href="/workspaces"
                    className={buttonVariants({ variant: "outline", size: "action" })}
                  >
                    <span>Switch Workspace</span>
                  </Link>
                </div>
              </Card>
            ) : null}

            {isSuperAdmin ? (
              <Card
                padding="feature"
                elevation="default"
                spacing="tight"
                className="border-deep-berry bg-light-surface"
              >
                <div className="flex flex-wrap items-center justify-between gap-wb-sm">
                  <div className="flex items-center gap-wb-sm">
                    <div className="flex h-10 w-10 items-center justify-center rounded-md bg-raspberry-tint text-deep-berry">
                      <ShieldCheck size={ICON_SIZES.header} aria-hidden="true" />
                    </div>
                    <div>
                      <span className="text-label-sm uppercase tracking-wider text-deep-berry">
                        Platform Governance Ready
                      </span>
                      <h2 className="text-headline-md text-light-on-surface">
                        Super Admin Control Panel
                      </h2>
                    </div>
                  </div>
                  <StatusPill tone="berry" icon={ShieldCheck} label="SUPER_ADMIN ACTIVE" />
                </div>
                <p className="text-body-md text-light-on-surface-muted">
                  Review submitted NGO registration applications, verify private
                  organisation documents, approve or reject applicants, and monitor
                  platform audit logs.
                </p>
                <div className="flex flex-wrap gap-wb-sm pt-wb-xs">
                  <Link
                    href="/admin"
                    className={buttonVariants({ variant: "default", size: "action" })}
                  >
                    <span>Open Super Admin Dashboard</span>
                    <ArrowRight size={ICON_SIZES.ui} aria-hidden="true" />
                  </Link>
                  <Link
                    href="/admin/applications"
                    className={buttonVariants({ variant: "secondary", size: "action" })}
                  >
                    <span>Review Pending NGO Applications</span>
                  </Link>
                  <Link
                    href="/admin/organisations"
                    className={buttonVariants({ variant: "outline", size: "action" })}
                  >
                    <span>Organisations</span>
                  </Link>
                  <Link
                    href="/admin/audit"
                    className={buttonVariants({ variant: "outline", size: "action" })}
                  >
                    <span>Audit Logs</span>
                  </Link>
                </div>
              </Card>
            ) : null}

            <AlertBanner
              tone="info"
              icon={ShieldAlert}
              title="Role governance enforced on backend"
            >
              Creating an account signs you up as a regular user only. Volunteer
              access requires partner NGO approval, and NGO workspaces require
              submitting an NGO application plus Super Admin platform verification.
            </AlertBanner>

            <Card padding="standard" elevation="default" spacing="tight">
              <div className="flex flex-wrap items-center justify-between gap-wb-sm">
                <h2 className="text-title-lg text-light-on-surface">
                  Synchronized Profile &amp; Active Memberships
                </h2>
                <div className="flex flex-wrap gap-wb-xs">
                  {isSuperAdmin ? (
                    <StatusPill tone="berry" label="Platform Role: SUPER_ADMIN" />
                  ) : null}
                  {activeNgoAdmins.length > 0 ? (
                    <StatusPill tone="success" label="Approved Role: NGO_ADMIN" />
                  ) : null}
                  <StatusPill
                    tone="primary"
                    label={
                      hasOperationalRole
                        ? "Personal Donor Mode Available"
                        : "Default Context: DONOR"
                    }
                  />
                </div>
              </div>

              {(sessionState.memberships ?? []).length === 0 ? (
                <p className="text-body-sm text-light-on-surface-muted">
                  No organisation, centre, shelter, volunteer, or platform
                  memberships assigned yet. Operating safely in default Donor
                  context.
                </p>
              ) : (
                <ul className="flex flex-col gap-wb-sm">
                  {(sessionState.memberships ?? []).map((m) => (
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
                      <div className="flex flex-wrap items-center gap-wb-sm">
                        <StatusPill
                          tone={m.status === "ACTIVE" ? "success" : "amber"}
                          label={m.status}
                        />
                        {m.status === "ACTIVE" ? (
                          <Link
                            href={resolveMembershipTarget(
                              m.role,
                              m.organisationId,
                              m.scopeId
                            )}
                            className={buttonVariants({
                              variant: "outline",
                              size: "compact"
                            })}
                          >
                            <span>Open Workspace</span>
                            <ArrowRight size={ICON_SIZES.badge} aria-hidden="true" />
                          </Link>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <div className="flex flex-col gap-wb-sm">
              <h2 className="text-headline-md text-light-on-surface">
                {hasOperationalRole
                  ? "Personal Donor & New Onboarding Actions"
                  : "Choose Your WarmBridge Path"}
              </h2>
              <p className="text-body-sm text-light-on-surface-muted">
                Personal Donor pledges and payments remain strictly separated
                from NGO Admin and Super Admin governance workspaces.
              </p>
            </div>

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
                    Account signup only creates a personal user identity. Submit
                    your NGO application and documents for Super Admin review to
                    unlock NGO Admin, centre, and shelter workspaces.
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
