"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  History,
  KeyRound,
  Loader2,
  PackageSearch,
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
import {
  DashboardContent,
  DashboardPanelGrid,
  MetricCardGrid
} from "@/components/layout/containers";
import { AlertBanner } from "@/components/shared/alert-banner";
import { EmptyState } from "@/components/shared/empty-state";
import { ICON_SIZES } from "@/components/shared/icon";
import { MetricCard } from "@/components/shared/metric-card";
import { StatusPill } from "@/components/shared/status-pill";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { PickupTaskRecord } from "@/lib/allocations-api";
import {
  fetchPickups,
  formatCountdownRemaining,
  isPickupClaimExpired
} from "@/lib/deliveries-api";
import { cn } from "@/lib/utils";

function VolunteerDashboardContent() {
  const session = useAuthenticatedSession();
  const scope = useVolunteerScope(session);

  const [tasks, setTasks] = React.useState<PickupTaskRecord[]>([]);
  const [loaded, setLoaded] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [nowMs, setNowMs] = React.useState(() => Date.now());

  React.useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  const loadTasks = React.useCallback((token: string, orgId: string) => {
    return fetchPickups(token, orgId, { limit: 100 }).then(
      (res) => {
        setTasks(res.items);
        setError(null);
        setLoaded(true);
      },
      (err: unknown) => {
        setError(
          err instanceof Error ? err.message : "Unable to load volunteer tasks."
        );
        setLoaded(true);
      }
    );
  }, []);

  React.useEffect(() => {
    if (
      session.status !== "authenticated" ||
      !session.accessToken ||
      !scope.authorized
    ) {
      return;
    }
    void loadTasks(session.accessToken, scope.orgId);
  }, [session.status, session.accessToken, scope.authorized, scope.orgId, loadTasks]);

  const qs = scope.orgId
    ? `?${new URLSearchParams({ orgId: scope.orgId }).toString()}`
    : "";
  const nav = VolunteerSidebar({ activeRoute: "overview", orgId: scope.orgId });
  const loading =
    session.status === "authenticated" && scope.authorized && !loaded;

  const userId = session.user?.userId;
  const availableCount = tasks.filter(
    (t) => t.status === "AVAILABLE" || isPickupClaimExpired(t, nowMs)
  ).length;
  const myActiveTasks = tasks.filter(
    (t) =>
      t.volunteerId === userId &&
      ((t.status === "CLAIMED" && !isPickupClaimExpired(t, nowMs)) ||
        t.status === "IN_TRANSIT")
  );
  const myClaimedCount = myActiveTasks.filter((t) => t.status === "CLAIMED").length;
  const myInTransitCount = myActiveTasks.filter(
    (t) => t.status === "IN_TRANSIT"
  ).length;
  const myDeliveredTasks = tasks.filter(
    (t) => t.volunteerId === userId && t.status === "DELIVERED"
  );
  const verifiedBlankets = myDeliveredTasks.reduce(
    (sum, t) => sum + t.quantity,
    0
  );

  return (
    <DashboardShell
      sidebar={nav.sidebar}
      sidebarFooter={nav.footer}
      headerRight={
        <div className="flex items-center gap-wb-sm">
          <StatusPill
            tone="success"
            icon={CheckCircle2}
            label={scope.orgId ? `Active Member • ${scope.orgId}` : "Volunteer"}
          />
          {session.accessToken && scope.authorized ? (
            <Button
              type="button"
              variant="outline"
              size="compact"
              onClick={() => void loadTasks(session.accessToken!, scope.orgId)}
              className="gap-wb-xs"
            >
              <RefreshCw size={ICON_SIZES.badge} aria-hidden="true" />
              <span>Refresh</span>
            </Button>
          ) : null}
        </div>
      }
    >
      <DashboardContent>
        {session.status === "loading" || loading ? (
          <Card padding="feature" className="flex items-center gap-wb-md">
            <Loader2
              size={ICON_SIZES.header}
              className="animate-spin text-primary-blue"
              aria-hidden="true"
            />
            <span className="text-body-md text-light-on-surface-muted">
              Loading volunteer pickup tasks...
            </span>
          </Card>
        ) : !scope.authorized ? (
          <AlertBanner
            tone="warning"
            icon={ShieldAlert}
            title="Approved Volunteer Membership Required"
          >
            <p>
              You need an active volunteer membership with an approved NGO to
              claim blanket pickups and generate shelter delivery codes.
            </p>
            <div className="mt-wb-sm flex flex-wrap gap-wb-sm">
              <Link
                href="/volunteer/apply"
                className={buttonVariants({ variant: "default", size: "compact" })}
              >
                Apply to Volunteer
              </Link>
              <Link
                href="/volunteer/status"
                className={buttonVariants({ variant: "outline", size: "compact" })}
              >
                Check Application Status
              </Link>
              <Link
                href="/workspaces"
                className={buttonVariants({ variant: "outline", size: "compact" })}
              >
                Switch Workspace
              </Link>
            </div>
          </AlertBanner>
        ) : (
          <>
            <Card
              padding="feature"
              className="flex flex-col justify-between gap-wb-lg lg:flex-row lg:items-center"
            >
              <div className="flex flex-col gap-wb-xs">
                <span className="text-label-sm uppercase tracking-wider text-primary-blue">
                  Volunteer Workspace • {scope.orgId}
                </span>
                <h1 className="text-headline-lg-mobile lg:text-headline-lg text-light-on-surface">
                  Welcome, {session.user?.name ?? "Volunteer"}
                </h1>
                <p className="text-body-md text-light-on-surface-muted">
                  Claim allocated blanket pickups, confirm physical handover at
                  the collection centre, and complete shelter delivery with a
                  recipient-issued OTP.
                </p>
              </div>
              <div className="flex flex-wrap gap-wb-sm shrink-0">
                <Link
                  href={`/volunteer/pickups${qs}`}
                  className={buttonVariants({ variant: "default", size: "action" })}
                >
                  Find Available Pickups
                </Link>
                <Link
                  href={`/volunteer/history${qs}`}
                  className={buttonVariants({ variant: "outline", size: "action" })}
                >
                  View Delivery History
                </Link>
              </div>
            </Card>

            {error ? (
              <AlertBanner tone="error" icon={AlertCircle} title="Load Error">
                {error}
              </AlertBanner>
            ) : null}

            <MetricCardGrid className="grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
              <MetricCard
                label="Available Pickups"
                value={availableCount}
                tone="primary"
              />
              <MetricCard
                label="Claimed Tasks"
                value={myClaimedCount}
                tone="amber"
              />
              <MetricCard
                label="In Transit"
                value={myInTransitCount}
                tone="info"
              />
              <MetricCard
                label="Completed Deliveries"
                value={myDeliveredTasks.length}
                tone="success"
              />
              <MetricCard
                label="Verified Blankets"
                value={verifiedBlankets}
                tone="success"
              />
            </MetricCardGrid>

            <div id="active-tasks">
              <DashboardPanelGrid className="grid-cols-1 lg:grid-cols-3">
              <Card padding="none" className="lg:col-span-2 overflow-hidden">
                <div className="flex items-center justify-between border-b border-light-border px-wb-lg py-wb-md">
                  <h2 className="font-heading text-title-md text-light-on-surface">
                    My Active Pickup & Delivery Tasks
                  </h2>
                  <Link
                    href={`/volunteer/pickups${qs}`}
                    className="text-label-sm text-primary-blue hover:underline"
                  >
                    Browse All Available
                  </Link>
                </div>

                {myActiveTasks.length === 0 ? (
                  <div className="p-wb-lg">
                    <EmptyState
                      icon={Truck}
                      title="No active pickup assignments"
                      description="Claim an available blanket pickup task to start a delivery."
                      actionLabel="Browse Available Pickups"
                      actionHref={`/volunteer/pickups${qs}`}
                    />
                  </div>
                ) : (
                  <div className="divide-y divide-light-border">
                    {myActiveTasks.map((task) => {
                      const targetHref =
                        task.status === "IN_TRANSIT"
                          ? `/volunteer/in-transit/${encodeURIComponent(task.taskId)}${qs}`
                          : `/volunteer/active/${encodeURIComponent(task.taskId)}${qs}`;
                      return (
                        <div
                          key={task.taskId}
                          className="flex flex-col justify-between gap-wb-md p-wb-lg sm:flex-row sm:items-center"
                        >
                          <div className="flex flex-col gap-wb-xs">
                            <div className="flex flex-wrap items-center gap-wb-sm">
                              <span className="text-label-md text-light-on-surface text-numeric">
                                {task.taskId.slice(0, 8)} • {task.quantity} Blankets
                              </span>
                              <PickupTaskStatusPill status={task.status} />
                            </div>
                            <p className="text-body-sm text-light-on-surface-muted">
                              {task.centreName ?? task.centreId} →{" "}
                              {task.shelterName ?? task.shelterId}
                            </p>
                            {task.status === "CLAIMED" ? (
                              <p className="flex items-center gap-wb-xs text-body-sm text-on-amber-tint text-numeric">
                                <Clock size={ICON_SIZES.badge} aria-hidden="true" />
                                <span>
                                  Awaiting centre handover •{" "}
                                  {formatCountdownRemaining(task.claimExpiresAt, nowMs)}
                                </span>
                              </p>
                            ) : (
                              <p className="flex items-center gap-wb-xs text-body-sm text-primary-blue">
                                <KeyRound size={ICON_SIZES.badge} aria-hidden="true" />
                                <span>
                                  Handed over • Request OTP at shelter arrival
                                </span>
                              </p>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-wb-sm shrink-0">
                            <Link
                              href={targetHref}
                              className={buttonVariants({
                                variant: "default",
                                size: "compact"
                              })}
                            >
                              {task.status === "IN_TRANSIT"
                                ? "Open In-Transit"
                                : "View Task"}
                            </Link>
                            {task.status === "IN_TRANSIT" ? (
                              <Link
                                href={`/volunteer/otp/${encodeURIComponent(task.taskId)}${qs}`}
                                className={buttonVariants({
                                  variant: "secondary",
                                  size: "compact"
                                })}
                              >
                                Delivery OTP
                              </Link>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>

              <Card
                padding="standard"
                className="border-light-border bg-primary-tint flex flex-col gap-wb-md"
              >
                <div className="flex items-center gap-wb-sm">
                  <ShieldCheck
                    size={ICON_SIZES.header}
                    className="text-primary-blue"
                    aria-hidden="true"
                  />
                  <h2 className="font-heading text-title-md text-on-primary-tint">
                    Safe & Verified Delivery
                  </h2>
                </div>
                <ol className="flex flex-col gap-wb-sm text-body-sm text-on-primary-tint">
                  <li>
                    1. Claim an available task (2-hour window before physical
                    handover).
                  </li>
                  <li>
                    2. Collection Centre Manager confirms physical handover (task
                    moves to <strong>In Transit</strong>).
                  </li>
                  <li>
                    3. At shelter arrival, tap Request Delivery OTP, obtain the
                    6-digit code from the Shelter Manager after they inspect the
                    blankets, and enter it to complete delivery.
                  </li>
                </ol>
                <div className="pt-wb-xs">
                  <Link
                    href={`/volunteer/history${qs}`}
                    className={cn(
                      buttonVariants({ variant: "outline", size: "compact" }),
                      "gap-wb-xs bg-light-surface"
                    )}
                  >
                    <History size={ICON_SIZES.badge} aria-hidden="true" />
                    <span>Completed Receipts</span>
                  </Link>
                </div>
              </Card>
            </DashboardPanelGrid>
            </div>

            <Card padding="standard" className="flex flex-wrap items-center justify-between gap-wb-md">
              <div className="flex items-center gap-wb-sm">
                <PackageSearch
                  size={ICON_SIZES.header}
                  className="text-primary-blue"
                  aria-hidden="true"
                />
                <span className="text-body-sm text-light-on-surface-muted">
                  Want to apply to another NGO or check pending applications?
                </span>
              </div>
              <Link
                href="/volunteer/status"
                className={buttonVariants({ variant: "outline", size: "compact" })}
              >
                Volunteer Applications
              </Link>
            </Card>
          </>
        )}
      </DashboardContent>
    </DashboardShell>
  );
}

export default function VolunteerDashboardPage() {
  return (
    <React.Suspense fallback={<div className="min-h-screen bg-light-surface-subtle" />}>
      <VolunteerDashboardContent />
    </React.Suspense>
  );
}
