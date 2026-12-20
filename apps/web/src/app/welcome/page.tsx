"use client";
import {NotificationBell} from "@/components/live/realtime";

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
  Truck,
  UserCircle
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
import {
  formatRoleDisplayName,
  resolveEffectiveAccountCapabilities
} from "@/lib/effective-role";

export default function WelcomePage() {
  const router = useRouter();
  const sessionState = useAuthenticatedSession();
  const caps = resolveEffectiveAccountCapabilities(sessionState.memberships);

  const isSuperAdmin = caps.activeSpecializedRoles.includes("SUPER_ADMIN");
  const activeNgoAdmins = caps.activeSpecializedMemberships.filter(
    (m) => m.role === "NGO_ADMIN"
  );
  const activeOperationalOthers = caps.activeSpecializedMemberships.filter(
    (m) => m.role !== "SUPER_ADMIN" && m.role !== "NGO_ADMIN"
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
          <NotificationBell/>
            {sessionState.status === "authenticated" ? (
              <StatusPill
                tone="success"
                icon={ShieldCheck}
                label="Email Verified"
              />
            ) : null}
            {sessionState.status === "authenticated" &&
            (caps.isMultiSpecializedRole || !caps.hasSpecializedRole) ? (
              <Link
                href="/workspaces"
                className={buttonVariants({ variant: "outline", size: "compact" })}
              >
                <span>Workspaces</span>
              </Link>
            ) : null}
            {sessionState.status === "authenticated" &&
            caps.hasSpecializedRole ? (
              <Link
                href={caps.defaultWorkspaceHref}
                className={buttonVariants({ variant: "default", size: "compact" })}
              >
                <span>Open Workspace</span>
              </Link>
            ) : null}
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
                  ? "Your Super Admin platform authority is active. Use the governance panel below to review applications and platform audit logs."
                  : activeNgoAdmins.length > 0
                    ? "Your approved NGO Admin workspace is active. Manage your NGO's centres, shelters, volunteers, and blanket operations below."
                    : caps.hasSpecializedRole
                      ? `Your active ${caps.activeSpecializedRoles.map(formatRoleDisplayName).join(", ")} role is ready. Open your assigned workspace below.`
                      : "Your identity is active with default Donor permissions."}
              </p>
              <div className="pt-wb-xs flex flex-wrap items-center gap-wb-sm">
                <Link
                  href="/profile"
                  className={buttonVariants({
                    variant: "outline",
                    size: "action"
                  })}
                >
                  <UserCircle size={ICON_SIZES.ui} aria-hidden="true" />
                  <span>My Profile</span>
                </Link>
              </div>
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
                  Manage your NGO&apos;s multiple collection centres, private
                  shelters, volunteers, blanket inventory, shelter allocations,
                  and financial oversight from your organisation dashboard.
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
                      <Link
                        href={`/ngo/shelters?orgId=${encodeURIComponent(ngo.organisationId)}`}
                        className={buttonVariants({ variant: "outline", size: "action" })}
                      >
                        <span>Manage Shelters</span>
                      </Link>
                    </React.Fragment>
                  ))}
                  {caps.isMultiSpecializedRole ? (
                    <Link
                      href="/workspaces"
                      className={buttonVariants({ variant: "outline", size: "action" })}
                    >
                      <span>Switch Workspace</span>
                    </Link>
                  ) : null}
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

            {activeOperationalOthers.length > 0 ? (
              <Card
                padding="feature"
                elevation="default"
                spacing="tight"
                className="border-primary-blue bg-light-surface"
              >
                <div className="flex flex-wrap items-center justify-between gap-wb-sm">
                  <div>
                    <span className="text-label-sm uppercase tracking-wider text-primary-blue">
                      Assigned Operational Workspace
                    </span>
                    <h2 className="text-headline-md text-light-on-surface">
                      {activeOperationalOthers
                        .map((m) => formatRoleDisplayName(m.role))
                        .join(" • ")}
                    </h2>
                  </div>
                  <StatusPill tone="success" label="ACTIVE ROLE" />
                </div>
                <div className="flex flex-wrap gap-wb-sm pt-wb-xs">
                  {activeOperationalOthers.map((m) => (
                    <Link
                      key={m.membershipId}
                      href={resolveMembershipTarget(
                        m.role,
                        m.organisationId,
                        m.scopeId
                      )}
                      className={buttonVariants({
                        variant: "default",
                        size: "action"
                      })}
                    >
                      <span>
                        Open {formatRoleDisplayName(m.role)} Workspace
                      </span>
                      <ArrowRight size={ICON_SIZES.ui} aria-hidden="true" />
                    </Link>
                  ))}
                </div>
              </Card>
            ) : null}

            <AlertBanner
              tone="info"
              icon={ShieldAlert}
              title="Role governance enforced on backend"
            >
              {caps.hasSpecializedRole
                ? "Specialized role accounts operate strictly within their verified operational permissions."
                : "Creating an account signs you up as a regular Donor. Volunteer access requires partner NGO approval, and NGO workspaces require Super Admin verification."}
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
                  {!caps.hasSpecializedRole ? (
                    <StatusPill tone="primary" label="Effective Role: DONOR" />
                  ) : (
                    <StatusPill
                      tone="info"
                      label={`Effective Role: ${caps.effectiveAccountRole}`}
                    />
                  )}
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

            {!caps.hasSpecializedRole ? (
              <>
                <div className="flex flex-col gap-wb-sm">
                  <h2 className="text-headline-md text-light-on-surface">
                    Choose Your WarmBridge Path
                  </h2>
                  <p className="text-body-sm text-light-on-surface-muted">
                    Use your personal Donor account to donate blankets or funds,
                    apply to become a volunteer, or submit your first NGO
                    application.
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
