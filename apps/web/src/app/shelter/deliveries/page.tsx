"use client";
import {useLive} from "@/components/live/realtime";
import {Tracking} from "@/components/live/tracking";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  Home,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Truck
} from "lucide-react";
import { useAuthenticatedSession } from "@/components/auth/session-header";
import {
  PickupTaskStatusPill,
  ShelterSidebar
} from "@/components/allocations/role-sidebars";
import { useShelterMembershipScope } from "@/components/allocations/use-org-scope";
import { DashboardShell } from "@/components/layout/app-shell";
import { DashboardContent } from "@/components/layout/containers";
import { AlertBanner } from "@/components/shared/alert-banner";
import { EmptyState } from "@/components/shared/empty-state";
import { ICON_SIZES } from "@/components/shared/icon";
import { StatusPill } from "@/components/shared/status-pill";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { PickupTaskRecord } from "@/lib/allocations-api";
import { fetchPickups } from "@/lib/deliveries-api";

function ShelterDeliveriesContent() {
  const update=useLive()?.version;
  const session = useAuthenticatedSession();
  const scope = useShelterMembershipScope(session);

  const [tasks, setTasks] = React.useState<PickupTaskRecord[]>([]);
  const [loaded, setLoaded] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const loadDeliveries = React.useCallback((token: string, orgId: string) => {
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
            : "Unable to load shelter incoming deliveries."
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
    void loadDeliveries(session.accessToken, scope.orgId);
  }, [update, session.status,
    session.accessToken,
    scope.authorized,
    scope.orgId,
    loadDeliveries
  ]);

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

  const activeDeliveries = tasks.filter(
    (t) =>
      t.status === "IN_TRANSIT" ||
      t.status === "CLAIMED" ||
      t.status === "AVAILABLE"
  );

  return (
    <DashboardShell
      sidebar={nav.sidebar}
      sidebarFooter={nav.footer}
      headerRight={
        <div className="flex items-center gap-wb-sm">
          <StatusPill
            tone="primary"
            icon={Home}
            label={scope.shelterId || "Shelter Scope"}
          />
          {session.accessToken && scope.authorized ? (
            <Button
              type="button"
              variant="outline"
              size="compact"
              onClick={() => void loadDeliveries(session.accessToken!, scope.orgId)}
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
              Shelter Scoped Dispatch • {scope.orgId || "—"}
            </span>
            <h1 className="text-headline-lg-mobile lg:text-headline-lg text-light-on-surface">
              Incoming Blanket Deliveries
            </h1>
          </div>
          <Link
            href={`/shelter/history${qs}`}
            className={buttonVariants({ variant: "outline", size: "compact" })}
          >
            Delivery History
          </Link>
        </div>

        {scope.authorized && <Tracking org={scope.orgId} tasks={tasks} phase="IN_TRANSIT"/>}
        {session.status === "loading" || loading ? (
          <Card padding="feature" className="flex items-center gap-wb-md">
            <Loader2
              size={ICON_SIZES.header}
              className="animate-spin text-primary-blue"
              aria-hidden="true"
            />
            <span className="text-body-md text-light-on-surface-muted">
              Loading incoming shelter deliveries...
            </span>
          </Card>
        ) : !scope.authorized ? (
          <AlertBanner
            tone="warning"
            icon={ShieldAlert}
            title="Shelter Manager Scope Required"
          >
            Sign in with an active Shelter Manager membership to verify incoming
            deliveries.
          </AlertBanner>
        ) : error ? (
          <AlertBanner tone="error" icon={AlertCircle} title="Load Error">
            {error}
          </AlertBanner>
        ) : activeDeliveries.length === 0 ? (
          <Card padding="feature">
            <EmptyState
              icon={Truck}
              title="No active deliveries on the way"
              description="Allocated blanket requests awaiting pickup, claimed by a volunteer, or in transit to your shelter appear here."
              actionLabel="View Delivery History"
              actionHref={`/shelter/history${qs}`}
            />
          </Card>
        ) : (
          <Card padding="none" className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-light-border bg-light-surface-subtle">
                    <th className="px-wb-lg py-wb-md text-label-sm text-light-on-surface-muted">
                      Task & Allocation
                    </th>
                    <th className="px-wb-lg py-wb-md text-label-sm text-light-on-surface-muted">
                      Request
                    </th>
                    <th className="px-wb-lg py-wb-md text-label-sm text-light-on-surface-muted">
                      Source Centre
                    </th>
                    <th className="px-wb-lg py-wb-md text-label-sm text-light-on-surface-muted">
                      Expected
                    </th>
                    <th className="px-wb-lg py-wb-md text-label-sm text-light-on-surface-muted">
                      Status
                    </th>
                    <th className="px-wb-lg py-wb-md text-right text-label-sm text-light-on-surface-muted">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-border">
                  {activeDeliveries.map((task) => (
                    <tr key={task.taskId}>
                      <td className="px-wb-lg py-wb-md text-numeric">
                        <p className="text-label-md text-light-on-surface">
                          {task.taskId}
                        </p>
                        <p className="text-body-sm text-light-on-surface-muted">
                          {task.allocationId}
                        </p>
                      </td>
                      <td className="px-wb-lg py-wb-md text-label-sm text-numeric">
                        {task.requestId}
                      </td>
                      <td className="px-wb-lg py-wb-md text-body-sm">
                        {task.centreName ?? task.centreId}
                      </td>
                      <td className="px-wb-lg py-wb-md text-label-md text-primary-blue text-numeric">
                        {task.quantity} blankets
                      </td>
                      <td className="px-wb-lg py-wb-md">
                        <PickupTaskStatusPill status={task.status} />
                      </td>
                      <td className="px-wb-lg py-wb-md text-right">
                        {task.status === "IN_TRANSIT" ? (
                          <Link
                            href={`/shelter/verify/${encodeURIComponent(task.taskId)}${qs}`}
                            className={buttonVariants({
                              variant: "default",
                              size: "compact"
                            })}
                          >
                            Manage Delivery OTP
                          </Link>
                        ) : (
                          <Link
                            href={`/shelter/requests/${encodeURIComponent(task.requestId)}${qs}`}
                            className="text-label-sm text-primary-blue hover:underline"
                          >
                            Track Request
                          </Link>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </DashboardContent>
    </DashboardShell>
  );
}

export default function ShelterDeliveriesPage() {
  return (
    <React.Suspense fallback={<div className="min-h-screen bg-light-surface-subtle" />}>
      <ShelterDeliveriesContent />
    </React.Suspense>
  );
}
