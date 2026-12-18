"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, History, Loader2, ShieldAlert } from "lucide-react";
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
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { PickupTaskRecord } from "@/lib/allocations-api";
import { fetchPickups } from "@/lib/deliveries-api";

function ShelterHistoryContent() {
  const session = useAuthenticatedSession();
  const scope = useShelterMembershipScope(session);

  const [tasks, setTasks] = React.useState<PickupTaskRecord[]>([]);
  const [loaded, setLoaded] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (
      session.status !== "authenticated" ||
      !session.accessToken ||
      !scope.authorized
    ) {
      return;
    }
    let active = true;

    void fetchPickups(session.accessToken, scope.orgId, {
      status: "DELIVERED",
      limit: 50
    }).then(
      (res) => {
        if (!active) return;
        setTasks(res.items);
        setError(null);
        setLoaded(true);
      },
      (err: unknown) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load shelter delivery history."
        );
        setLoaded(true);
      }
    );

    return () => {
      active = false;
    };
  }, [session.status, session.accessToken, scope.authorized, scope.orgId]);

  const qs =
    scope.orgId || scope.shelterId
      ? `?${new URLSearchParams({
          ...(scope.orgId ? { orgId: scope.orgId } : {}),
          ...(scope.shelterId ? { shelterId: scope.shelterId } : {})
        }).toString()}`
      : "";
  const nav = ShelterSidebar({
    activeRoute: "history",
    orgId: scope.orgId,
    shelterId: scope.shelterId
  });
  const loading =
    session.status === "authenticated" && scope.authorized && !loaded;

  return (
    <DashboardShell sidebar={nav.sidebar} sidebarFooter={nav.footer}>
      <DashboardContent>
        <div className="flex flex-wrap items-end justify-between gap-wb-md">
          <div>
            <span className="text-label-sm uppercase tracking-wider text-primary-blue">
              Verified Shelter Receipts • {scope.orgId || "—"}
            </span>
            <h1 className="text-headline-lg-mobile lg:text-headline-lg text-light-on-surface">
              Shelter Delivery History
            </h1>
          </div>
          <Link
            href={`/shelter/deliveries${qs}`}
            className={buttonVariants({ variant: "outline", size: "compact" })}
          >
            Incoming Deliveries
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
              Loading verified delivery receipts...
            </span>
          </Card>
        ) : !scope.authorized ? (
          <AlertBanner
            tone="warning"
            icon={ShieldAlert}
            title="Shelter Manager Scope Required"
          >
            Sign in with a Shelter Manager membership to inspect delivery
            receipts.
          </AlertBanner>
        ) : error ? (
          <AlertBanner tone="error" icon={AlertCircle} title="Load Error">
            {error}
          </AlertBanner>
        ) : tasks.length === 0 ? (
          <Card padding="feature">
            <EmptyState
              icon={History}
              title="No verified deliveries recorded yet"
              description="Verified blanket deliveries appear here once confirmed with the volunteer's one-time delivery OTP."
              actionLabel="Check Incoming Deliveries"
              actionHref={`/shelter/deliveries${qs}`}
            />
          </Card>
        ) : (
          <Card padding="none" className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-light-border bg-light-surface-subtle">
                    <th className="px-wb-lg py-wb-md text-label-sm text-light-on-surface-muted">
                      Task & Request
                    </th>
                    <th className="px-wb-lg py-wb-md text-label-sm text-light-on-surface-muted">
                      Source Centre
                    </th>
                    <th className="px-wb-lg py-wb-md text-label-sm text-light-on-surface-muted">
                      Delivered Blankets
                    </th>
                    <th className="px-wb-lg py-wb-md text-label-sm text-light-on-surface-muted">
                      Verified At
                    </th>
                    <th className="px-wb-lg py-wb-md text-label-sm text-light-on-surface-muted">
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-border">
                  {tasks.map((task) => (
                    <tr key={task.taskId}>
                      <td className="px-wb-lg py-wb-md text-numeric">
                        <p className="text-label-md text-light-on-surface">
                          {task.taskId}
                        </p>
                        <p className="text-body-sm text-light-on-surface-muted">
                          {task.requestId}
                        </p>
                      </td>
                      <td className="px-wb-lg py-wb-md text-body-sm">
                        {task.centreName ?? task.centreId}
                      </td>
                      <td className="px-wb-lg py-wb-md text-label-md text-success text-numeric">
                        {task.quantity} blankets
                      </td>
                      <td className="px-wb-lg py-wb-md text-body-sm text-light-on-surface-muted text-numeric">
                        {task.deliveredAt
                          ? new Date(task.deliveredAt).toLocaleString()
                          : "—"}
                      </td>
                      <td className="px-wb-lg py-wb-md">
                        <PickupTaskStatusPill status={task.status} />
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

export default function ShelterHistoryPage() {
  return (
    <React.Suspense fallback={<div className="min-h-screen bg-light-surface-subtle" />}>
      <ShelterHistoryContent />
    </React.Suspense>
  );
}
