"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  Building2,
  HeartHandshake,
  Loader2,
  MailPlus,
  Plus,
  ShieldCheck,
  Truck,
  UserCircle
} from "lucide-react";
import {
  useAuthenticatedSession,
  WorkspaceTopBar
} from "@/components/auth/session-header";
import { PublicPageContainer } from "@/components/layout/containers";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { StatusPill } from "@/components/shared/status-pill";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  fetchMyOrganisationApplications,
  fetchMyVolunteerApplications,
  type OrganisationApplication,
  type VolunteerApplicationSummary
} from "@/lib/onboarding-api";
import { cn } from "@/lib/utils";
import { resolveMembershipTarget } from "@/lib/session";
import {
  formatRoleDisplayName,
  resolveEffectiveAccountCapabilities
} from "@/lib/effective-role";

export default function WorkspacesPage() {
  const session = useAuthenticatedSession();
  const caps = resolveEffectiveAccountCapabilities(session.memberships);
  const [orgApps, setOrgApps] = React.useState<OrganisationApplication[]>([]);
  const [volApps, setVolApps] = React.useState<VolunteerApplicationSummary[]>(
    []
  );
  const [appsReady, setAppsReady] = React.useState(false);
  const [appsError, setAppsError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (session.status !== "authenticated" || !session.accessToken) return;
    const token = session.accessToken;
    let active = true;

    void Promise.all([
      fetchMyOrganisationApplications(token),
      fetchMyVolunteerApplications(token)
    ])
      .then(
        ([myOrgs, myVols]) => {
          if (!active) return;
          setOrgApps(myOrgs);
          setVolApps(myVols);
          setAppsError(null);
          setAppsReady(true);
        },
        (err: unknown) => {
          if (!active) return;
          setAppsError(
            err instanceof Error
              ? err.message
              : "Unable to load application summaries."
          );
          setAppsReady(true);
        }
      );

    return () => {
      active = false;
    };
  }, [session.status, session.accessToken]);

  const loadingApps = session.status === "authenticated" && !appsReady;

  return (
    <div className="flex min-h-screen flex-col justify-between bg-light-surface-subtle text-light-on-surface">
      <WorkspaceTopBar
        userName={session.user?.name}
        userEmail={session.user?.email}
        rightLinkHref="/welcome"
        rightLinkLabel="Onboarding Home"
      />

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-wb-xl px-wb-base py-wb-xl lg:gap-wb-2xl lg:px-wb-xl lg:py-wb-3xl">
        {session.status === "loading" ? (
          <Card padding="feature" elevation="default" spacing="tight">
            <div className="flex items-center gap-wb-md text-body-md text-light-on-surface-muted">
              <Loader2
                size={ICON_SIZES.header}
                className="animate-spin text-primary-blue"
                aria-hidden="true"
              />
              <span>Loading your verified workspaces...</span>
            </div>
          </Card>
        ) : session.status === "error" ? (
          <AlertBanner
            tone="error"
            icon={AlertCircle}
            title="Session error"
          >
            <p>{session.errorMessage}</p>
            <Button
              type="button"
              variant="outline"
              size="compact"
              onClick={() => void session.reload()}
              className="mt-wb-sm"
            >
              Retry
            </Button>
          </AlertBanner>
        ) : (
          <>
            <div className="flex flex-col justify-between gap-wb-base md:flex-row md:items-end">
              <div className="flex flex-col gap-wb-sm">
                <span className="text-label-sm uppercase tracking-wider text-primary-blue">
                  Workspace Switcher
                </span>
                <h1 className="text-display-lg-mobile lg:text-display-lg text-light-on-surface">
                  Select a Workspace
                </h1>
                <p className="max-w-prose text-body-md text-light-on-surface-muted">
                  {caps.hasSpecializedRole
                    ? `Active specialized permissions (${caps.activeSpecializedRoles.map(formatRoleDisplayName).join(", ")}) determine your available workspaces. Personal Donor and onboarding paths are restricted.`
                    : "Choose your personal Donor workspace or track your submitted onboarding applications."}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-wb-sm">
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
                {!caps.hasSpecializedRole ? (
                  <>
                    <Link
                      href="/invitations/accept"
                      className={buttonVariants({
                        variant: "outline",
                        size: "action"
                      })}
                    >
                      <MailPlus size={ICON_SIZES.ui} aria-hidden="true" />
                      <span>Accept Invitation</span>
                    </Link>
                    <Link
                      href="/welcome"
                      className={buttonVariants({
                        variant: "outline",
                        size: "action"
                      })}
                    >
                      <Plus size={ICON_SIZES.ui} aria-hidden="true" />
                      <span>Request New Role</span>
                    </Link>
                  </>
                ) : null}
              </div>
            </div>

            {appsError ? (
              <AlertBanner tone="warning" icon={AlertCircle}>
                {appsError}
              </AlertBanner>
            ) : null}

            <div className="grid grid-cols-1 items-stretch gap-wb-lg lg:grid-cols-3">
              {/* Personal Donor Workspace (Donor accounts only) */}
              {!caps.hasSpecializedRole ? (
                <Card
                  padding="feature"
                  elevation="default"
                  spacing="relaxed"
                  className="justify-between"
                >
                  <div className="flex flex-col gap-wb-md">
                    <div className="flex items-center justify-between gap-wb-sm">
                      <div className="flex h-12 w-12 items-center justify-center rounded-md bg-primary-tint text-primary-blue">
                        <HeartHandshake
                          size={ICON_SIZES.feature}
                          aria-hidden="true"
                        />
                      </div>
                      <StatusPill tone="primary" label="ACTIVE" />
                    </div>

                    <div className="flex flex-col gap-wb-xs">
                      <h2 className="text-title-lg text-light-on-surface">
                        Personal Donor Workspace
                      </h2>
                      <p className="text-body-sm text-light-on-surface-muted">
                        Scope: WarmBridge Personal Identity
                      </p>
                      <p className="text-label-md text-primary-blue">
                        Role: Donor (Default)
                      </p>
                    </div>
                  </div>

                  <Link
                    href="/donor"
                    className={cn(
                      buttonVariants({ variant: "default", size: "action" }),
                      "w-full justify-between"
                    )}
                  >
                    <span>Open Donor Workspace</span>
                    <ArrowRight size={ICON_SIZES.ui} aria-hidden="true" />
                  </Link>
                </Card>
              ) : null}

              {/* Active Backend Specialized Memberships */}
              {caps.activeSpecializedMemberships.map((membership) => (
                <Card
                  key={membership.membershipId}
                  padding="feature"
                  elevation="default"
                  spacing="relaxed"
                  className="justify-between"
                >
                  <div className="flex flex-col gap-wb-md">
                    <div className="flex items-center justify-between gap-wb-sm">
                      <div className="flex h-12 w-12 items-center justify-center rounded-md bg-amber-tint text-on-amber-tint">
                        {membership.role === "SUPER_ADMIN" ? (
                          <ShieldCheck
                            size={ICON_SIZES.feature}
                            aria-hidden="true"
                          />
                        ) : membership.role === "VOLUNTEER" ? (
                          <Truck size={ICON_SIZES.feature} aria-hidden="true" />
                        ) : (
                          <Building2
                            size={ICON_SIZES.feature}
                            aria-hidden="true"
                          />
                        )}
                      </div>
                      <StatusPill tone="success" label={membership.status} />
                    </div>

                    <div className="flex flex-col gap-wb-xs">
                      <h2 className="text-title-lg text-light-on-surface">
                        {membership.organisationId}
                      </h2>
                      <p className="text-body-sm text-light-on-surface-muted">
                        Scope: {membership.scopeType} ({membership.scopeId})
                      </p>
                      <p className="text-label-md text-primary-blue">
                        Role: {membership.role}
                      </p>
                    </div>
                  </div>

                  <Link
                    href={resolveMembershipTarget(
                      membership.role,
                      membership.organisationId,
                      membership.scopeId
                    )}
                    className={cn(
                      buttonVariants({
                        variant:
                          membership.role === "SUPER_ADMIN"
                            ? "berry"
                            : membership.role === "VOLUNTEER"
                              ? "secondary"
                              : "default",
                        size: "action"
                      }),
                      "w-full justify-between"
                    )}
                  >
                    <span>Open Workspace</span>
                    <ArrowRight size={ICON_SIZES.ui} aria-hidden="true" />
                  </Link>
                </Card>
              ))}
            </div>

            {/* Pending / Submitted Applications */}
            <section className="flex flex-col gap-wb-md">
              <h2 className="text-headline-md text-light-on-surface">
                Your Submitted Applications
              </h2>
              {loadingApps ? (
                <p className="text-body-sm text-light-on-surface-muted">
                  Loading applications...
                </p>
              ) : orgApps.length === 0 && volApps.length === 0 ? (
                <Card padding="standard" elevation="flat">
                  {!caps.hasSpecializedRole ? (
                    <p className="text-body-sm text-light-on-surface-muted">
                      No NGO or volunteer applications submitted yet. You can{" "}
                      <Link
                        href="/ngo/apply"
                        className="font-medium text-primary-blue underline"
                      >
                        register an NGO
                      </Link>{" "}
                      or{" "}
                      <Link
                        href="/volunteer/apply"
                        className="font-medium text-primary-blue underline"
                      >
                        apply as a volunteer
                      </Link>
                      .
                    </p>
                  ) : (
                    <p className="text-body-sm text-light-on-surface-muted">
                      No historical onboarding applications recorded for this
                      account.
                    </p>
                  )}
                </Card>
              ) : (
                <div className="grid grid-cols-1 gap-wb-md md:grid-cols-2">
                  {orgApps.map((org) => (
                    <Card
                      key={org.organisationId}
                      padding="standard"
                      elevation="default"
                      spacing="tight"
                    >
                      <div className="flex items-center justify-between gap-wb-sm">
                        <span className="text-title-md text-light-on-surface">
                          NGO: {org.name}
                        </span>
                        <StatusPill
                          tone={
                            org.status === "APPROVED"
                              ? "success"
                              : org.status === "NEEDS_INFO"
                                ? "info"
                                : org.status === "REJECTED" ||
                                    org.status === "SUSPENDED"
                                  ? "urgent"
                                  : "amber"
                          }
                          label={org.status}
                        />
                      </div>
                      <Link
                        href="/ngo/application"
                        className="text-label-md text-primary-blue underline"
                      >
                        Track NGO Application Status
                      </Link>
                    </Card>
                  ))}

                  {volApps.map((app) => (
                    <Card
                      key={app.applicationId}
                      padding="standard"
                      elevation="default"
                      spacing="tight"
                    >
                      <div className="flex items-center justify-between gap-wb-sm">
                        <span className="text-title-md text-light-on-surface">
                          Volunteer: {app.organisationId}
                        </span>
                        <StatusPill
                          tone={
                            app.status === "APPROVED"
                              ? "success"
                              : app.status === "REJECTED"
                                ? "urgent"
                                : "amber"
                          }
                          label={app.status}
                        />
                      </div>
                      <Link
                        href="/volunteer/status"
                        className="text-label-md text-primary-blue underline"
                      >
                        Track Volunteer Status
                      </Link>
                    </Card>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </main>

      <PublicPageContainer className="border-t border-light-border py-wb-lg text-center">
        <p className="text-body-sm text-light-on-surface-muted">
          WarmBridge • Authoritative RBAC &amp; Tenant Isolation
        </p>
      </PublicPageContainer>
    </div>
  );
}
