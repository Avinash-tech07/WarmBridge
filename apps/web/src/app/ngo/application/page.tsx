"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Loader2, RefreshCw } from "lucide-react";
import {
  useAuthenticatedSession,
  WorkspaceTopBar
} from "@/components/auth/session-header";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { StatusPill } from "@/components/shared/status-pill";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  fetchMyOrganisationApplications,
  type OrganisationApplication
} from "@/lib/onboarding-api";
import { resolveEffectiveAccountCapabilities } from "@/lib/effective-role";

export default function NgoApplicationStatusPage() {
  const session = useAuthenticatedSession();
  const caps = resolveEffectiveAccountCapabilities(session.memberships);
  const [applications, setApplications] = React.useState<
    OrganisationApplication[]
  >([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const handleRefresh = React.useCallback((token: string) => {
    setLoading(true);
    setError(null);
    void fetchMyOrganisationApplications(token).then(
      (items) => {
        setApplications(items);
        setLoading(false);
      },
      (err: unknown) => {
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load NGO applications."
        );
        setLoading(false);
      }
    );
  }, []);

  React.useEffect(() => {
    if (session.status !== "authenticated" || !session.accessToken) return;
    let active = true;

    void fetchMyOrganisationApplications(session.accessToken).then(
      (items) => {
        if (!active) return;
        setApplications(items);
        setError(null);
        setLoading(false);
      },
      (err: unknown) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load NGO applications."
        );
        setLoading(false);
      }
    );

    return () => {
      active = false;
    };
  }, [session.status, session.accessToken]);

  const latest = applications[0] ?? null;

  return (
    <div className="flex min-h-screen flex-col bg-light-surface-subtle text-light-on-surface">
      <WorkspaceTopBar
        userName={session.user?.name}
        userEmail={session.user?.email}
        rightLinkHref="/workspaces"
        rightLinkLabel="Switch Workspace"
      />

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-wb-lg px-wb-base py-wb-xl lg:px-wb-xl lg:py-wb-2xl">
        <div className="flex flex-wrap items-center justify-between gap-wb-md">
          <div>
            <span className="text-label-sm uppercase tracking-wider text-primary-blue">
              Application Tracking
            </span>
            <h1 className="text-display-lg-mobile lg:text-display-lg text-light-on-surface">
              NGO Application Status
            </h1>
          </div>
          {session.accessToken ? (
            <Button
              type="button"
              variant="outline"
              size="compact"
              onClick={() => handleRefresh(session.accessToken!)}
              disabled={loading}
              className="gap-wb-xs"
            >
              <RefreshCw size={ICON_SIZES.badge} aria-hidden="true" />
              <span>Refresh</span>
            </Button>
          ) : null}
        </div>

        {session.status === "loading" || loading ? (
          <Card padding="feature" elevation="default">
            <div className="flex items-center gap-wb-md text-body-md text-light-on-surface-muted">
              <Loader2
                size={ICON_SIZES.header}
                className="animate-spin text-primary-blue"
                aria-hidden="true"
              />
              <span>Loading application status...</span>
            </div>
          </Card>
        ) : error ? (
          <AlertBanner tone="error" icon={AlertCircle} title="Load failed">
            {error}
          </AlertBanner>
        ) : !latest ? (
          <Card padding="feature" elevation="default" spacing="tight">
            <h2 className="text-title-lg text-light-on-surface">
              No NGO application submitted yet
            </h2>
            {!caps.hasSpecializedRole ? (
              <>
                <p className="text-body-md text-light-on-surface-muted">
                  Start an NGO application with private PDF/JPEG/PNG evidence to
                  apply for Super Admin verification.
                </p>
                <div className="pt-wb-sm">
                  <Link
                    href="/ngo/apply"
                    className={buttonVariants({
                      variant: "default",
                      size: "action"
                    })}
                  >
                    Register Your NGO
                  </Link>
                </div>
              </>
            ) : (
              <div className="flex flex-col gap-wb-sm">
                <p className="text-body-md text-light-on-surface-muted">
                  Your account operates under an active specialized role and
                  cannot register a separate NGO.
                </p>
                <div>
                  <Link
                    href={caps.defaultWorkspaceHref}
                    className={buttonVariants({
                      variant: "default",
                      size: "action"
                    })}
                  >
                    Open Active Workspace
                  </Link>
                </div>
              </div>
            )}
          </Card>
        ) : (
          <>
            <Card padding="feature" elevation="default" spacing="relaxed">
              <div className="flex flex-wrap items-center justify-between gap-wb-md border-b border-light-border pb-wb-base">
                <div>
                  <p className="text-label-sm text-primary-blue text-numeric">
                    ID: {latest.organisationId}
                  </p>
                  <h2 className="text-headline-md text-light-on-surface">
                    {latest.name}
                  </h2>
                  <p className="text-body-sm text-light-on-surface-muted">
                    Submitted{" "}
                    <span className="text-numeric">
                      {new Date(latest.createdAt).toLocaleString()}
                    </span>
                  </p>
                </div>

                <StatusPill
                  tone={
                    latest.status === "APPROVED"
                      ? "success"
                      : latest.status === "NEEDS_INFO"
                        ? "info"
                        : latest.status === "REJECTED" ||
                            latest.status === "SUSPENDED"
                          ? "urgent"
                          : "amber"
                  }
                  label={latest.status}
                />
              </div>

              <ol className="grid grid-cols-1 gap-wb-md md:grid-cols-4">
                <li className="rounded-md border border-light-border bg-primary-tint p-wb-base">
                  <p className="text-label-sm text-on-primary-tint">
                    1. Submitted
                  </p>
                  <p className="text-body-sm text-on-primary-tint">Recorded</p>
                </li>
                <li className="rounded-md border border-light-border bg-primary-tint p-wb-base">
                  <p className="text-label-sm text-on-primary-tint">
                    2. Evidence Checked
                  </p>
                  <p className="text-body-sm text-on-primary-tint">
                    {latest.evidenceKeys.length} file(s) attached
                  </p>
                </li>
                <li className="rounded-md border border-light-border bg-light-surface-subtle p-wb-base">
                  <p className="text-label-sm text-light-on-surface">
                    3. Super Admin Review
                  </p>
                  <p className="text-body-sm text-light-on-surface-muted">
                    {latest.status}
                  </p>
                </li>
                <li className="rounded-md border border-light-border bg-light-surface-subtle p-wb-base">
                  <p className="text-label-sm text-light-on-surface">
                    4. NGO Admin Access
                  </p>
                  <p className="text-body-sm text-light-on-surface-muted">
                    {latest.status === "APPROVED"
                      ? "Active"
                      : "Locked until approved"}
                  </p>
                </li>
              </ol>

              {latest.status === "PENDING_REVIEW" ? (
                <AlertBanner tone="warning">
                  Your application is under review by the WarmBridge Super Admin.
                  Operational workspaces remain locked until approval.
                </AlertBanner>
              ) : latest.status === "NEEDS_INFO" ? (
                <AlertBanner
                  tone="info"
                  title="Additional information requested"
                >
                  <p>{latest.reviewReason ?? "Update details and resubmit."}</p>
                  <Link
                    href={`/ngo/apply?resubmit=${encodeURIComponent(
                      latest.organisationId
                    )}`}
                    className="mt-wb-sm inline-block text-label-md text-primary-blue underline"
                  >
                    Update &amp; Resubmit Application
                  </Link>
                </AlertBanner>
              ) : latest.status === "APPROVED" ? (
                <AlertBanner
                  tone="success"
                  icon={CheckCircle2}
                  title="Application Approved"
                >
                  <p>
                    {latest.name} is verified. Open your NGO workspace to manage
                    centres, shelters, invitations, and volunteer reviews.
                  </p>
                  <div className="mt-wb-sm flex flex-wrap gap-wb-sm">
                    <Link
                      href={`/ngo/overview?orgId=${encodeURIComponent(
                        latest.organisationId
                      )}`}
                      className={buttonVariants({ variant: "default", size: "compact" })}
                    >
                      Open NGO Overview
                    </Link>
                    <Link
                      href={`/ngo/centres?orgId=${encodeURIComponent(
                        latest.organisationId
                      )}`}
                      className={buttonVariants({ variant: "outline", size: "compact" })}
                    >
                      Manage Collection Centres
                    </Link>
                    <Link
                      href={`/ngo/shelters?orgId=${encodeURIComponent(
                        latest.organisationId
                      )}`}
                      className={buttonVariants({ variant: "outline", size: "compact" })}
                    >
                      Manage Shelters
                    </Link>
                  </div>
                </AlertBanner>
              ) : (
                <AlertBanner tone="error" title={`Status: ${latest.status}`}>
                  {latest.reviewReason ??
                    "Operational NGO access is unavailable."}
                </AlertBanner>
              )}
            </Card>

            <Card padding="standard" elevation="default" spacing="tight">
              <h3 className="text-title-lg text-light-on-surface">
                Submitted Summary
              </h3>
              <div className="grid grid-cols-1 gap-wb-base border-t border-light-border pt-wb-sm md:grid-cols-3">
                <div>
                  <p className="text-label-sm text-light-on-surface-muted">
                    Registration Type
                  </p>
                  <p className="text-body-md text-light-on-surface">
                    {latest.registrationType ?? "Unspecified"}
                  </p>
                </div>
                <div>
                  <p className="text-label-sm text-light-on-surface-muted">
                    Authorised Representative
                  </p>
                  <p className="text-body-md text-light-on-surface">
                    {latest.representative}
                  </p>
                </div>
                <div>
                  <p className="text-label-sm text-light-on-surface-muted">
                    Address
                  </p>
                  <p className="text-body-md text-light-on-surface">
                    {latest.address}
                  </p>
                </div>
              </div>
            </Card>
          </>
        )}
      </main>
    </div>
  );
}
