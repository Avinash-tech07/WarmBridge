"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Truck
} from "lucide-react";
import { useAuthenticatedSession } from "@/components/auth/session-header";
import {
  PickupTaskStatusPill,
  ShelterSidebar
} from "@/components/allocations/role-sidebars";
import { useShelterMembershipScope } from "@/components/allocations/use-org-scope";
import { DashboardShell } from "@/components/layout/app-shell";
import {
  DashboardContent,
  DashboardPanelGrid
} from "@/components/layout/containers";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { PickupTaskRecord } from "@/lib/allocations-api";
import { ApiError } from "@/lib/api-client";
import {
  fetchDeliveryOtpStatus,
  fetchPickupDetail,
  formatCountdownRemaining,
  formatOtpDisplay,
  generateDeliveryOtp,
  type DeliveryOtpStatusSummary,
  type GeneratedDeliveryCode
} from "@/lib/deliveries-api";
import { cn } from "@/lib/utils";

function ShelterVerifyContent() {
  const params = useParams<{ taskId: string }>();
  const taskId = params?.taskId ?? "";
  const session = useAuthenticatedSession();
  const scope = useShelterMembershipScope(session);

  const [task, setTask] = React.useState<PickupTaskRecord | null>(null);
  const [otpSummary, setOtpSummary] =
    React.useState<DeliveryOtpStatusSummary | null>(null);
  const [generatedCode, setGeneratedCode] =
    React.useState<GeneratedDeliveryCode | null>(null);
  const [physicalVerified, setPhysicalVerified] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [generating, setGenerating] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [nowMs, setNowMs] = React.useState(() => Date.now());

  const qs =
    scope.orgId || scope.shelterId
      ? `?${new URLSearchParams({
          ...(scope.orgId ? { orgId: scope.orgId } : {}),
          ...(scope.shelterId ? { shelterId: scope.shelterId } : {})
        }).toString()}`
      : "";

  React.useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const loadDeliveryState = React.useCallback(
    async (token: string, orgId: string, silent = false) => {
      if (silent) {
        setRefreshing(true);
      }
      try {
        const [taskDetail, statusDetail] = await Promise.all([
          fetchPickupDetail(token, orgId, taskId),
          fetchDeliveryOtpStatus(token, orgId, taskId).catch(() => null)
        ]);
        setTask(taskDetail);
        if (statusDetail) {
          setOtpSummary(statusDetail);
          if (statusDetail.otpStatus !== "ACTIVE") {
            setGeneratedCode(null);
          }
        }
        setError(null);
      } catch (e) {
        if (!silent) {
          setError(
            e instanceof Error
              ? e.message
              : "Unable to load incoming delivery details."
          );
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [taskId]
  );

  React.useEffect(() => {
    if (
      session.status !== "authenticated" ||
      !session.accessToken ||
      !scope.authorized ||
      !scope.orgId ||
      !taskId
    ) {
      return;
    }
    let cancelled = false;
    void Promise.all([
      fetchPickupDetail(session.accessToken, scope.orgId, taskId),
      fetchDeliveryOtpStatus(session.accessToken, scope.orgId, taskId).catch(
        () => null
      )
    ])
      .then(([taskDetail, statusDetail]) => {
        if (cancelled) return;
        setTask(taskDetail);
        if (statusDetail) {
          setOtpSummary(statusDetail);
          if (statusDetail.otpStatus !== "ACTIVE") {
            setGeneratedCode(null);
          }
        }
        setError(null);
      })
      .catch((e) => {
        if (cancelled) return;
        setError(
          e instanceof Error
            ? e.message
            : "Unable to load incoming delivery details."
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    session.status,
    session.accessToken,
    scope.authorized,
    scope.orgId,
    taskId
  ]);

  React.useEffect(() => {
    if (
      session.status !== "authenticated" ||
      !session.accessToken ||
      !scope.authorized ||
      !scope.orgId ||
      !taskId ||
      task?.status !== "IN_TRANSIT"
    ) {
      return;
    }
    const poll = window.setInterval(() => {
      void loadDeliveryState(session.accessToken!, scope.orgId, true);
    }, 5000);
    return () => window.clearInterval(poll);
  }, [
    session.status,
    session.accessToken,
    scope.authorized,
    scope.orgId,
    taskId,
    task?.status,
    loadDeliveryState
  ]);

  const activeOtpExpired = Boolean(
    otpSummary?.otpStatus === "ACTIVE" &&
      otpSummary.expiresAt &&
      Date.parse(otpSummary.expiresAt) <= nowMs
  );
  const generatedExpired = Boolean(
    generatedCode && Date.parse(generatedCode.expiresAt) <= nowMs
  );
  const isLocked =
    otpSummary?.otpStatus === "LOCKED" ||
    (otpSummary !== null && otpSummary.attemptCount >= otpSummary.maxAttempts);

  async function handleGenerateOtp(regenerate: boolean) {
    if (!session.accessToken || !scope.orgId || !taskId) return;
    setError(null);
    if (!physicalVerified && !regenerate) {
      setError(
        "Confirm that you have physically received and counted the blankets before generating the OTP."
      );
      return;
    }
    setGenerating(true);
    try {
      const issued = await generateDeliveryOtp(
        session.accessToken,
        scope.orgId,
        taskId,
        regenerate
      );
      setGeneratedCode(issued);
      setOtpSummary((prev) => ({
        taskId,
        otpStatus: "ACTIVE",
        requestedBy: prev?.requestedBy ?? task?.volunteerId,
        requestedAt: prev?.requestedAt,
        issuedAt: new Date().toISOString(),
        expiresAt: issued.expiresAt,
        attemptCount: 0,
        maxAttempts: prev?.maxAttempts ?? 5
      }));
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else if (err instanceof Error) {
        setError(err.message);
      } else {
        setError("Unable to generate delivery OTP.");
      }
      await loadDeliveryState(session.accessToken, scope.orgId, true);
    } finally {
      setGenerating(false);
    }
  }

  const nav = ShelterSidebar({
    activeRoute: "deliveries",
    orgId: scope.orgId,
    shelterId: scope.shelterId
  });

  return (
    <DashboardShell
      sidebar={nav.sidebar}
      sidebarFooter={nav.footer}
      headerRight={
        <div className="flex flex-wrap items-center gap-wb-sm">
          {task?.status === "IN_TRANSIT" && session.accessToken && scope.orgId ? (
            <Button
              type="button"
              variant="outline"
              size="compact"
              onClick={() =>
                void loadDeliveryState(session.accessToken!, scope.orgId, true)
              }
              disabled={refreshing}
              className="gap-wb-xs"
            >
              <RefreshCw
                size={ICON_SIZES.badge}
                className={cn(refreshing && "animate-spin")}
                aria-hidden="true"
              />
              <span>Refresh Status</span>
            </Button>
          ) : null}
          <Link
            href={`/shelter/deliveries${qs}`}
            className={buttonVariants({ variant: "outline", size: "compact" })}
          >
            Incoming Deliveries
          </Link>
        </div>
      }
    >
      <DashboardContent>
        {session.status === "loading" ||
        (session.status === "authenticated" &&
          scope.authorized &&
          Boolean(scope.orgId) &&
          Boolean(taskId) &&
          loading) ? (
          <Card padding="feature" className="flex items-center gap-wb-md">
            <Loader2
              size={ICON_SIZES.header}
              className="animate-spin text-primary-blue"
              aria-hidden="true"
            />
            <span className="text-body-md text-light-on-surface-muted">
              Loading incoming shelter delivery...
            </span>
          </Card>
        ) : !scope.authorized ? (
          <AlertBanner
            tone="warning"
            icon={ShieldAlert}
            title="Shelter Manager Access Required"
          >
            Only an active SHELTER_MANAGER assigned to the destination shelter
            can generate the delivery verification OTP.
          </AlertBanner>
        ) : !task ? (
          <AlertBanner tone="error" icon={AlertCircle} title="Not Found">
            {error || "Incoming delivery not found."}
          </AlertBanner>
        ) : (
          <DashboardPanelGrid className="grid-cols-1 xl:grid-cols-3 items-start">
            <Card
              padding="feature"
              className="xl:col-span-2 flex flex-col gap-wb-lg"
            >
              <div className="flex flex-wrap items-start justify-between gap-wb-md border-b border-light-border pb-wb-md">
                <div>
                  <span className="text-label-sm uppercase tracking-wider text-primary-blue text-numeric">
                    Recipient-Owned OTP • {task.taskId}
                  </span>
                  <h1 className="mt-wb-xs text-headline-md text-light-on-surface">
                    Incoming Blanket Delivery
                  </h1>
                  <p className="mt-wb-xs text-body-sm text-light-on-surface-muted">
                    Inspect the{" "}
                    <strong className="text-numeric">
                      {task.quantity} blankets
                    </strong>{" "}
                    upon volunteer arrival, generate your shelter&apos;s 6-digit
                    OTP, and share it directly with the volunteer.
                  </p>
                </div>
                <PickupTaskStatusPill status={task.status} />
              </div>

              <div className="grid grid-cols-1 gap-wb-md sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-md border border-light-border bg-light-surface-subtle p-wb-base">
                  <p className="text-label-sm text-light-on-surface-muted">
                    Source Centre
                  </p>
                  <p className="mt-wb-xs text-label-md text-light-on-surface">
                    {task.centreName ?? task.centreId}
                  </p>
                </div>
                <div className="rounded-md border border-light-border bg-light-surface-subtle p-wb-base">
                  <p className="text-label-sm text-light-on-surface-muted">
                    NGO Organisation
                  </p>
                  <p className="mt-wb-xs text-label-md text-light-on-surface text-numeric">
                    {task.organisationId}
                  </p>
                </div>
                <div className="rounded-md border border-light-border bg-light-surface-subtle p-wb-base">
                  <p className="text-label-sm text-light-on-surface-muted">
                    Assigned Volunteer
                  </p>
                  <p className="mt-wb-xs text-label-md text-light-on-surface">
                    {task.volunteerId ?? "Assigned"}
                  </p>
                </div>
                <div className="rounded-md border border-light-border bg-light-surface-subtle p-wb-base">
                  <p className="text-label-sm text-light-on-surface-muted">
                    Blanket Quantity
                  </p>
                  <p className="mt-wb-xs text-label-md text-primary-blue text-numeric">
                    {task.quantity} blankets
                  </p>
                </div>
              </div>

              {error ? (
                <AlertBanner
                  tone="error"
                  icon={AlertCircle}
                  title="Delivery OTP Action Notice"
                >
                  {error}
                </AlertBanner>
              ) : null}

              {task.status === "DELIVERED" ? (
                <div className="flex flex-col gap-wb-md">
                  <AlertBanner
                    tone="success"
                    icon={CheckCircle2}
                    title={`${task.quantity} blankets received — DELIVERED`}
                  >
                    <p>
                      The assigned volunteer submitted your shelter&apos;s
                      6-digit OTP and completed delivery for request{" "}
                      <strong className="text-numeric">{task.requestId}</strong>
                      .
                    </p>
                    {task.deliveredAt ? (
                      <p className="mt-wb-xs text-body-sm text-numeric">
                        Verified on{" "}
                        {new Date(task.deliveredAt).toLocaleString()}.
                      </p>
                    ) : null}
                  </AlertBanner>
                  <div className="flex flex-wrap gap-wb-sm">
                    <Link
                      href={`/shelter/deliveries${qs}`}
                      className={buttonVariants({
                        variant: "default",
                        size: "action"
                      })}
                    >
                      Back to Incoming Deliveries
                    </Link>
                    <Link
                      href={`/shelter/history${qs}`}
                      className={buttonVariants({
                        variant: "outline",
                        size: "action"
                      })}
                    >
                      View Delivery History
                    </Link>
                  </div>
                </div>
              ) : task.status !== "IN_TRANSIT" ? (
                <AlertBanner
                  tone="warning"
                  icon={Truck}
                  title="Not Yet In Transit"
                >
                  This task has not been handed over at the collection centre
                  yet. OTP generation opens after handover (`IN_TRANSIT`).
                </AlertBanner>
              ) : isLocked ? (
                <AlertBanner
                  tone="error"
                  icon={ShieldAlert}
                  title="OTP Verification Locked"
                >
                  Maximum 5 verification attempts have been exceeded for this
                  delivery. Please contact your NGO Administrator.
                </AlertBanner>
              ) : !otpSummary || otpSummary.otpStatus === "NONE" ? (
                <AlertBanner
                  tone="info"
                  icon={Clock}
                  title="Awaiting Volunteer Arrival & OTP Request"
                >
                  When the assigned volunteer arrives at your shelter and taps{" "}
                  <strong>Request Delivery OTP</strong>, their request will
                  appear here so you can verify the blankets and generate the
                  6-digit OTP.
                </AlertBanner>
              ) : generatedCode && !generatedExpired ? (
                <div className="rounded-xl border border-bright-blue/40 bg-primary-tint p-wb-xl flex flex-col gap-wb-md">
                  <div className="flex flex-wrap items-center justify-between gap-wb-sm">
                    <span className="text-label-sm uppercase tracking-wider text-on-primary-tint">
                      Share With Assigned Volunteer Only
                    </span>
                    <span className="inline-flex items-center gap-wb-xs rounded-full bg-light-surface px-wb-md py-wb-xs text-label-sm text-primary-blue text-numeric border border-light-border">
                      <Clock size={ICON_SIZES.badge} aria-hidden="true" />
                      <span>
                        {formatCountdownRemaining(
                          generatedCode.expiresAt,
                          nowMs
                        )}
                      </span>
                    </span>
                  </div>
                  <p
                    data-testid="shelter-generated-otp"
                    className="font-mono text-display-lg tracking-[0.22em] text-primary-blue text-numeric"
                  >
                    {formatOtpDisplay(generatedCode.code)}
                  </p>
                  <p className="text-body-sm text-on-primary-tint">
                    Read or show this 6-digit code only to{" "}
                    <strong>
                      {task.volunteerId ?? "the volunteer"}
                    </strong>{" "}
                    after counting all {task.quantity} blankets. Once they enter
                    it, this delivery marks as <strong>DELIVERED</strong>.
                  </p>
                  <div className="flex flex-wrap items-center gap-wb-sm pt-wb-xs">
                    <Button
                      type="button"
                      variant="outline"
                      size="compact"
                      disabled={generating}
                      onClick={() => void handleGenerateOtp(true)}
                      className="gap-wb-xs bg-light-surface"
                    >
                      <RefreshCw size={ICON_SIZES.badge} aria-hidden="true" />
                      <span>
                        {generating ? "Regenerating..." : "Regenerate OTP"}
                      </span>
                    </Button>
                    <span className="text-body-sm text-light-on-surface-muted">
                      Regenerating invalidates the current code (30s cooldown).
                    </span>
                  </div>
                </div>
              ) : otpSummary.otpStatus === "ACTIVE" && !activeOtpExpired ? (
                <div className="flex flex-col gap-wb-md">
                  <AlertBanner
                    tone="info"
                    icon={KeyRound}
                    title="Active Delivery OTP Awaiting Volunteer Entry"
                  >
                    <p>
                      A 6-digit OTP was generated for this delivery (
                      <span className="text-numeric">
                        {formatCountdownRemaining(otpSummary.expiresAt, nowMs)}
                      </span>
                      , {otpSummary.attemptCount} of {otpSummary.maxAttempts}{" "}
                      attempts used). Plaintext OTPs are never stored on the
                      server after page reload.
                    </p>
                    <p className="mt-wb-xs text-body-sm">
                      If you did not finish sharing the code with the volunteer,
                      generate a replacement below (previous code becomes
                      invalid immediately).
                    </p>
                  </AlertBanner>
                  <div>
                    <Button
                      type="button"
                      variant="default"
                      size="action"
                      disabled={generating}
                      onClick={() => void handleGenerateOtp(true)}
                      className="gap-wb-xs"
                    >
                      <RefreshCw size={ICON_SIZES.ui} aria-hidden="true" />
                      <span>
                        {generating ? "Regenerating OTP..." : "Regenerate OTP"}
                      </span>
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-light-border bg-light-surface-subtle p-wb-lg flex flex-col gap-wb-md">
                  <AlertBanner
                    tone={activeOtpExpired ? "warning" : "info"}
                    icon={KeyRound}
                    title={
                      activeOtpExpired
                        ? "Previous OTP Expired — Ready to Regenerate"
                        : "Volunteer Requested Delivery OTP"
                    }
                  >
                    <p>
                      <strong>
                        {task.volunteerId ??
                          "Assigned volunteer"}
                      </strong>{" "}
                      arrived and requested the delivery OTP
                      {otpSummary.requestedAt
                        ? ` at ${new Date(otpSummary.requestedAt).toLocaleTimeString()}`
                        : ""}
                      .
                    </p>
                  </AlertBanner>

                  <label className="flex items-start gap-wb-sm rounded-md border border-light-border bg-light-surface p-wb-base cursor-pointer">
                    <input
                      id="physical-verify-checkbox"
                      type="checkbox"
                      checked={physicalVerified}
                      onChange={(e) => {
                        setPhysicalVerified(e.target.checked);
                        if (error) setError(null);
                      }}
                      className="mt-1 h-4 w-4 rounded border-light-border text-primary-blue focus:ring-bright-blue"
                    />
                    <span className="text-body-sm text-light-on-surface">
                      I have physically inspected and received all{" "}
                      <strong className="text-numeric">
                        {task.quantity} blankets
                      </strong>{" "}
                      at{" "}
                      <strong>{task.shelterName ?? task.shelterId}</strong>.
                    </span>
                  </label>

                  <div>
                    <Button
                      type="button"
                      variant="default"
                      size="action"
                      disabled={generating || !physicalVerified}
                      onClick={() => void handleGenerateOtp(activeOtpExpired)}
                      className="gap-wb-xs"
                    >
                      <KeyRound size={ICON_SIZES.ui} aria-hidden="true" />
                      <span>
                        {generating
                          ? "Generating 6-Digit OTP..."
                          : activeOtpExpired
                            ? "Regenerate OTP"
                            : "Approve & Generate OTP"}
                      </span>
                    </Button>
                  </div>
                </div>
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
                  Recipient Custody Checklist
                </h2>
              </div>
              <ol className="flex flex-col gap-wb-sm text-body-sm text-light-on-surface-muted">
                <li>
                  1. Verify blanket count matches{" "}
                  <strong className="text-numeric">{task.quantity}</strong>{" "}
                  units before generating the code.
                </li>
                <li>
                  2. Click <strong>Approve & Generate OTP</strong> after the
                  volunteer submits their arrival request.
                </li>
                <li>
                  3. Share the 6-digit OTP verbally with the assigned volunteer.
                </li>
                <li>
                  4. When the volunteer enters the OTP on their device,
                  inventory moves atomically to <strong>Delivered</strong>.
                </li>
              </ol>
            </Card>
          </DashboardPanelGrid>
        )}
      </DashboardContent>
    </DashboardShell>
  );
}

export default function ShelterVerifyPage() {
  return (
    <React.Suspense
      fallback={<div className="min-h-screen bg-light-surface-subtle" />}
    >
      <ShelterVerifyContent />
    </React.Suspense>
  );
}
