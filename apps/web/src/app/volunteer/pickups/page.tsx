"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Clock,
  Loader2,
  PackageSearch,
  RefreshCw,
  ShieldAlert
} from "lucide-react";
import { useAuthenticatedSession } from "@/components/auth/session-header";
import {
  PickupTaskStatusPill,
  VolunteerSidebar
} from "@/components/allocations/role-sidebars";
import { useVolunteerScope } from "@/components/allocations/use-org-scope";
import { DashboardShell } from "@/components/layout/app-shell";
import { DashboardContent } from "@/components/layout/containers";
import { AlertBanner } from "@/components/shared/alert-banner";
import { EmptyState } from "@/components/shared/empty-state";
import { ICON_SIZES } from "@/components/shared/icon";
import { StatusPill } from "@/components/shared/status-pill";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { PickupTaskRecord } from "@/lib/allocations-api";
import {
  claimPickupTask,
  fetchPickups,
  isPickupClaimExpired
} from "@/lib/deliveries-api";

function VolunteerAvailablePickupsContent() {
  const router = useRouter();
  const session = useAuthenticatedSession();
  const scope = useVolunteerScope(session);

  const [tasks, setTasks] = React.useState<PickupTaskRecord[]>([]);
  const [loaded, setLoaded] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [claimingId, setClaimingId] = React.useState<string | null>(null);
  const [nowMs, setNowMs] = React.useState(() => Date.now());

  React.useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  const loadAvailable = React.useCallback((token: string, orgId: string) => {
    return fetchPickups(token, orgId, { status: "AVAILABLE", limit: 100 }).then(
      (res) => {
        setTasks(res.items);
        setError(null);
        setLoaded(true);
      },
      (err: unknown) => {
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load available pickup tasks."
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
    void loadAvailable(session.accessToken, scope.orgId);
  }, [
    session.status,
    session.accessToken,
    scope.authorized,
    scope.orgId,
    loadAvailable
  ]);

  const qs = scope.orgId
    ? `?${new URLSearchParams({ orgId: scope.orgId }).toString()}`
    : "";
  const nav = VolunteerSidebar({ activeRoute: "pickups", orgId: scope.orgId });
  const loading =
    session.status === "authenticated" && scope.authorized && !loaded;

  async function handleClaim(taskId: string) {
    if (!session.accessToken || !scope.orgId) return;
    setClaimingId(taskId);
    setError(null);
    try {
      await claimPickupTask(session.accessToken, scope.orgId, taskId);
      router.push(`/volunteer/active/${encodeURIComponent(taskId)}${qs}`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to claim pickup task."
      );
      await loadAvailable(session.accessToken, scope.orgId);
    } finally {
      setClaimingId(null);
    }
  }

  return (
    <DashboardShell
      sidebar={nav.sidebar}
      sidebarFooter={nav.footer}
      headerRight={
        session.accessToken && scope.authorized ? (
          <Button
            type="button"
            variant="outline"
            size="compact"
            onClick={() => void loadAvailable(session.accessToken!, scope.orgId)}
            className="gap-wb-xs"
          >
            <RefreshCw size={ICON_SIZES.badge} aria-hidden="true" />
            <span>Refresh</span>
          </Button>
        ) : null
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
              Loading available blanket pickups...
            </span>
          </Card>
        ) : !scope.authorized ? (
          <AlertBanner
            tone="warning"
            icon={ShieldAlert}
            title="Volunteer Membership Required"
          >
            <p>An active volunteer membership is required to claim pickups.</p>
            <Link
              href="/workspaces"
              className={buttonVariants({
                variant: "outline",
                size: "compact",
                className: "mt-wb-sm"
              })}
            >
              Switch Workspace
            </Link>
          </AlertBanner>
        ) : (
          <>
            <div className="flex flex-wrap items-end justify-between gap-wb-md">
              <div>
                <span className="text-label-sm uppercase tracking-wider text-primary-blue">
                  Volunteer Dispatch Queue • {scope.orgId}
                </span>
                <h1 className="text-headline-lg-mobile lg:text-headline-lg text-light-on-surface">
                  Available Blanket Pickups
                </h1>
              </div>
              <Link
                href={`/volunteer${qs}`}
                className={buttonVariants({ variant: "outline", size: "compact" })}
              >
                Back to Overview
              </Link>
            </div>

            <AlertBanner tone="info" icon={Clock} title="2-Hour Claim Rule">
              Claimed tasks give you 2 hours to arrive at the collection centre
              for physical handover. Once the Centre Manager confirms handover,
              stock moves to In Transit and never auto-expires.
            </AlertBanner>

            {error ? (
              <AlertBanner tone="error" icon={AlertCircle} title="Action Failed">
                {error}
              </AlertBanner>
            ) : null}

            {tasks.length === 0 ? (
              <Card padding="feature">
                <EmptyState
                  icon={PackageSearch}
                  title="No pickups currently awaiting a volunteer"
                  description="Check back after your NGO allocates additional blanket requests to collection centres."
                />
              </Card>
            ) : (
              <div className="grid grid-cols-1 gap-wb-md md:grid-cols-2">
                {tasks.map((task) => {
                  const expiredPrior = isPickupClaimExpired(task, nowMs);
                  const isClaiming = claimingId === task.taskId;
                  return (
                    <Card
                      key={task.taskId}
                      padding="standard"
                      className="flex flex-col justify-between gap-wb-md"
                    >
                      <div className="flex flex-col gap-wb-sm">
                        <div className="flex flex-wrap items-center justify-between gap-wb-sm">
                          <span className="text-label-sm text-primary-blue text-numeric">
                            {task.taskId}
                          </span>
                          {expiredPrior ? (
                            <StatusPill
                              tone="amber"
                              label="Expired Claim — Reclaimable"
                            />
                          ) : (
                            <PickupTaskStatusPill status={task.status} />
                          )}
                        </div>
                        <h2 className="text-title-lg text-light-on-surface text-numeric">
                          {task.quantity} Blankets
                        </h2>
                        <div className="rounded-md border border-light-border bg-light-surface-subtle p-wb-md text-body-sm">
                          <p>
                            <span className="font-semibold">Pickup:</span>{" "}
                            {task.centreName ?? task.centreId}
                          </p>
                          <p className="mt-wb-xs">
                            <span className="font-semibold">Deliver to:</span>{" "}
                            {task.shelterName ?? task.shelterId}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-wb-sm border-t border-light-border pt-wb-md">
                        <span className="text-body-sm text-light-on-surface-muted text-numeric">
                          Allocated {new Date(task.createdAt).toLocaleDateString()}
                        </span>
                        <Button
                          type="button"
                          variant="default"
                          size="action"
                          disabled={claimingId !== null}
                          onClick={() => void handleClaim(task.taskId)}
                        >
                          {isClaiming ? "Claiming..." : "Claim Pickup"}
                        </Button>
                      </div>
                    </Card>
                  );
                })}
              </div>
            )}
          </>
        )}
      </DashboardContent>
    </DashboardShell>
  );
}

export default function VolunteerAvailablePickupsPage() {
  return (
    <React.Suspense fallback={<div className="min-h-screen bg-light-surface-subtle" />}>
      <VolunteerAvailablePickupsContent />
    </React.Suspense>
  );
}
