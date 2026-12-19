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
  ShieldCheck
} from "lucide-react";
import { useAuthenticatedSession } from "@/components/auth/session-header";
import {
  PickupTaskStatusPill,
  VolunteerSidebar
} from "@/components/allocations/role-sidebars";
import { useVolunteerScope } from "@/components/allocations/use-org-scope";
import { DashboardShell } from "@/components/layout/app-shell";
import {
  DashboardContent,
  DashboardPanelGrid
} from "@/components/layout/containers";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FieldError, FormField, FormLabel, Input } from "@/components/ui/input";
import type { PickupTaskRecord } from "@/lib/allocations-api";
import { ApiError } from "@/lib/api-client";
import {
  fetchDeliveryOtpStatus,
  fetchPickupDetail,
  formatCountdownRemaining,
  requestDeliveryOtp,
  validateDeliveryOtpInput,
  verifyDeliveryOtp,
  type DeliveryOtpStatusSummary
} from "@/lib/deliveries-api";
import { cn } from "@/lib/utils";

function VolunteerOtpContent() {
  const params = useParams<{ taskId: string }>();
  const taskId = params?.taskId ?? "";
  const session = useAuthenticatedSession();
  const scope = useVolunteerScope(session);

  const [task, setTask] = React.useState<PickupTaskRecord | null>(null);
  const [otpSummary, setOtpSummary] =
    React.useState<DeliveryOtpStatusSummary | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [requesting, setRequesting] = React.useState(false);
  const [verifying, setVerifying] = React.useState(false);
  const [otpInput, setOtpInput] = React.useState("");
  const [fieldError, setFieldError] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [requestNotice, setRequestNotice] = React.useState<string | null>(null);
  const [completedMessage, setCompletedMessage] = React.useState<string | null>(
    null
  );
  const [nowMs, setNowMs] = React.useState(() => Date.now());

  const qs = scope.orgId
    ? `?${new URLSearchParams({ orgId: scope.orgId }).toString()}`
    : "";

  React.useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const loadState = React.useCallback(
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
        }
        setError(null);
      } catch (e) {
        if (!silent) {
          setError(
            e instanceof Error
              ? e.message
              : "Unable to load delivery verification status."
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
        }
        setError(null);
      })
      .catch((e) => {
        if (cancelled) return;
        setError(
          e instanceof Error
            ? e.message
            : "Unable to load delivery verification status."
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
      void loadState(session.accessToken!, scope.orgId, true);
    }, 5000);
    return () => window.clearInterval(poll);
  }, [
    session.status,
    session.accessToken,
    scope.authorized,
    scope.orgId,
    taskId,
    task?.status,
    loadState
  ]);

  const activeOtpExpired = Boolean(
    otpSummary?.otpStatus === "ACTIVE" &&
      otpSummary.expiresAt &&
      Date.parse(otpSummary.expiresAt) <= nowMs
  );
  const canRequestOtp =
    task?.status === "IN_TRANSIT" &&
    (!otpSummary || otpSummary.otpStatus === "NONE" || activeOtpExpired);
  const hasActiveRequestOrCode =
    otpSummary?.otpStatus === "REQUESTED" ||
    (otpSummary?.otpStatus === "ACTIVE" && !activeOtpExpired);
  const attemptsRemaining = Math.max(
    0,
    (otpSummary?.maxAttempts ?? 5) - (otpSummary?.attemptCount ?? 0)
  );
  const isLocked =
    otpSummary?.otpStatus === "LOCKED" ||
    (otpSummary !== null && attemptsRemaining <= 0);

  async function handleRequestOtp() {
    if (!session.accessToken || !scope.orgId || !taskId) return;
    setRequesting(true);
    setError(null);
    setFieldError(null);
    try {
      const result = await requestDeliveryOtp(
        session.accessToken,
        scope.orgId,
        taskId
      );
      setOtpSummary((prev) => ({
        taskId,
        otpStatus: result.status,
        requestedBy: result.requestedBy,
        requestedAt: result.requestedAt,
        expiresAt: result.expiresAt,
        attemptCount: prev?.attemptCount ?? 0,
        maxAttempts: prev?.maxAttempts ?? 5
      }));
      setRequestNotice(
        "OTP requested — Ask Shelter Manager to open their dashboard"
      );
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Unable to request delivery OTP."
      );
    } finally {
      setRequesting(false);
    }
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    if (!session.accessToken || !scope.orgId || !taskId) return;
    setError(null);
    setFieldError(null);

    let cleanOtp: string;
    try {
      cleanOtp = validateDeliveryOtpInput(otpInput);
    } catch (validationError) {
      setFieldError(
        validationError instanceof Error
          ? validationError.message
          : "Enter the exact 6-digit numeric delivery code."
      );
      return;
    }

    setVerifying(true);
    try {
      const res = await verifyDeliveryOtp(
        session.accessToken,
        scope.orgId,
        taskId,
        cleanOtp
      );
      setTask(res.task);
      setOtpSummary((prev) => ({
        taskId,
        otpStatus: "VERIFIED",
        requestedBy: prev?.requestedBy,
        requestedAt: prev?.requestedAt,
        issuedAt: prev?.issuedAt,
        expiresAt: prev?.expiresAt,
        attemptCount: prev?.attemptCount ?? 0,
        maxAttempts: prev?.maxAttempts ?? 5,
        verifiedAt: res.task.deliveredAt ?? new Date().toISOString()
      }));
      setCompletedMessage(
        `Delivery completed successfully — ${res.task.quantity} blankets delivered to ${res.task.shelterName ?? res.task.shelterId}.`
      );
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else if (err instanceof Error) {
        setError(err.message);
      } else {
        setError("Unable to verify delivery OTP.");
      }
      await loadState(session.accessToken, scope.orgId, true);
    } finally {
      setVerifying(false);
    }
  }

  const nav = VolunteerSidebar({ activeRoute: "active", orgId: scope.orgId });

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
                void loadState(session.accessToken!, scope.orgId, true)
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
            href={`/volunteer${qs}`}
            className={buttonVariants({ variant: "outline", size: "compact" })}
          >
            Volunteer Overview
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
              Preparing recipient-owned delivery OTP flow...
            </span>
          </Card>
        ) : !scope.authorized ? (
          <AlertBanner
            tone="warning"
            icon={ShieldAlert}
            title="Volunteer Membership Required"
          >
            Active volunteer permission is required to request or verify delivery
            OTPs.
          </AlertBanner>
        ) : !task ? (
          <AlertBanner tone="error" icon={AlertCircle} title="Not Found">
            {error || "Pickup task not found."}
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
                    Delivery Verification • {task.taskId}
                  </span>
                  <h1 className="mt-wb-xs text-headline-md text-light-on-surface">
                    Shelter Handover Verification
                  </h1>
                  <p className="mt-wb-xs text-body-sm text-light-on-surface-muted">
                    Deliver{" "}
                    <strong className="text-numeric">
                      {task.quantity} blankets
                    </strong>{" "}
                    to{" "}
                    <strong>{task.shelterName ?? task.shelterId}</strong>, then
                    enter the 6-digit OTP shared by the Shelter Manager.
                  </p>
                </div>
                <PickupTaskStatusPill status={task.status} />
              </div>

              <div className="grid grid-cols-1 gap-wb-md sm:grid-cols-3">
                <div className="rounded-md border border-light-border bg-light-surface-subtle p-wb-base">
                  <p className="text-label-sm text-light-on-surface-muted">
                    Origin Centre
                  </p>
                  <p className="mt-wb-xs text-label-md text-light-on-surface">
                    {task.centreName ?? task.centreId}
                  </p>
                </div>
                <div className="rounded-md border border-light-border bg-light-surface-subtle p-wb-base">
                  <p className="text-label-sm text-light-on-surface-muted">
                    Destination Shelter
                  </p>
                  <p className="mt-wb-xs text-label-md text-light-on-surface">
                    {task.shelterName ?? task.shelterId}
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
                  title="Verification Notice"
                >
                  {error}
                </AlertBanner>
              ) : null}

              {completedMessage || task.status === "DELIVERED" ? (
                <div className="flex flex-col gap-wb-md">
                  <AlertBanner
                    tone="success"
                    icon={CheckCircle2}
                    title="Delivery completed successfully"
                  >
                    <p>
                      {completedMessage ||
                        `${task.quantity} blankets delivered to ${task.shelterName ?? task.shelterId}.`}
                    </p>
                    {task.deliveredAt ? (
                      <p className="mt-wb-xs text-body-sm text-numeric">
                        Completed on{" "}
                        {new Date(task.deliveredAt).toLocaleString()}.
                      </p>
                    ) : null}
                  </AlertBanner>
                  <div className="flex flex-wrap gap-wb-sm">
                    <Link
                      href={`/volunteer/history${qs}`}
                      className={buttonVariants({
                        variant: "default",
                        size: "action"
                      })}
                    >
                      View Delivery History
                    </Link>
                    <Link
                      href={`/volunteer${qs}`}
                      className={buttonVariants({
                        variant: "outline",
                        size: "action"
                      })}
                    >
                      Return to Overview
                    </Link>
                  </div>
                </div>
              ) : task.status !== "IN_TRANSIT" ? (
                <AlertBanner
                  tone="warning"
                  icon={AlertCircle}
                  title="Available After Physical Handover"
                >
                  Delivery OTP verification only opens once the Collection
                  Centre Manager confirms physical handover (IN_TRANSIT).
                </AlertBanner>
              ) : isLocked ? (
                <AlertBanner
                  tone="error"
                  icon={ShieldAlert}
                  title="Delivery Verification Locked"
                >
                  Maximum 5 incorrect OTP attempts reached. Please contact your
                  NGO Administrator or Shelter Manager to resolve this delivery.
                </AlertBanner>
              ) : (
                <div className="flex flex-col gap-wb-lg">
                  <div className="rounded-xl border border-light-border bg-primary-tint/50 p-wb-lg flex flex-col gap-wb-md">
                    <div className="flex flex-wrap items-center justify-between gap-wb-sm">
                      <div>
                        <span className="text-label-sm uppercase tracking-wider text-on-primary-tint">
                          Step 1 • Arrival Confirmation
                        </span>
                        <h2 className="mt-wb-xs font-heading text-title-md text-light-on-surface">
                          Request OTP from Destination Shelter
                        </h2>
                      </div>
                      {otpSummary?.otpStatus === "ACTIVE" &&
                      !activeOtpExpired ? (
                        <span className="inline-flex items-center gap-wb-xs rounded-full bg-light-surface px-wb-md py-wb-xs text-label-sm text-primary-blue text-numeric border border-light-border">
                          <Clock size={ICON_SIZES.badge} aria-hidden="true" />
                          <span>
                            {formatCountdownRemaining(
                              otpSummary.expiresAt,
                              nowMs
                            )}
                          </span>
                        </span>
                      ) : null}
                    </div>

                    {otpSummary?.otpStatus === "REQUESTED" || requestNotice ? (
                      <AlertBanner
                        tone="info"
                        icon={KeyRound}
                        title="OTP requested — Ask Shelter Manager to open their dashboard"
                      >
                        <p>
                          Your arrival notification is active on the Shelter
                          Manager&apos;s incoming deliveries dashboard. After
                          physically verifying the {task.quantity} blankets, the
                          Shelter Manager will generate and share a 6-digit OTP
                          with you.
                        </p>
                      </AlertBanner>
                    ) : null}

                    {otpSummary?.otpStatus === "ACTIVE" && !activeOtpExpired ? (
                      <AlertBanner
                        tone="info"
                        icon={ShieldCheck}
                        title="6-Digit OTP Ready at Shelter"
                      >
                        The Shelter Manager has generated a 6-digit OTP valid
                        for 10 minutes. Obtain the code directly from the
                        Shelter Manager and enter it below.
                      </AlertBanner>
                    ) : null}

                    {activeOtpExpired ? (
                      <AlertBanner
                        tone="warning"
                        icon={Clock}
                        title="Previous Delivery OTP Expired"
                      >
                        The 10-minute OTP window elapsed. Request a fresh OTP or
                        ask the Shelter Manager to regenerate one.
                      </AlertBanner>
                    ) : null}

                    {canRequestOtp ? (
                      <div>
                        <Button
                          type="button"
                          variant="default"
                          size="action"
                          disabled={requesting}
                          onClick={() => void handleRequestOtp()}
                          className="gap-wb-xs"
                        >
                          <KeyRound size={ICON_SIZES.ui} aria-hidden="true" />
                          <span>
                            {requesting
                              ? "Requesting Delivery OTP..."
                              : "Request Delivery OTP"}
                          </span>
                        </Button>
                      </div>
                    ) : null}
                  </div>

                  {hasActiveRequestOrCode ? (
                    <form
                      onSubmit={(e) => void handleVerifyOtp(e)}
                      className="rounded-xl border border-light-border bg-light-surface p-wb-lg flex flex-col gap-wb-md"
                    >
                      <div>
                        <span className="text-label-sm uppercase tracking-wider text-primary-blue">
                          Step 2 • Enter Recipient OTP
                        </span>
                        <h2 className="mt-wb-xs font-heading text-title-md text-light-on-surface">
                          Complete Physical Delivery
                        </h2>
                        <p className="mt-wb-xs text-body-sm text-light-on-surface-muted">
                          Codes remain valid for 10 minutes. Up to{" "}
                          <strong className="text-numeric">
                            {attemptsRemaining}
                          </strong>{" "}
                          of {otpSummary?.maxAttempts ?? 5} verification
                          attempts remain.
                        </p>
                      </div>

                      <FormField className="max-w-xs">
                        <FormLabel htmlFor="volunteer-otp-input">
                          Enter 6-digit Delivery OTP
                        </FormLabel>
                        <Input
                          id="volunteer-otp-input"
                          name="otp"
                          type="text"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          maxLength={6}
                          value={otpInput}
                          onChange={(e) => {
                            setOtpInput(
                              e.target.value.replace(/\D/g, "").slice(0, 6)
                            );
                            if (fieldError) setFieldError(null);
                          }}
                          placeholder="000000"
                          aria-invalid={Boolean(fieldError)}
                          className="font-mono text-headline-md tracking-[0.25em] text-center text-numeric"
                        />
                        <FieldError>{fieldError}</FieldError>
                      </FormField>

                      <div className="flex flex-wrap items-center gap-wb-sm">
                        <Button
                          type="submit"
                          variant="default"
                          size="action"
                          disabled={verifying || otpInput.length < 6}
                          className="gap-wb-xs"
                        >
                          <CheckCircle2
                            size={ICON_SIZES.ui}
                            aria-hidden="true"
                          />
                          <span>
                            {verifying
                              ? "Verifying & Completing..."
                              : "Verify & Complete Delivery"}
                          </span>
                        </Button>
                      </div>
                    </form>
                  ) : null}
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
                  Recipient-Owned OTP Rules
                </h2>
              </div>
              <ol className="flex flex-col gap-wb-sm text-body-sm text-light-on-surface-muted">
                <li>
                  1. Arrive at{" "}
                  <strong>{task.shelterName ?? task.shelterId}</strong> and tap{" "}
                  <strong>Request Delivery OTP</strong>.
                </li>
                <li>
                  2. Shelter Manager inspects the blankets and generates a
                  one-time 6-digit OTP on their dashboard.
                </li>
                <li>
                  3. Obtain the 6-digit code directly from the Shelter Manager
                  and enter it above to mark the delivery as{" "}
                  <strong>DELIVERED</strong>.
                </li>
                <li>
                  4. Each OTP expires after 10 minutes and locks after 5 failed
                  attempts.
                </li>
              </ol>
            </Card>
          </DashboardPanelGrid>
        )}
      </DashboardContent>
    </DashboardShell>
  );
}

export default function VolunteerOtpPage() {
  return (
    <React.Suspense
      fallback={<div className="min-h-screen bg-light-surface-subtle" />}
    >
      <VolunteerOtpContent />
    </React.Suspense>
  );
}
