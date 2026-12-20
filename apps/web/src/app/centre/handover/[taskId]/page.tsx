"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Info,
  Loader2,
  ShieldAlert,
  Truck
} from "lucide-react";
import { useAuthenticatedSession } from "@/components/auth/session-header";
import { PickupTaskStatusPill } from "@/components/allocations/role-sidebars";
import { CentreSidebar } from "@/components/donations/role-sidebars";
import { useCentreMembershipScope } from "@/components/donations/use-centre-scope";
import { DashboardShell } from "@/components/layout/app-shell";
import { DashboardContent, DashboardPanelGrid } from "@/components/layout/containers";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { PickupTaskRecord } from "@/lib/allocations-api";
import {
  confirmPickupHandover,
  fetchPickupDetail,
  isPickupClaimExpired
} from "@/lib/deliveries-api";
import {
  fetchInventoryBalances,
  type InventoryBalanceRecord
} from "@/lib/donations-api";

function CentreHandoverContent() {
  const params = useParams<{ taskId: string }>();
  const taskId = params?.taskId ?? "";
  const session = useAuthenticatedSession();
  const scope = useCentreMembershipScope(session);

  const [task, setTask] = React.useState<PickupTaskRecord | null>(null);
  const [balance, setBalance] = React.useState<InventoryBalanceRecord | null>(
    null
  );
  const [loaded, setLoaded] = React.useState(false);
  const [confirmedCheck, setConfirmedCheck] = React.useState(false);
  const [handoverNotes, setHandoverNotes] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [successMsg, setSuccessMsg] = React.useState<string | null>(null);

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
    const token = session.accessToken;

    void Promise.all([
      fetchPickupDetail(token, scope.orgId, taskId),
      fetchInventoryBalances(token, scope.orgId, scope.centreId || undefined)
    ]).then(
      ([fetchedTask, balances]) => {
        if (!active) return;
        setTask(fetchedTask);
        setBalance(
          balances.find((b) => b.centreId === fetchedTask.centreId) ??
            balances[0] ??
            null
        );
        setError(null);
        setLoaded(true);
      },
      (err: unknown) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load pickup handover record."
        );
        setLoaded(true);
      }
    );

    return () => {
      active = false;
    };
  }, [
    session.status,
    session.accessToken,
    scope.authorized,
    scope.orgId,
    scope.centreId,
    taskId
  ]);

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

  const expiredClaim = task ? isPickupClaimExpired(task) : false;
  const canConfirm =
    task !== null &&
    task.status === "CLAIMED" &&
    Boolean(task.volunteerId) &&
    !expiredClaim &&
    confirmedCheck &&
    !submitting;

  async function handleConfirmHandover(e: React.FormEvent) {
    e.preventDefault();
    if (!session.accessToken || !scope.orgId || !task || !canConfirm) return;
    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const result = await confirmPickupHandover(
        session.accessToken,
        scope.orgId,
        task.taskId,
        handoverNotes.trim() || undefined
      );
      setTask(result.task);
      setBalance(result.balance);
      setSuccessMsg(
        `Physical handover confirmed. ${result.task.quantity} blankets are now In Transit; the shelter issues the code for the volunteer to verify.`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to confirm physical handover."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <DashboardShell sidebar={nav.sidebar} sidebarFooter={nav.footer}>
      <DashboardContent>
        <div>
          <Link
            href={`/centre/pickups${qs}`}
            className="inline-flex items-center gap-wb-xs text-label-md text-primary-blue hover:underline"
          >
            <ArrowLeft size={ICON_SIZES.ui} aria-hidden="true" />
            <span>Back to Volunteer Pickups</span>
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
              Loading handover confirmation details...
            </span>
          </Card>
        ) : !scope.authorized ? (
          <AlertBanner
            tone="warning"
            icon={ShieldAlert}
            title="Centre Manager Scope Required"
          >
            Only an assigned collection centre manager can confirm physical
            handover.
          </AlertBanner>
        ) : !task ? (
          <AlertBanner tone="error" icon={AlertCircle} title="Load Error">
            {error ?? "Pickup task not found."}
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
                    {task.taskId} • REQ {task.requestId}
                  </span>
                  <h1 className="mt-wb-xs text-headline-md text-light-on-surface">
                    Confirm Physical Handover
                  </h1>
                  <p className="mt-wb-xs text-body-sm text-light-on-surface-muted">
                    Verify the assigned volunteer and blanket count before
                    moving stock into In Transit custody.
                  </p>
                </div>
                <PickupTaskStatusPill status={task.status} />
              </div>

              <div className="grid grid-cols-1 gap-wb-md rounded-md border border-light-border bg-light-surface-subtle p-wb-base md:grid-cols-2">
                <div>
                  <p className="text-label-sm text-light-on-surface-muted">
                    Assigned Volunteer
                  </p>
                  <p className="mt-wb-xs text-label-md text-light-on-surface text-numeric">
                    {task.volunteerId ?? "Unclaimed"}
                  </p>
                </div>
                <div>
                  <p className="text-label-sm text-light-on-surface-muted">
                    Reserved Quantity
                  </p>
                  <p className="mt-wb-xs text-label-md text-primary-blue text-numeric">
                    {task.quantity} blankets
                  </p>
                </div>
                <div>
                  <p className="text-label-sm text-light-on-surface-muted">
                    Collection Centre
                  </p>
                  <p className="mt-wb-xs text-body-sm text-light-on-surface">
                    {task.centreName ?? task.centreId}
                  </p>
                </div>
                <div>
                  <p className="text-label-sm text-light-on-surface-muted">
                    Destination Shelter
                  </p>
                  <p className="mt-wb-xs text-body-sm text-light-on-surface">
                    {task.shelterName ?? task.shelterId}
                  </p>
                </div>
              </div>

              {successMsg ? (
                <AlertBanner
                  tone="success"
                  icon={CheckCircle2}
                  title="Handover Recorded"
                >
                  {successMsg}
                </AlertBanner>
              ) : null}

              {expiredClaim ? (
                <AlertBanner
                  tone="error"
                  icon={Clock}
                  title="Volunteer Claim Expired"
                >
                  This claim expired after 2 hours before physical handover. The
                  task must hold an active claim before handover can be
                  confirmed.
                </AlertBanner>
              ) : task.status === "IN_TRANSIT" || task.status === "DELIVERED" ? (
                <AlertBanner
                  tone="info"
                  icon={Info}
                  title="Already Handed Over"
                >
                  Physical handover has already been processed (
                  {task.pickedUpAt
                    ? new Date(task.pickedUpAt).toLocaleString()
                    : task.status}
                  ) and cannot be confirmed twice.
                </AlertBanner>
              ) : task.status !== "CLAIMED" ? (
                <AlertBanner
                  tone="warning"
                  icon={Truck}
                  title="No Active Volunteer Claim"
                >
                  Handover requires an active volunteer claim first.
                </AlertBanner>
              ) : null}

              {error ? (
                <AlertBanner tone="error" icon={AlertCircle} title="Handover Error">
                  {error}
                </AlertBanner>
              ) : null}

              {task.status === "CLAIMED" && !expiredClaim ? (
                <form
                  onSubmit={(e) => void handleConfirmHandover(e)}
                  className="flex flex-col gap-wb-md"
                >
                  <label className="flex cursor-pointer items-start gap-wb-sm">
                    <input
                      type="checkbox"
                      checked={confirmedCheck}
                      onChange={(e) => setConfirmedCheck(e.target.checked)}
                      className="mt-1 rounded border-light-border text-primary-blue"
                    />
                    <span className="text-body-sm text-light-on-surface">
                      I confirm that{" "}
                      <strong className="text-numeric">
                        {task.quantity} inspected blankets
                      </strong>{" "}
                      have been physically handed over to the assigned
                      volunteer.
                    </span>
                  </label>

                  <label className="flex flex-col gap-wb-xs">
                    <span className="text-label-sm text-light-on-surface">
                      Handover Notes (Optional)
                    </span>
                    <textarea
                      rows={2}
                      maxLength={240}
                      value={handoverNotes}
                      onChange={(e) => setHandoverNotes(e.target.value)}
                      placeholder="e.g., Loaded 5 blankets at bay 2"
                      className="rounded-btn border border-light-border bg-light-surface px-wb-md py-wb-sm text-body-sm text-light-on-surface"
                    />
                  </label>

                  <div className="flex flex-wrap items-center justify-between gap-wb-md border-t border-light-border pt-wb-md">
                    <p className="text-body-sm text-light-on-surface-muted">
                      Final shelter verification is completed separately via
                      OTP.
                    </p>
                    <Button
                      type="submit"
                      variant="default"
                      size="action"
                      disabled={!canConfirm}
                    >
                      {submitting
                        ? "Confirming Handover..."
                        : "Confirm Physical Handover"}
                    </Button>
                  </div>
                </form>
              ) : (
                <div className="border-t border-light-border pt-wb-md">
                  <Link
                    href={`/centre/pickups${qs}`}
                    className={buttonVariants({
                      variant: "outline",
                      size: "action"
                    })}
                  >
                    Return to Volunteer Pickups
                  </Link>
                </div>
              )}
            </Card>

            <Card padding="standard" className="flex flex-col gap-wb-md">
              <div className="border-b border-light-border pb-wb-sm">
                <p className="text-label-sm uppercase tracking-wider text-primary-blue">
                  Inventory Impact
                </p>
                <h2 className="font-heading text-title-lg text-light-on-surface">
                  Stock Transition
                </h2>
              </div>

              {balance ? (
                <>
                  <div className="rounded-md border border-light-border bg-light-surface-subtle p-wb-base text-body-sm">
                    <p className="mb-wb-xs text-label-sm text-light-on-surface-muted">
                      Current Centre Balance
                    </p>
                    <div className="flex justify-between">
                      <span>Available</span>
                      <span className="font-semibold text-numeric">
                        {balance.available}
                      </span>
                    </div>
                    <div className="mt-wb-xs flex justify-between">
                      <span>Reserved</span>
                      <span className="font-semibold text-on-amber-tint text-numeric">
                        {balance.reserved}
                      </span>
                    </div>
                    <div className="mt-wb-xs flex justify-between">
                      <span>In Transit</span>
                      <span className="font-semibold text-primary-blue text-numeric">
                        {balance.inTransit}
                      </span>
                    </div>
                    <div className="mt-wb-xs flex justify-between">
                      <span>Delivered</span>
                      <span className="font-semibold text-success text-numeric">
                        {balance.delivered}
                      </span>
                    </div>
                  </div>

                  {task.status === "CLAIMED" && !expiredClaim ? (
                    <div className="rounded-md border border-light-border bg-primary-tint p-wb-base text-body-sm text-on-primary-tint">
                      <p className="mb-wb-xs text-label-sm">
                        After Handover ({task.quantity} Blankets)
                      </p>
                      <div className="flex justify-between">
                        <span>Reserved</span>
                        <span className="font-semibold text-numeric">
                          {Math.max(0, balance.reserved - task.quantity)}
                        </span>
                      </div>
                      <div className="mt-wb-xs flex justify-between">
                        <span>In Transit</span>
                        <span className="font-semibold text-numeric">
                          {balance.inTransit + task.quantity}
                        </span>
                      </div>
                    </div>
                  ) : null}
                </>
              ) : (
                <p className="text-body-sm text-light-on-surface-muted">
                  Balance summary unavailable until loaded.
                </p>
              )}
            </Card>
          </DashboardPanelGrid>
        )}
      </DashboardContent>
    </DashboardShell>
  );
}

export default function CentreHandoverPage() {
  return (
    <React.Suspense fallback={<div className="min-h-screen bg-light-surface-subtle" />}>
      <CentreHandoverContent />
    </React.Suspense>
  );
}
