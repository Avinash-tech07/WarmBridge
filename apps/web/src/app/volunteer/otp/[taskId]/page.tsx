"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck
} from "lucide-react";
import { useAuthenticatedSession } from "@/components/auth/session-header";
import {
  PickupTaskStatusPill,
  VolunteerSidebar
} from "@/components/allocations/role-sidebars";
import { useVolunteerScope } from "@/components/allocations/use-org-scope";
import { DashboardShell } from "@/components/layout/app-shell";
import { DashboardContent, DashboardPanelGrid } from "@/components/layout/containers";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { PickupTaskRecord } from "@/lib/allocations-api";
import {
  fetchPickupDetail,
  formatCountdownRemaining,
  formatOtpDisplay,
  issueDeliveryOtp,
  type IssuedDeliveryCode
} from "@/lib/deliveries-api";

function VolunteerOtpContent() {
  const params = useParams<{ taskId: string }>();
  const taskId = params?.taskId ?? "";
  const session = useAuthenticatedSession();
  const scope = useVolunteerScope(session);

  const [task, setTask] = React.useState<PickupTaskRecord | null>(null);
  const [issuedCode, setIssuedCode] = React.useState<IssuedDeliveryCode | null>(
    null
  );
  const [loaded, setLoaded] = React.useState(false);
  const [generating, setGenerating] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [nowMs, setNowMs] = React.useState(() => Date.now());

  React.useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const loadTask = React.useCallback(
    (token: string, orgId: string) => {
      if (!taskId) return Promise.resolve();
      return fetchPickupDetail(token, orgId, taskId).then(
        (fetched) => {
          setTask(fetched);
          setLoaded(true);
        },
        (err: unknown) => {
          setError(
            err instanceof Error
              ? err.message
              : "Unable to load delivery task status."
          );
          setLoaded(true);
        }
      );
    },
    [taskId]
  );

  React.useEffect(() => {
    if (
      session.status !== "authenticated" ||
      !session.accessToken ||
      !scope.authorized
    ) {
      return;
    }
    void loadTask(session.accessToken, scope.orgId);
  }, [session.status, session.accessToken, scope.authorized, scope.orgId, loadTask]);

  const qs = scope.orgId
    ? `?${new URLSearchParams({ orgId: scope.orgId }).toString()}`
    : "";
  const nav = VolunteerSidebar({ activeRoute: "active", orgId: scope.orgId });
  const loading =
    session.status === "authenticated" && scope.authorized && !loaded;

  const otpExpired =
    issuedCode !== null && Date.parse(issuedCode.expiresAt) <= nowMs;

  async function handleGenerateCode() {
    if (!session.accessToken || !scope.orgId || !task) return;
    setGenerating(true);
    setError(null);
    try {
      const issued = await issueDeliveryOtp(
        session.accessToken,
        scope.orgId,
        task.taskId
      );
      setIssuedCode(issued);
      await loadTask(session.accessToken, scope.orgId);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to generate delivery verification code."
      );
    } finally {
      setGenerating(false);
    }
  }

  return (
    <DashboardShell
      sidebar={nav.sidebar}
      sidebarFooter={nav.footer}
      headerRight={
        task && session.accessToken && scope.authorized ? (
          <div className="flex items-center gap-wb-sm">
            <PickupTaskStatusPill status={task.status} />
            <Button
              type="button"
              variant="outline"
              size="compact"
              onClick={() => void loadTask(session.accessToken!, scope.orgId)}
              className="gap-wb-xs"
            >
              <RefreshCw size={ICON_SIZES.badge} aria-hidden="true" />
              <span>Check Status</span>
            </Button>
          </div>
        ) : null
      }
    >
      <DashboardContent>
        <div>
          <Link
            href={`/volunteer/in-transit/${encodeURIComponent(taskId)}${qs}`}
            className="inline-flex items-center gap-wb-xs text-label-md text-primary-blue hover:underline"
          >
            <ArrowLeft size={ICON_SIZES.ui} aria-hidden="true" />
            <span>Back to In-Transit Delivery</span>
          </Link>
        </div>

        {session.status === "loading" || loading ? (
          <Card padding="feature" className="flex items-center gap-wb-md">
            <Loader2
              size={ICON_SIZES.header}
              className="animate-spin text-primary-blue"
              aria-hidden="true"
            />
            <span className="text-body-md text-light-on-surface-muted">
              Loading delivery verification session...
            </span>
          </Card>
        ) : !scope.authorized ? (
          <AlertBanner
            tone="warning"
            icon={ShieldAlert}
            title="Volunteer Membership Required"
          >
            Only the assigned active volunteer may issue a delivery OTP.
          </AlertBanner>
        ) : !task ? (
          <AlertBanner tone="error" icon={AlertCircle} title="Task Unavailable">
            {error ?? "Delivery task was not found."}
          </AlertBanner>
        ) : (
          <DashboardPanelGrid className="grid-cols-1 lg:grid-cols-3 items-start">
            <Card
              padding="feature"
              className="lg:col-span-2 flex flex-col items-center gap-wb-md text-center"
            >
              <span className="text-label-sm uppercase tracking-wider text-primary-blue text-numeric">
                {task.taskId} • {task.shelterName ?? task.shelterId} •{" "}
                {task.quantity} BLANKETS
              </span>

              {task.status === "DELIVERED" ? (
                <>
                  <CheckCircle2
                    size={36}
                    className="text-success"
                    aria-hidden="true"
                  />
                  <h1 className="text-headline-md text-light-on-surface">
                    Delivery Verified by Shelter
                  </h1>
                  <p className="max-w-md text-body-sm text-light-on-surface-muted">
                    The shelter manager has verified receipt of{" "}
                    <span className="text-numeric font-semibold">
                      {task.quantity} blankets
                    </span>
                    . This delivery is complete.
                  </p>
                  <Link
                    href={`/volunteer/history${qs}`}
                    className={buttonVariants({
                      variant: "secondary",
                      size: "action"
                    })}
                  >
                    View Delivery History
                  </Link>
                </>
              ) : task.status !== "IN_TRANSIT" ? (
                <>
                  <h1 className="text-headline-md text-light-on-surface">
                    Centre Handover Required First
                  </h1>
                  <p className="max-w-md text-body-sm text-light-on-surface-muted">
                    Delivery codes can only be issued after the Collection Centre
                    Manager confirms physical handover (IN_TRANSIT).
                  </p>
                  <Link
                    href={`/volunteer/active/${encodeURIComponent(task.taskId)}${qs}`}
                    className={buttonVariants({
                      variant: "outline",
                      size: "action"
                    })}
                  >
                    Return to Active Task
                  </Link>
                </>
              ) : (
                <>
                  <h1 className="text-headline-md text-light-on-surface">
                    {issuedCode
                      ? otpExpired
                        ? "Delivery Code Expired"
                        : "Share Code with Shelter Manager"
                      : "Ready to Complete Delivery?"}
                  </h1>
                  <p className="max-w-md text-body-sm text-light-on-surface-muted">
                    {issuedCode
                      ? otpExpired
                        ? "This code expired after 10 minutes. Generate a replacement code for the shelter manager."
                        : "Read this 6-digit code aloud to the Shelter Manager at arrival so they can verify physical receipt."
                      : "Generate a one-time 6-digit code only when you have arrived at the destination shelter."}
                  </p>

                  {error ? (
                    <div className="w-full max-w-md text-left">
                      <AlertBanner tone="error" icon={AlertCircle} title="OTP Error">
                        {error}
                      </AlertBanner>
                    </div>
                  ) : null}

                  {issuedCode ? (
                    <div
                      aria-live="polite"
                      className="my-wb-xs rounded-lg border border-primary-blue bg-primary-tint px-wb-2xl py-wb-lg"
                    >
                      <p className="text-label-sm uppercase tracking-wider text-on-primary-tint">
                        One-Time Shelter Verification Code
                      </p>
                      <p className="mt-wb-xs font-heading text-display-lg tracking-widest text-primary-blue text-numeric">
                        {formatOtpDisplay(issuedCode.code)}
                      </p>
                      <p className="mt-wb-xs text-label-sm text-on-primary-tint text-numeric">
                        {formatCountdownRemaining(issuedCode.expiresAt, nowMs)}
                      </p>
                    </div>
                  ) : null}

                  <Button
                    type="button"
                    variant="default"
                    size="action"
                    disabled={generating}
                    onClick={() => void handleGenerateCode()}
                    className="gap-wb-xs"
                  >
                    <KeyRound size={ICON_SIZES.ui} aria-hidden="true" />
                    <span>
                      {generating
                        ? "Generating Code..."
                        : issuedCode
                          ? "Issue Replacement Code"
                          : "Generate Delivery Code"}
                    </span>
                  </Button>
                </>
              )}
            </Card>

            <Card padding="standard" className="flex flex-col gap-wb-md">
              <div className="flex items-center gap-wb-sm border-b border-light-border pb-wb-sm">
                <ShieldCheck
                  size={ICON_SIZES.header}
                  className="text-primary-blue"
                  aria-hidden="true"
                />
                <h2 className="font-heading text-title-md text-light-on-surface">
                  Security Policy
                </h2>
              </div>
              <ul className="flex flex-col gap-wb-sm text-body-sm text-light-on-surface-muted">
                <li>
                  • Valid for <strong>10 minutes</strong> only.
                </li>
                <li>
                  • Maximum <strong>5 verification attempts</strong>.
                </li>
                <li>
                  • One-time use; replaced immediately if reissued.
                </li>
                <li>
                  • Issued only to the assigned volunteer after physical
                  handover.
                </li>
              </ul>
            </Card>
          </DashboardPanelGrid>
        )}
      </DashboardContent>
    </DashboardShell>
  );
}

export default function VolunteerOtpPage() {
  return (
    <React.Suspense fallback={<div className="min-h-screen bg-light-surface-subtle" />}>
      <VolunteerOtpContent />
    </React.Suspense>
  );
}
