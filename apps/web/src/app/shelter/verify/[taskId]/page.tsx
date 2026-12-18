"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  ShieldAlert,
  ShieldCheck
} from "lucide-react";
import { useAuthenticatedSession } from "@/components/auth/session-header";
import {
  PickupTaskStatusPill,
  ShelterSidebar
} from "@/components/allocations/role-sidebars";
import { useShelterMembershipScope } from "@/components/allocations/use-org-scope";
import { DashboardShell } from "@/components/layout/app-shell";
import { DashboardContent, DashboardPanelGrid } from "@/components/layout/containers";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { PickupTaskRecord } from "@/lib/allocations-api";
import { ApiError } from "@/lib/api-client";
import {
  fetchPickupDetail,
  validateDeliveryOtpInput,
  verifyDeliveryOtp
} from "@/lib/deliveries-api";

function ShelterVerifyOtpContent() {
  const params = useParams<{ taskId: string }>();
  const taskId = params?.taskId ?? "";
  const session = useAuthenticatedSession();
  const scope = useShelterMembershipScope(session);

  const [task, setTask] = React.useState<PickupTaskRecord | null>(null);
  const [loaded, setLoaded] = React.useState(false);
  const [arrivedConfirmed, setArrivedConfirmed] = React.useState(false);
  const [otpInput, setOtpInput] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [errorCode, setErrorCode] = React.useState<string | null>(null);
  const [verifiedMsg, setVerifiedMsg] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (
      session.status !== "authenticated" ||
      !session.accessToken ||
      !scope.authorized ||
      !taskId
    ) {
      return;
    }
    let active = true;

    void fetchPickupDetail(session.accessToken, scope.orgId, taskId).then(
      (fetched) => {
        if (!active) return;
        setTask(fetched);
        setErrorMsg(null);
        setLoaded(true);
      },
      (err: unknown) => {
        if (!active) return;
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Unable to load delivery verification task."
        );
        setLoaded(true);
      }
    );

    return () => {
      active = false;
    };
  }, [session.status, session.accessToken, scope.authorized, scope.orgId, taskId]);

  const qs =
    scope.orgId || scope.shelterId
      ? `?${new URLSearchParams({
          ...(scope.orgId ? { orgId: scope.orgId } : {}),
          ...(scope.shelterId ? { shelterId: scope.shelterId } : {})
        }).toString()}`
      : "";
  const nav = ShelterSidebar({
    activeRoute: "deliveries",
    orgId: scope.orgId,
    shelterId: scope.shelterId
  });
  const loading =
    session.status === "authenticated" && scope.authorized && !loaded;

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    if (!session.accessToken || !scope.orgId || !task) return;
    if (!arrivedConfirmed) {
      setErrorMsg(
        "Confirm that all allocated blankets have physically arrived before submitting the OTP."
      );
      setErrorCode("VALIDATION_ERROR");
      return;
    }

    let cleanOtp: string;
    try {
      cleanOtp = validateDeliveryOtpInput(otpInput);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Enter 6 numeric digits.");
      setErrorCode("VALIDATION_ERROR");
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    setErrorCode(null);
    setVerifiedMsg(null);

    try {
      const result = await verifyDeliveryOtp(
        session.accessToken,
        scope.orgId,
        task.taskId,
        cleanOtp
      );
      setTask(result.task);
      setVerifiedMsg(
        `Verified! ${result.task.quantity} blankets delivered and recorded against request ${result.request.requestId}.`
      );
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorCode(err.code);
        setErrorMsg(err.message);
      } else {
        setErrorCode("ERROR");
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Delivery verification failed."
        );
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <DashboardShell sidebar={nav.sidebar} sidebarFooter={nav.footer}>
      <DashboardContent>
        <div>
          <Link
            href={`/shelter/deliveries${qs}`}
            className="inline-flex items-center gap-wb-xs text-label-md text-primary-blue hover:underline"
          >
            <ArrowLeft size={ICON_SIZES.ui} aria-hidden="true" />
            <span>Back to Incoming Deliveries</span>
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
              Loading OTP verification...
            </span>
          </Card>
        ) : !scope.authorized ? (
          <AlertBanner
            tone="warning"
            icon={ShieldAlert}
            title="Assigned Shelter Manager Required"
          >
            Only the assigned shelter manager can verify physical delivery.
          </AlertBanner>
        ) : !task ? (
          <AlertBanner tone="error" icon={AlertCircle} title="Load Error">
            {errorMsg ?? "Delivery task not found."}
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
                    {task.taskId} • {task.allocationId} • {task.requestId}
                  </span>
                  <h1 className="mt-wb-xs text-headline-md text-light-on-surface">
                    Verify Physical Delivery
                  </h1>
                  <p className="mt-wb-xs text-body-sm text-light-on-surface-muted">
                    Ask the assigned volunteer for their 6-digit delivery code to
                    confirm physical receipt.
                  </p>
                </div>
                <PickupTaskStatusPill status={task.status} />
              </div>

              <div className="grid grid-cols-1 gap-wb-md rounded-md border border-light-border bg-light-surface-subtle p-wb-base md:grid-cols-3">
                <div>
                  <p className="text-label-sm text-light-on-surface-muted">
                    Source Centre
                  </p>
                  <p className="mt-wb-xs text-label-md">
                    {task.centreName ?? task.centreId}
                  </p>
                </div>
                <div>
                  <p className="text-label-sm text-light-on-surface-muted">
                    Assigned Volunteer
                  </p>
                  <p className="mt-wb-xs text-label-md text-numeric">
                    {task.volunteerId ?? "—"}
                  </p>
                </div>
                <div>
                  <p className="text-label-sm text-light-on-surface-muted">
                    Expected Quantity
                  </p>
                  <p className="mt-wb-xs text-label-md text-primary-blue text-numeric">
                    {task.quantity} blankets
                  </p>
                </div>
              </div>

              {verifiedMsg ? (
                <AlertBanner
                  tone="success"
                  icon={CheckCircle2}
                  title="Delivery Verified"
                >
                  <p>{verifiedMsg}</p>
                  <Link
                    href={`/shelter/history${qs}`}
                    className={buttonVariants({
                      variant: "secondary",
                      size: "compact",
                      className: "mt-wb-sm"
                    })}
                  >
                    View Delivery History
                  </Link>
                </AlertBanner>
              ) : null}

              {errorMsg ? (
                <AlertBanner
                  tone={errorCode === "OTP_EXPIRED" ? "warning" : "error"}
                  icon={AlertCircle}
                  title={
                    errorCode === "OTP_LOCKED"
                      ? "Verification Locked (Max Attempts)"
                      : errorCode === "OTP_EXPIRED"
                        ? "Verification Code Expired"
                        : "Verification Failed"
                  }
                >
                  {errorMsg}
                </AlertBanner>
              ) : null}

              {task.status === "DELIVERED" ? (
                <div className="flex flex-wrap items-center justify-between gap-wb-md border-t border-light-border pt-wb-md">
                  <p className="text-body-sm text-light-on-surface-muted">
                    Completed{" "}
                    {task.deliveredAt
                      ? new Date(task.deliveredAt).toLocaleString()
                      : ""}
                    . Duplicate verifications are blocked.
                  </p>
                  <Link
                    href={`/shelter/history${qs}`}
                    className={buttonVariants({
                      variant: "outline",
                      size: "action"
                    })}
                  >
                    Go to Delivery History
                  </Link>
                </div>
              ) : task.status !== "IN_TRANSIT" ? (
                <AlertBanner
                  tone="warning"
                  icon={AlertCircle}
                  title="Handover Required First"
                >
                  This task is currently {task.status}. Verification unlocks once
                  the collection centre confirms physical handover (IN_TRANSIT).
                </AlertBanner>
              ) : (
                <form
                  onSubmit={(e) => void handleVerify(e)}
                  className="flex flex-col gap-wb-md"
                >
                  <label className="flex cursor-pointer items-start gap-wb-sm">
                    <input
                      type="checkbox"
                      checked={arrivedConfirmed}
                      onChange={(e) => setArrivedConfirmed(e.target.checked)}
                      className="mt-1 rounded border-light-border text-primary-blue"
                    />
                    <span className="text-body-sm text-light-on-surface">
                      I confirm that all{" "}
                      <strong className="text-numeric">
                        {task.quantity} allocated blankets
                      </strong>{" "}
                      have physically arrived in acceptable condition.
                    </span>
                  </label>

                  <label className="flex max-w-sm flex-col gap-wb-xs">
                    <span className="text-label-sm text-light-on-surface">
                      Six-Digit Delivery Verification Code
                    </span>
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={7}
                      value={otpInput}
                      onChange={(e) => setOtpInput(e.target.value)}
                      placeholder="• • • • • •"
                      disabled={submitting || errorCode === "OTP_LOCKED"}
                      className="rounded-btn border border-light-border bg-light-surface px-wb-md py-wb-sm text-center font-heading text-headline-md tracking-widest text-light-on-surface text-numeric"
                    />
                  </label>

                  <div className="flex flex-wrap items-center justify-between gap-wb-md border-t border-light-border pt-wb-md">
                    <p className="text-body-sm text-light-on-surface-muted">
                      If quantity differs from {task.quantity}, do not confirm —
                      contact your NGO administrator.
                    </p>
                    <Button
                      type="submit"
                      variant="default"
                      size="action"
                      disabled={submitting || errorCode === "OTP_LOCKED"}
                    >
                      {submitting ? "Verifying OTP..." : "Verify Delivery"}
                    </Button>
                  </div>
                </form>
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
                  Verification Security
                </h2>
              </div>
              <ul className="flex flex-col gap-wb-sm text-body-sm text-light-on-surface-muted">
                <li>
                  • Code is valid for <strong>10 minutes</strong>.
                </li>
                <li>
                  • Maximum <strong>5 verification attempts</strong> before lock.
                </li>
                <li>
                  • One-time atomic use: delivered stock increments once only.
                </li>
                <li>
                  • Restricted to the assigned Shelter Manager.
                </li>
              </ul>
            </Card>
          </DashboardPanelGrid>
        )}
      </DashboardContent>
    </DashboardShell>
  );
}

export default function ShelterVerifyOtpPage() {
  return (
    <React.Suspense fallback={<div className="min-h-screen bg-light-surface-subtle" />}>
      <ShelterVerifyOtpContent />
    </React.Suspense>
  );
}
