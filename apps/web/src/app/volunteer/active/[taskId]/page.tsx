"use client";
import {useLive} from "@/components/live/realtime";
import {Tracking} from "@/components/live/tracking";

import * as React from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Clock,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Truck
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
  isPickupClaimExpired,
  releasePickupTask
} from "@/lib/deliveries-api";
import { cn } from "@/lib/utils";

function VolunteerActiveTaskContent() {
  const params = useParams<{ taskId: string }>();
  const taskId = params?.taskId ?? "";
  const router = useRouter();
  const update=useLive()?.version;
  const session = useAuthenticatedSession();
  const scope = useVolunteerScope(session);

  const [task, setTask] = React.useState<PickupTaskRecord | null>(null);
  const [loaded, setLoaded] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [showReleaseConfirm, setShowReleaseConfirm] = React.useState(false);
  const [releaseReason, setReleaseReason] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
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
          setError(null);
          setLoaded(true);
        },
        (err: unknown) => {
          setError(
            err instanceof Error ? err.message : "Unable to load pickup task."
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
  }, [update, session.status, session.accessToken, scope.authorized, scope.orgId, loadTask]);

  const qs = scope.orgId
    ? `?${new URLSearchParams({ orgId: scope.orgId }).toString()}`
    : "";
  const nav = VolunteerSidebar({ activeRoute: "active", orgId: scope.orgId });
  const loading =
    session.status === "authenticated" && scope.authorized && !loaded;

  async function handleRelease() {
    if (!session.accessToken || !scope.orgId || !task) return;
    setSubmitting(true);
    setError(null);
    try {
      await releasePickupTask(
        session.accessToken,
        scope.orgId,
        task.taskId,
        releaseReason.trim() || undefined
      );
      router.push(`/volunteer/pickups${qs}`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to release pickup claim."
      );
      setShowReleaseConfirm(false);
    } finally {
      setSubmitting(false);
    }
  }

  const claimExpired = task ? isPickupClaimExpired(task, nowMs) : false;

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
              <span>Refresh</span>
            </Button>
          </div>
        ) : null
      }
    >
      <DashboardContent>
        <div>
          <Link
            href={`/volunteer${qs}`}
            className="inline-flex items-center gap-wb-xs text-label-md text-primary-blue hover:underline"
          >
            <ArrowLeft size={ICON_SIZES.ui} aria-hidden="true" />
            <span>Back to Volunteer Overview</span>
          </Link>
        </div>

        {scope.authorized && <Tracking org={scope.orgId} tasks={task?[task]:[]} />}
        {session.status === "loading" || loading ? (
          <Card padding="feature" className="flex items-center gap-wb-md">
            <Loader2
              size={ICON_SIZES.header}
              className="animate-spin text-primary-blue"
              aria-hidden="true"
            />
            <span className="text-body-md text-light-on-surface-muted">
              Loading pickup assignment...
            </span>
          </Card>
        ) : !scope.authorized ? (
          <AlertBanner
            tone="warning"
            icon={ShieldAlert}
            title="Volunteer Membership Required"
          >
            Active volunteer membership required to inspect tasks.
          </AlertBanner>
        ) : error && !task ? (
          <AlertBanner tone="error" icon={AlertCircle} title="Load Error">
            {error}
          </AlertBanner>
        ) : !task ? (
          <AlertBanner tone="error" icon={AlertCircle} title="Not Found">
            Pickup task not found.
          </AlertBanner>
        ) : (
          <>
            {task.status === "CLAIMED" ? (
              <AlertBanner
                tone={claimExpired ? "error" : "warning"}
                icon={Clock}
                title={
                  claimExpired
                    ? "Claim Window Expired Before Handover"
                    : "Awaiting Physical Handover at Collection Centre"
                }
              >
                {claimExpired
                  ? "The 2-hour pre-handover claim window has expired. Another volunteer may reclaim this task unless you release it or reclaim."
                  : "Arrive at the collection centre so the Centre Manager can confirm physical handover. Your task then moves to In Transit."}
              </AlertBanner>
            ) : null}

            {error ? (
              <AlertBanner tone="error" icon={AlertCircle} title="Action Failed">
                {error}
              </AlertBanner>
            ) : null}

            <DashboardPanelGrid className="grid-cols-1 xl:grid-cols-3 items-start">
              <Card
                padding="feature"
                className="xl:col-span-2 flex flex-col gap-wb-lg"
              >
                <div className="flex flex-wrap items-start justify-between gap-wb-md border-b border-light-border pb-wb-md">
                  <div>
                    <span className="text-label-sm uppercase tracking-wider text-primary-blue text-numeric">
                      {task.taskId} • BLANKETS • {task.quantity} UNITS
                    </span>
                    <h1 className="mt-wb-xs text-headline-md text-light-on-surface">
                      {task.centreName ?? task.centreId} →{" "}
                      {task.shelterName ?? task.shelterId}
                    </h1>
                    {task.status === "CLAIMED" ? (
                      <p className="mt-wb-xs text-body-sm text-on-amber-tint text-numeric">
                        Claim countdown:{" "}
                        {formatCountdownRemaining(task.claimExpiresAt, nowMs)}
                      </p>
                    ) : null}
                  </div>
                  <PickupTaskStatusPill status={task.status} />
                </div>

                <div className="grid grid-cols-1 gap-wb-md md:grid-cols-2">
                  <div className="rounded-md border border-light-border bg-light-surface-subtle p-wb-base">
                    <p className="text-label-sm text-light-on-surface-muted">
                      Pickup Location
                    </p>
                    <p className="mt-wb-xs text-label-md text-light-on-surface">
                      {task.centreName ?? task.centreId}
                    </p>
                    <p className="mt-wb-xs text-body-sm text-light-on-surface-muted text-numeric">
                      Centre ID: {task.centreId}
                    </p>
                  </div>
                  <div className="rounded-md border border-light-border bg-light-surface-subtle p-wb-base">
                    <p className="text-label-sm text-light-on-surface-muted">
                      Destination Shelter
                    </p>
                    <p className="mt-wb-xs text-label-md text-light-on-surface">
                      {task.shelterName ?? task.shelterId}
                    </p>
                    <p className="mt-wb-xs text-body-sm text-light-on-surface-muted text-numeric">
                      Shelter ID: {task.shelterId}
                    </p>
                  </div>
                </div>

                <div className="rounded-md border border-light-border p-wb-base">
                  <p className="text-label-sm text-light-on-surface-muted">
                    Handover Protocol
                  </p>
                  <p className="mt-wb-xs text-body-sm text-light-on-surface">
                    Present your WarmBridge account at the centre desk. Only
                    depart with the blankets after the Centre Manager records
                    physical handover (`CLAIMED → IN_TRANSIT`).
                  </p>
                </div>

                {showReleaseConfirm && task.status === "CLAIMED" ? (
                  <div className="rounded-md border border-raspberry-pink bg-raspberry-tint p-wb-base flex flex-col gap-wb-sm">
                    <p className="text-label-md text-on-raspberry-tint">
                      Confirm Claim Release
                    </p>
                    <p className="text-body-sm text-on-raspberry-tint">
                      Releasing returns this task to Available Pickups. Reserved
                      NGO blanket stock remains protected until allocated/released
                      by an NGO Admin.
                    </p>
                    <input
                      type="text"
                      value={releaseReason}
                      onChange={(e) => setReleaseReason(e.target.value)}
                      placeholder="Optional note (e.g., vehicle unavailable)"
                      maxLength={240}
                      className="rounded-btn border border-light-border bg-light-surface px-wb-md py-wb-sm text-body-sm text-light-on-surface"
                    />
                    <div className="flex flex-wrap gap-wb-sm">
                      <Button
                        type="button"
                        variant="destructive"
                        size="action"
                        disabled={submitting}
                        onClick={() => void handleRelease()}
                      >
                        {submitting ? "Releasing..." : "Confirm Release"}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="action"
                        disabled={submitting}
                        onClick={() => setShowReleaseConfirm(false)}
                      >
                        Keep Claim
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-wb-md border-t border-light-border pt-wb-md">
                    {task.status === "CLAIMED" &&
                    task.volunteerId === session.user?.userId ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="action"
                        onClick={() => setShowReleaseConfirm(true)}
                        className="border-raspberry-pink text-raspberry-pink hover:bg-raspberry-tint"
                      >
                        Release Claim
                      </Button>
                    ) : (
                      <span className="text-body-sm text-light-on-surface-muted">
                        Request ID: {task.requestId}
                      </span>
                    )}

                    {task.status === "IN_TRANSIT" ? (
                      <div className="flex flex-wrap gap-wb-sm">
                        <Link
                          href={`/volunteer/in-transit/${encodeURIComponent(task.taskId)}${qs}`}
                          className={buttonVariants({
                            variant: "outline",
                            size: "action"
                          })}
                        >
                          <Truck size={ICON_SIZES.ui} aria-hidden="true" />
                          <span>In-Transit Details</span>
                        </Link>
                        <Link
                          href={`/volunteer/otp/${encodeURIComponent(task.taskId)}${qs}`}
                          className={buttonVariants({
                            variant: "default",
                            size: "action"
                          })}
                        >
                          <KeyRound size={ICON_SIZES.ui} aria-hidden="true" />
                          <span>Generate Delivery OTP</span>
                        </Link>
                      </div>
                    ) : null}
                  </div>
                )}
              </Card>

              <Card padding="standard" className="flex flex-col gap-wb-md">
                <h2 className="border-b border-light-border pb-wb-sm font-heading text-title-md text-light-on-surface">
                  Delivery Progress
                </h2>
                <ol className="flex flex-col gap-wb-md">
                  {[
                    {
                      step: 1,
                      title: "Task Claimed",
                      done:
                        task.status === "CLAIMED" ||
                        task.status === "IN_TRANSIT" ||
                        task.status === "DELIVERED",
                      active: task.status === "AVAILABLE"
                    },
                    {
                      step: 2,
                      title: "Awaiting Centre Handover",
                      done:
                        task.status === "IN_TRANSIT" ||
                        task.status === "DELIVERED",
                      active: task.status === "CLAIMED"
                    },
                    {
                      step: 3,
                      title: "In Transit (Custody Confirmed)",
                      done: task.status === "DELIVERED",
                      active: task.status === "IN_TRANSIT"
                    },
                    {
                      step: 4,
                      title: "Delivered & OTP Verified",
                      done: task.status === "DELIVERED",
                      active: false
                    }
                  ].map((item) => (
                    <li key={item.step} className="flex items-start gap-wb-sm">
                      <span
                        className={cn(
                          "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-label-sm",
                          item.done
                            ? "bg-success-tint text-on-success-tint"
                            : item.active
                              ? "bg-primary-blue text-on-primary-blue"
                              : "border border-light-border text-light-on-surface-muted"
                        )}
                      >
                        {item.done ? (
                          <Check size={ICON_SIZES.badge} aria-hidden="true" />
                        ) : (
                          item.step
                        )}
                      </span>
                      <span
                        className={cn(
                          "text-label-md",
                          item.active
                            ? "text-primary-blue"
                            : item.done
                              ? "text-light-on-surface"
                              : "text-light-on-surface-muted"
                        )}
                      >
                        {item.title}
                      </span>
                    </li>
                  ))}
                </ol>
              </Card>
            </DashboardPanelGrid>
          </>
        )}
      </DashboardContent>
    </DashboardShell>
  );
}

export default function VolunteerActiveTaskPage() {
  return (
    <React.Suspense fallback={<div className="min-h-screen bg-light-surface-subtle" />}>
      <VolunteerActiveTaskContent />
    </React.Suspense>
  );
}
