"use client";
import {useLive} from "@/components/live/realtime";
import {Tracking} from "@/components/live/tracking";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  Clock,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Truck,
  Warehouse
} from "lucide-react";
import { useAuthenticatedSession } from "@/components/auth/session-header";
import { PickupTaskStatusPill } from "@/components/allocations/role-sidebars";
import { CentreSidebar } from "@/components/donations/role-sidebars";
import { useCentreMembershipScope } from "@/components/donations/use-centre-scope";
import { DashboardShell } from "@/components/layout/app-shell";
import { DashboardContent, MetricCardGrid } from "@/components/layout/containers";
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

function CentrePickupsContent() {
  const update=useLive()?.version;
  const session = useAuthenticatedSession();
  const scope = useCentreMembershipScope(session);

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
          err instanceof Error
            ? err.message
            : "Unable to load centre pickup tasks."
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
  }, [update, session.status, session.accessToken, scope.authorized, scope.orgId, loadTasks]);

  const qs =
    scope.orgId || scope.centreId
      ? `?${new URLSearchParams({
          ...(scope.orgId ? { orgId: scope.orgId } : {}),
          ...(scope.centreId ? { centreId: scope.centreId } : {})
        }).toString()}`
      : "";
  const nav = CentreSidebar({
    activeRoute: "pickups",
    orgId: scope.orgId,
    centreId: scope.centreId
  });
  const loading =
    session.status === "authenticated" && scope.authorized && !loaded;

  const readyHandover = tasks.filter(
    (t) => t.status === "CLAIMED" && !isPickupClaimExpired(t, nowMs)
  );
  const awaitingVolunteer = tasks.filter(
    (t) => t.status === "AVAILABLE" || isPickupClaimExpired(t, nowMs)
  );
  const inTransitCount = tasks.filter((t) => t.status === "IN_TRANSIT").length;
  const deliveredCount = tasks.filter((t) => t.status === "DELIVERED").length;

  return (
    <DashboardShell
      sidebar={nav.sidebar}
      sidebarFooter={nav.footer}
      headerRight={
        <div className="flex items-center gap-wb-sm">
          <StatusPill
            tone="primary"
            icon={Warehouse}
            label={scope.centreId || "Collection Centre"}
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
        <div className="flex flex-wrap items-end justify-between gap-wb-md">
          <div>
            <span className="text-label-sm uppercase tracking-wider text-primary-blue">
              Collection Centre Dispatch • {scope.orgId || "—"}
            </span>
            <h1 className="text-headline-lg-mobile lg:text-headline-lg text-light-on-surface">
              Volunteer Pickups & Physical Handover
            </h1>
          </div>
          <Link
            href={`/centre/inventory${qs}`}
            className={buttonVariants({ variant: "outline", size: "compact" })}
          >
            View Centre Inventory
          </Link>
        </div>

        {scope.authorized && <Tracking org={scope.orgId} tasks={tasks} phase="CLAIMED"/>}
        {session.status === "loading" || loading ? (
          <Card padding="feature" className="flex items-center gap-wb-md">
            <Loader2
              size={ICON_SIZES.header}
              className="animate-spin text-primary-blue"
              aria-hidden="true"
            />
            <span className="text-body-md text-light-on-surface-muted">
              Loading centre pickup tasks...
            </span>
          </Card>
        ) : !scope.authorized ? (
          <AlertBanner
            tone="warning"
            icon={ShieldAlert}
            title="Collection Centre Manager Scope Required"
          >
            Sign in with an active collection centre manager membership to
            confirm physical handovers.
          </AlertBanner>
        ) : (
          <>
            {error ? (
              <AlertBanner tone="error" icon={AlertCircle} title="Load Error">
                {error}
              </AlertBanner>
            ) : null}

            <MetricCardGrid className="grid-cols-2 lg:grid-cols-4">
              <MetricCard
                label="Ready for Handover"
                value={readyHandover.length}
                tone="amber"
              />
              <MetricCard
                label="Awaiting Volunteer"
                value={awaitingVolunteer.length}
                tone="primary"
              />
              <MetricCard
                label="In Transit"
                value={inTransitCount}
                tone="info"
              />
              <MetricCard
                label="Delivered"
                value={deliveredCount}
                tone="success"
              />
            </MetricCardGrid>

            {tasks.length === 0 ? (
              <Card padding="feature">
                <EmptyState
                  icon={Truck}
                  title="No pickup tasks at this centre yet"
                  description="When your NGO allocates reserved blanket inventory from this centre to a shelter request, pickup tasks appear here."
                />
              </Card>
            ) : (
              <Card padding="none" className="overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="border-b border-light-border bg-light-surface-subtle">
                        <th className="px-wb-lg py-wb-md text-label-sm text-light-on-surface-muted">
                          Task ID
                        </th>
                        <th className="px-wb-lg py-wb-md text-label-sm text-light-on-surface-muted">
                          Destination Shelter
                        </th>
                        <th className="px-wb-lg py-wb-md text-label-sm text-light-on-surface-muted">
                          Volunteer
                        </th>
                        <th className="px-wb-lg py-wb-md text-label-sm text-light-on-surface-muted">
                          Quantity
                        </th>
                        <th className="px-wb-lg py-wb-md text-label-sm text-light-on-surface-muted">
                          Status & Claim Window
                        </th>
                        <th className="px-wb-lg py-wb-md text-right text-label-sm text-light-on-surface-muted">
                          Action
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-light-border">
                      {tasks.map((task) => {
                        const expired = isPickupClaimExpired(task, nowMs);
                        return (
                          <tr key={task.taskId}>
                            <td className="px-wb-lg py-wb-md text-label-md text-light-on-surface text-numeric">
                              {task.taskId}
                            </td>
                            <td className="px-wb-lg py-wb-md text-body-sm text-light-on-surface">
                              {task.shelterName ?? task.shelterId}
                            </td>
                            <td className="px-wb-lg py-wb-md text-body-sm text-light-on-surface-muted text-numeric">
                              {task.volunteerId
                                ? `${task.volunteerId.slice(0, 12)}...`
                                : "Unclaimed"}
                            </td>
                            <td className="px-wb-lg py-wb-md text-label-md text-primary-blue text-numeric">
                              {task.quantity} blankets
                            </td>
                            <td className="px-wb-lg py-wb-md">
                              <div className="flex flex-col gap-wb-xs">
                                {expired ? (
                                  <StatusPill
                                    tone="urgent"
                                    icon={Clock}
                                    label="Claim Expired"
                                  />
                                ) : (
                                  <PickupTaskStatusPill status={task.status} />
                                )}
                                {task.status === "CLAIMED" && !expired ? (
                                  <span className="text-body-sm text-on-amber-tint text-numeric">
                                    {formatCountdownRemaining(
                                      task.claimExpiresAt,
                                      nowMs
                                    )}
                                  </span>
                                ) : null}
                              </div>
                            </td>
                            <td className="px-wb-lg py-wb-md text-right">
                              {task.status === "CLAIMED" && !expired ? (
                                <Link
                                  href={`/centre/handover/${encodeURIComponent(task.taskId)}${qs}`}
                                  className={buttonVariants({
                                    variant: "default",
                                    size: "compact"
                                  })}
                                >
                                  Confirm Handover
                                </Link>
                              ) : (
                                <Link
                                  href={`/centre/handover/${encodeURIComponent(task.taskId)}${qs}`}
                                  className="text-label-sm text-primary-blue hover:underline"
                                >
                                  Inspect
                                </Link>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}
          </>
        )}
      </DashboardContent>
    </DashboardShell>
  );
}

export default function CentrePickupsPage() {
  return (
    <React.Suspense fallback={<div className="min-h-screen bg-light-surface-subtle" />}>
      <CentrePickupsContent />
    </React.Suspense>
  );
}
