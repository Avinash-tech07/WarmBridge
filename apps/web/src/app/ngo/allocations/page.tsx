"use client";
import {useLive} from "@/components/live/realtime";
import {Tracking} from "@/components/live/tracking";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Lock,
  ShieldAlert,
  Truck
} from "lucide-react";
import { useAuthenticatedSession } from "@/components/auth/session-header";
import {
  AllocationStatusPill,
  NgoAdminSidebar,
  PickupTaskStatusPill
} from "@/components/allocations/role-sidebars";
import { useNgoAdminScope } from "@/components/allocations/use-org-scope";
import { DashboardShell } from "@/components/layout/app-shell";
import {
  DashboardContent,
  DashboardPanelGrid
} from "@/components/layout/containers";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FormField, FormLabel, Input } from "@/components/ui/input";
import {
  cancelAllocation,
  fetchAllocations,
  fetchOrgPickups,
  type AllocationRecord,
  type PickupTaskRecord
} from "@/lib/allocations-api";
import { cn } from "@/lib/utils";

function NgoAllocationsContent() {
  const update=useLive()?.version;
  const session = useAuthenticatedSession();
  const scope = useNgoAdminScope(session);

  const [allocations, setAllocations] = React.useState<AllocationRecord[]>([]);
  const [tasksById, setTasksById] = React.useState<
    Record<string, PickupTaskRecord>
  >({});
  const [selectedAllocId, setSelectedAllocId] = React.useState("");
  const [cancelReason, setCancelReason] = React.useState("");
  const [loaded, setLoaded] = React.useState(false);
  const [cancelling, setCancelling] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (
      session.status !== "authenticated" ||
      !session.accessToken ||
      !scope.authorized
    ) {
      return;
    }
    let active = true;
    const token = session.accessToken;

    void Promise.all([
      fetchAllocations(token, scope.orgId, { limit: 50 }),
      fetchOrgPickups(token, scope.orgId, { limit: 50 })
    ]).then(
      ([allocRes, taskRes]) => {
        if (!active) return;
        setAllocations(allocRes.items);
        const taskMap: Record<string, PickupTaskRecord> = {};
        for (const t of taskRes.items) {
          taskMap[t.taskId] = t;
        }
        setTasksById(taskMap);
        if (allocRes.items.length > 0) {
          setSelectedAllocId((prev) => prev || allocRes.items[0]!.allocationId);
        }
        setError(null);
        setLoaded(true);
      },
      (err: unknown) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load allocations and pickup tasks."
        );
        setLoaded(true);
      }
    );

    return () => {
      active = false;
    };
  }, [update, session.status, session.accessToken, scope.authorized, scope.orgId]);

  const selectedAlloc = allocations.find(
    (a) => a.allocationId === selectedAllocId
  );
  const selectedTask = selectedAlloc
    ? tasksById[selectedAlloc.taskId]
    : undefined;

  async function handleCancelAllocation() {
    if (!session.accessToken || !scope.orgId || !selectedAlloc) return;
    setCancelling(true);
    setError(null);
    setNotice(null);
    try {
      const res = await cancelAllocation(
        session.accessToken,
        scope.orgId,
        selectedAlloc.allocationId,
        cancelReason.trim() || undefined
      );
      setAllocations((prev) =>
        prev.map((a) =>
          a.allocationId === res.allocation.allocationId ? res.allocation : a
        )
      );
      setTasksById((prev) => ({
        ...prev,
        [res.task.taskId]: res.task
      }));
      setCancelReason("");
      setNotice(
        `Allocation ${res.allocation.allocationId.slice(0, 8)} cancelled. Restored ${res.allocation.quantity} blankets back to available stock (Centre Available: ${res.balance.available}).`
      );
    } catch (e: unknown) {
      setError(
        e instanceof Error
          ? e.message
          : "Unable to cancel allocation."
      );
    } finally {
      setCancelling(false);
    }
  }

  const qs = scope.orgId
    ? `?${new URLSearchParams({ orgId: scope.orgId }).toString()}`
    : "";
  const loading =
    session.status === "authenticated" && scope.authorized && !loaded;
  const nav = NgoAdminSidebar({
    activeRoute: "allocations",
    orgId: scope.orgId
  });

  const canSafelyCancel =
    selectedAlloc?.status === "RESERVED" &&
    selectedTask?.status !== "IN_TRANSIT" &&
    selectedTask?.status !== "DELIVERED" &&
    selectedTask?.status !== "CANCELLED";

  return (
    <DashboardShell
      sidebar={nav.sidebar}
      sidebarFooter={nav.footer}
      headerRight={
        <Link
          href={`/ngo/requests${qs}`}
          className={buttonVariants({ variant: "outline", size: "action" })}
        >
          Allocate More Requests
        </Link>
      }
    >
      <DashboardContent>
        <div className="flex flex-col gap-wb-xs">
          <p className="text-label-sm uppercase tracking-wider text-primary-blue">
            NGO Admin • Stock Reservations &amp; Pickup Tasks
          </p>
          <h1 className="text-headline-lg-mobile lg:text-headline-lg text-light-on-surface">
            Allocations &amp; Pickup Tasks
          </h1>
        </div>

        <AlertBanner
          tone="info"
          icon={Lock}
          title="Safe Cancellation Boundary"
        >
          NGO administrators may cancel eligible <strong>RESERVED</strong>{" "}
          allocations only before physical handover at the collection centre.{" "}
          <strong>IN_TRANSIT</strong> stock can never be cancelled or auto-released.
        </AlertBanner>

        {notice ? (
          <AlertBanner
            tone="success"
            icon={CheckCircle2}
            title="Reserved Stock Released"
          >
            {notice}
          </AlertBanner>
        ) : null}

        {error ? (
          <AlertBanner tone="error" icon={AlertCircle} title="Action Error">
            {error}
          </AlertBanner>
        ) : null}

        {scope.authorized && <Tracking org={scope.orgId} tasks={Object.values(tasksById)} />}
        {session.status === "loading" || loading ? (
          <Card padding="feature" className="flex items-center gap-wb-md">
            <Loader2
              size={ICON_SIZES.header}
              className="animate-spin text-primary-blue"
              aria-hidden="true"
            />
            <span className="text-body-md text-light-on-surface-muted">
              Loading allocations &amp; pickup tasks...
            </span>
          </Card>
        ) : session.status === "error" ? (
          <AlertBanner
            tone="error"
            icon={AlertCircle}
            title="Unable to verify session"
          >
            <p>{session.errorMessage}</p>
            <Button
              type="button"
              variant="outline"
              size="compact"
              onClick={() => void session.reload()}
              className="mt-wb-sm"
            >
              Retry Sync
            </Button>
          </AlertBanner>
        ) : !scope.authorized ? (
          <AlertBanner
            tone="warning"
            icon={ShieldAlert}
            title="NGO Admin Required"
          >
            <p>Active <strong>NGO_ADMIN</strong> permission is required.</p>
            <Link
              href="/workspaces"
              className="mt-wb-xs inline-block text-label-md text-primary-blue underline"
            >
              Return to Workspaces
            </Link>
          </AlertBanner>
        ) : (
          <DashboardPanelGrid className="lg:grid-cols-12 items-start">
            <Card padding="none" className="overflow-hidden lg:col-span-7">
              <div className="border-b border-light-border px-wb-lg py-wb-md">
                <h2 className="text-title-md text-light-on-surface">
                  Reserved &amp; Recent Allocations
                </h2>
              </div>

              {allocations.length === 0 ? (
                <div className="flex flex-col items-center gap-wb-sm p-wb-2xl text-center">
                  <Truck
                    size={ICON_SIZES.empty}
                    className="text-light-on-surface-muted"
                    aria-hidden="true"
                  />
                  <p className="text-title-md text-light-on-surface">
                    No allocations created yet
                  </p>
                  <Link
                    href={`/ngo/requests${qs}`}
                    className={buttonVariants({
                      variant: "default",
                      size: "action"
                    })}
                  >
                    Open Shelter Requests
                  </Link>
                </div>
              ) : (
                <div className="divide-y divide-light-border">
                  {allocations.map((alloc) => {
                    const isSelected = alloc.allocationId === selectedAllocId;
                    return (
                      <button
                        key={alloc.allocationId}
                        type="button"
                        onClick={() => {
                          setSelectedAllocId(alloc.allocationId);
                          setNotice(null);
                          setError(null);
                        }}
                        className={cn(
                          "flex w-full items-center justify-between gap-wb-md px-wb-lg py-wb-md text-left transition-colors",
                          isSelected
                            ? "bg-primary-tint/40"
                            : "hover:bg-light-surface-subtle"
                        )}
                      >
                        <div>
                          <p className="text-label-md text-numeric text-light-on-surface">
                            {alloc.centreName || alloc.centreId} →{" "}
                            {alloc.shelterName || alloc.shelterId}
                          </p>
                          <p className="text-body-sm text-numeric text-light-on-surface-muted">
                            {alloc.quantity} blankets • Task{" "}
                            {alloc.taskId.slice(0, 8).toUpperCase()}
                          </p>
                        </div>
                        <AllocationStatusPill status={alloc.status} />
                      </button>
                    );
                  })}
                </div>
              )}
            </Card>

            <Card
              padding="standard"
              className="flex flex-col gap-wb-md lg:col-span-5"
            >
              <div className="border-b border-light-border pb-wb-sm">
                <span className="text-label-sm uppercase tracking-wider text-primary-blue">
                  Allocation &amp; Task Inspector
                </span>
                <h2 className="text-title-lg text-light-on-surface">
                  {selectedAlloc
                    ? `${selectedAlloc.quantity} Blankets • Task ${selectedAlloc.taskId.slice(0, 8).toUpperCase()}`
                    : "Select an Allocation"}
                </h2>
              </div>

              {!selectedAlloc ? (
                <p className="text-body-sm text-light-on-surface-muted">
                  Choose an allocation from the list to inspect its PickupTask
                  stage or release pre-handover stock.
                </p>
              ) : (
                <div className="flex flex-col gap-wb-md">
                  <div className="flex flex-col gap-wb-xs text-body-sm">
                    <div className="flex justify-between gap-wb-sm">
                      <span className="text-light-on-surface-muted">
                        Allocation Stage
                      </span>
                      <AllocationStatusPill status={selectedAlloc.status} />
                    </div>
                    {selectedTask ? (
                      <div className="flex justify-between gap-wb-sm">
                        <span className="text-light-on-surface-muted">
                          Pickup Task Stage
                        </span>
                        <PickupTaskStatusPill status={selectedTask.status} />
                      </div>
                    ) : null}
                    <div className="flex justify-between gap-wb-sm">
                      <span className="text-light-on-surface-muted">Route</span>
                      <span className="font-semibold text-right">
                        {selectedAlloc.centreName || selectedAlloc.centreId} →{" "}
                        {selectedAlloc.shelterName || selectedAlloc.shelterId}
                      </span>
                    </div>
                  </div>

                  {canSafelyCancel ? (
                    <div className="flex flex-col gap-wb-sm border-t border-light-border pt-wb-md">
                      <FormField>
                        <FormLabel htmlFor="alloc-cancel-reason">
                          Cancellation Reason (Optional)
                        </FormLabel>
                        <Input
                          id="alloc-cancel-reason"
                          type="text"
                          maxLength={240}
                          value={cancelReason}
                          onChange={(e) => setCancelReason(e.target.value)}
                          placeholder="e.g., Reallocating to another centre"
                        />
                      </FormField>

                      <Button
                        type="button"
                        variant="destructive-outline"
                        disabled={cancelling}
                        onClick={() => void handleCancelAllocation()}
                      >
                        {cancelling
                          ? "Cancelling Allocation..."
                          : "Cancel Allocation & Restore Stock"}
                      </Button>
                    </div>
                  ) : (
                    <AlertBanner
                      tone="info"
                      icon={Lock}
                      title="Cancellation Unavailable"
                    >
                      This allocation is already{" "}
                      <strong>{selectedAlloc.status}</strong> (or task{" "}
                      <strong>{selectedTask?.status ?? "LOCKED"}</strong>) and
                      cannot be cancelled.
                    </AlertBanner>
                  )}
                </div>
              )}
            </Card>
          </DashboardPanelGrid>
        )}
      </DashboardContent>
    </DashboardShell>
  );
}

export default function NgoAllocationsPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-light-surface-subtle text-body-sm text-light-on-surface-muted">
          Loading allocations...
        </div>
      }
    >
      <NgoAllocationsContent />
    </React.Suspense>
  );
}
