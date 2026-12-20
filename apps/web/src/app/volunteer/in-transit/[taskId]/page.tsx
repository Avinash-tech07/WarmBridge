"use client";
import {useLive} from "@/components/live/realtime";
import {Tracking} from "@/components/live/tracking";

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
  ShieldCheck,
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
import { fetchPickupDetail } from "@/lib/deliveries-api";

function VolunteerInTransitContent() {
  const params = useParams<{ taskId: string }>();
  const taskId = params?.taskId ?? "";
  const update=useLive()?.version;
  const session = useAuthenticatedSession();
  const scope = useVolunteerScope(session);

  const [task, setTask] = React.useState<PickupTaskRecord | null>(null);
  const [loaded, setLoaded] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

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
            err instanceof Error ? err.message : "Unable to load in-transit task."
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
              Loading in-transit delivery details...
            </span>
          </Card>
        ) : !scope.authorized ? (
          <AlertBanner
            tone="warning"
            icon={ShieldAlert}
            title="Volunteer Membership Required"
          >
            Active volunteer membership is required.
          </AlertBanner>
        ) : error && !task ? (
          <AlertBanner tone="error" icon={AlertCircle} title="Load Error">
            {error}
          </AlertBanner>
        ) : !task ? (
          <AlertBanner tone="error" icon={AlertCircle} title="Not Found">
            Delivery task not found.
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
                    {task.taskId} • {task.quantity} BLANKETS IN TRANSIT
                  </span>
                  <h1 className="mt-wb-xs text-headline-md text-light-on-surface">
                    Delivering to {task.shelterName ?? task.shelterId}
                  </h1>
                  <p className="mt-wb-xs text-body-sm text-light-on-surface-muted">
                    Handed over from {task.centreName ?? task.centreId}
                    {task.pickedUpAt
                      ? ` at ${new Date(task.pickedUpAt).toLocaleString()}`
                      : ""}
                    .
                  </p>
                </div>
                <PickupTaskStatusPill status={task.status} />
              </div>

              {task.status === "IN_TRANSIT" ? (
                <AlertBanner
                  tone="info"
                  icon={Truck}
                  title="In-Transit Custody Active"
                >
                  Pre-handover claim expiration no longer applies. Deliver the{" "}
                  <strong className="text-numeric">{task.quantity} blankets</strong>{" "}
                  to the destination shelter. Upon arrival, request the delivery
                  OTP, obtain the 6-digit code from the shelter manager, and
                  enter it to complete delivery.
                </AlertBanner>
              ) : task.status === "DELIVERED" ? (
                <AlertBanner
                  tone="success"
                  icon={CheckCircle2}
                  title="Delivery Verified & Completed"
                >
                  The destination shelter manager verified physical receipt
                  {task.deliveredAt
                    ? ` on ${new Date(task.deliveredAt).toLocaleString()}`
                    : ""}
                  .
                </AlertBanner>
              ) : (
                <AlertBanner
                  tone="warning"
                  icon={AlertCircle}
                  title="Handover Not Yet Confirmed"
                >
                  OTP verification unlocks after the collection centre manager
                  confirms physical handover.
                </AlertBanner>
              )}

              <div className="grid grid-cols-1 gap-wb-md md:grid-cols-2">
                <div className="rounded-md border border-light-border bg-light-surface-subtle p-wb-base">
                  <p className="text-label-sm text-light-on-surface-muted">
                    Origin Collection Centre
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
              </div>

              <div className="flex flex-wrap items-center justify-between gap-wb-md border-t border-light-border pt-wb-md">
                <span className="text-body-sm text-light-on-surface-muted text-numeric">
                  Allocation: {task.allocationId}
                </span>
                {task.status === "IN_TRANSIT" ? (
                  <Link
                    href={`/volunteer/otp/${encodeURIComponent(task.taskId)}${qs}`}
                    className={buttonVariants({
                      variant: "default",
                      size: "action"
                    })}
                  >
                    <KeyRound size={ICON_SIZES.ui} aria-hidden="true" />
                    <span>Request Delivery OTP</span>
                  </Link>
                ) : task.status === "DELIVERED" ? (
                  <Link
                    href={`/volunteer/history${qs}`}
                    className={buttonVariants({
                      variant: "secondary",
                      size: "action"
                    })}
                  >
                    View Delivery History
                  </Link>
                ) : null}
              </div>
            </Card>

            <Card padding="standard" className="flex flex-col gap-wb-md">
              <div className="flex items-center gap-wb-sm border-b border-light-border pb-wb-sm">
                <ShieldCheck
                  size={ICON_SIZES.header}
                  className="text-primary-blue"
                  aria-hidden="true"
                />
                <h2 className="font-heading text-title-md text-light-on-surface">
                  Chain of Custody
                </h2>
              </div>
              <p className="text-body-sm text-light-on-surface-muted">
                Upon arrival at the destination shelter, tap Request Delivery OTP
                so the Shelter Manager can review the blankets and generate a
                one-time 6-digit code for you to enter and complete delivery.
              </p>
            </Card>
          </DashboardPanelGrid>
        )}
      </DashboardContent>
    </DashboardShell>
  );
}

export default function VolunteerInTransitPage() {
  return (
    <React.Suspense fallback={<div className="min-h-screen bg-light-surface-subtle" />}>
      <VolunteerInTransitContent />
    </React.Suspense>
  );
}
