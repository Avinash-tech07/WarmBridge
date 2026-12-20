"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, Loader2, RefreshCw } from "lucide-react";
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
  fetchMyVolunteerApplications,
  type VolunteerApplicationSummary
} from "@/lib/onboarding-api";
import { resolveEffectiveAccountCapabilities } from "@/lib/effective-role";

export default function VolunteerStatusPage() {
  const session = useAuthenticatedSession();
  const caps = resolveEffectiveAccountCapabilities(session.memberships);
  const [applications, setApplications] = React.useState<
    VolunteerApplicationSummary[]
  >([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const handleRefresh = React.useCallback((token: string) => {
    setLoading(true);
    setError(null);
    void fetchMyVolunteerApplications(token).then(
      (items) => {
        setApplications(items);
        setLoading(false);
      },
      (err: unknown) => {
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load volunteer application status."
        );
        setLoading(false);
      }
    );
  }, []);

  React.useEffect(() => {
    if (session.status !== "authenticated" || !session.accessToken) return;
    let active = true;

    void fetchMyVolunteerApplications(session.accessToken).then(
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
            : "Unable to load volunteer application status."
        );
        setLoading(false);
      }
    );

    return () => {
      active = false;
    };
  }, [session.status, session.accessToken]);

  return (
    <div className="flex min-h-screen flex-col bg-light-surface-subtle text-light-on-surface">
      <WorkspaceTopBar
        userName={session.user?.name}
        userEmail={session.user?.email}
        rightLinkHref="/workspaces"
        rightLinkLabel="Switch Workspace"
      />

      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-wb-lg px-wb-base py-wb-xl lg:px-wb-xl lg:py-wb-2xl">
        <div className="flex flex-wrap items-center justify-between gap-wb-md">
          <div>
            <span className="text-label-sm uppercase tracking-wider text-primary-blue">
              Application Status
            </span>
            <h1 className="text-display-lg-mobile lg:text-display-lg text-light-on-surface">
              Volunteer Applications
            </h1>
          </div>
          <div className="flex items-center gap-wb-sm">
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
            {!caps.hasSpecializedRole &&
            !applications.some(
              (a) => a.status === "PENDING" || a.status === "APPROVED"
            ) ? (
              <Link
                href="/volunteer/apply"
                className={buttonVariants({
                  variant: "default",
                  size: "action"
                })}
              >
                New Application
              </Link>
            ) : null}
          </div>
        </div>

        {session.status === "loading" || loading ? (
          <Card padding="feature" elevation="default">
            <div className="flex items-center gap-wb-md text-body-md text-light-on-surface-muted">
              <Loader2
                size={ICON_SIZES.header}
                className="animate-spin text-primary-blue"
                aria-hidden="true"
              />
              <span>Loading volunteer applications...</span>
            </div>
          </Card>
        ) : error ? (
          <AlertBanner tone="error" icon={AlertCircle} title="Load failed">
            {error}
          </AlertBanner>
        ) : applications.length === 0 ? (
          <Card padding="feature" elevation="default" spacing="tight">
            <h2 className="text-title-lg text-light-on-surface">
              No volunteer applications yet
            </h2>
            {!caps.hasSpecializedRole ? (
              <>
                <p className="text-body-md text-light-on-surface-muted">
                  Apply to an approved partner NGO to become eligible for blanket
                  delivery tasks.
                </p>
                <div>
                  <Link
                    href="/volunteer/apply"
                    className={buttonVariants({
                      variant: "secondary",
                      size: "action"
                    })}
                  >
                    Apply to Volunteer
                  </Link>
                </div>
              </>
            ) : (
              <div className="flex flex-col gap-wb-sm">
                <p className="text-body-md text-light-on-surface-muted">
                  Your account already holds an active specialized membership and
                  cannot apply as a volunteer.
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
          <div className="flex flex-col gap-wb-base">
            {applications.map((app) => (
              <Card
                key={app.applicationId}
                padding="feature"
                elevation="default"
                spacing="tight"
              >
                <div className="flex flex-wrap items-center justify-between gap-wb-md border-b border-light-border pb-wb-sm">
                  <div>
                    <p className="text-label-sm text-primary-blue text-numeric">
                      {app.applicationId}
                    </p>
                    <h2 className="text-title-lg text-light-on-surface">
                      Organisation: {app.organisationId}
                    </h2>
                  </div>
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

                <div className="grid grid-cols-1 gap-wb-md rounded-md border border-light-border bg-light-surface-subtle p-wb-base md:grid-cols-2">
                  <div>
                    <p className="text-label-sm text-light-on-surface-muted">
                      Availability
                    </p>
                    <p className="text-body-sm text-light-on-surface">
                      {app.availability}
                    </p>
                  </div>
                  <div>
                    <p className="text-label-sm text-light-on-surface-muted">
                      Transport Capability
                    </p>
                    <p className="text-body-sm text-light-on-surface">
                      {app.transport ?? "Unspecified"}
                    </p>
                  </div>
                </div>

                {app.reviewReason ? (
                  <AlertBanner
                    tone={app.status === "REJECTED" ? "error" : "info"}
                    title="Reviewer Feedback"
                  >
                    {app.reviewReason}
                  </AlertBanner>
                ) : null}

                {app.status === "APPROVED" ? (
                  <div className="flex flex-wrap items-center justify-between gap-wb-sm rounded-btn border border-success/30 bg-success-tint px-wb-md py-wb-sm">
                    <p className="text-body-sm text-on-success-tint">
                      Volunteer membership active. You can now claim available
                      blanket pickups and confirm deliveries with OTP.
                    </p>
                    <Link
                      href={`/volunteer?orgId=${encodeURIComponent(app.organisationId)}`}
                      className={buttonVariants({
                        variant: "secondary",
                        size: "compact"
                      })}
                    >
                      Open Volunteer Workspace
                    </Link>
                  </div>
                ) : null}
              </Card>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
