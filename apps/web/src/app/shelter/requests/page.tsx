"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, Loader2, Package, PlusCircle, ShieldAlert } from "lucide-react";
import { useAuthenticatedSession } from "@/components/auth/session-header";
import {
  ShelterRequestStatusPill,
  ShelterSidebar
} from "@/components/allocations/role-sidebars";
import { useShelterMembershipScope } from "@/components/allocations/use-org-scope";
import { DashboardShell } from "@/components/layout/app-shell";
import { DashboardContent } from "@/components/layout/containers";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  cancelShelterRequest,
  fetchShelterRequests,
  type ShelterRequestRecord,
  type ShelterRequestStatus
} from "@/lib/allocations-api";
import { cn } from "@/lib/utils";

const STATUS_OPTIONS: Array<{
  label: string;
  value: "" | ShelterRequestStatus;
}> = [
  { label: "All Statuses", value: "" },
  { label: "Submitted", value: "SUBMITTED" },
  { label: "Approved", value: "APPROVED" },
  { label: "Partially Approved", value: "PARTIALLY_APPROVED" },
  { label: "Fulfilled", value: "FULFILLED" },
  { label: "Rejected", value: "REJECTED" },
  { label: "Cancelled", value: "CANCELLED" }
];

function ShelterRequestsListContent() {
  const session = useAuthenticatedSession();
  const scope = useShelterMembershipScope(session);

  const [statusFilter, setStatusFilter] = React.useState<
    "" | ShelterRequestStatus
  >("");
  const [items, setItems] = React.useState<ShelterRequestRecord[]>([]);
  const [nextCursor, setNextCursor] = React.useState<string | null>(null);
  const [loaded, setLoaded] = React.useState(false);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [cancellingId, setCancellingId] = React.useState<string | null>(null);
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

    void fetchShelterRequests(session.accessToken, scope.orgId, {
      shelterId: scope.shelterId || undefined,
      status: statusFilter || undefined,
      limit: 20
    }).then(
      (res) => {
        if (!active) return;
        setItems(res.items);
        setNextCursor(res.nextCursor);
        setError(null);
        setLoaded(true);
      },
      (err: unknown) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load shelter requests."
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
    scope.shelterId,
    statusFilter
  ]);

  const qs =
    scope.orgId || scope.shelterId
      ? `?${new URLSearchParams({
          ...(scope.orgId ? { orgId: scope.orgId } : {}),
          ...(scope.shelterId ? { shelterId: scope.shelterId } : {})
        }).toString()}`
      : "";

  async function handleCancel(requestId: string) {
    if (!session.accessToken || !scope.orgId) return;
    setCancellingId(requestId);
    setError(null);
    try {
      const updated = await cancelShelterRequest(
        session.accessToken,
        scope.orgId,
        requestId,
        "Cancelled by shelter manager before allocation"
      );
      setItems((prev) =>
        prev.map((r) => (r.requestId === requestId ? updated : r))
      );
    } catch (e: unknown) {
      setError(
        e instanceof Error
          ? e.message
          : "Unable to cancel unallocated request."
      );
    } finally {
      setCancellingId(null);
    }
  }

  async function handleLoadMore() {
    if (!session.accessToken || !scope.orgId || !nextCursor) return;
    setLoadingMore(true);
    try {
      const page = await fetchShelterRequests(session.accessToken, scope.orgId, {
        shelterId: scope.shelterId || undefined,
        status: statusFilter || undefined,
        limit: 20,
        cursor: nextCursor
      });
      setItems((prev) => [...prev, ...page.items]);
      setNextCursor(page.nextCursor);
    } catch (e: unknown) {
      setError(
        e instanceof Error ? e.message : "Unable to load additional requests."
      );
    } finally {
      setLoadingMore(false);
    }
  }

  const loading =
    session.status === "authenticated" && scope.authorized && !loaded;
  const nav = ShelterSidebar({
    activeRoute: "requests",
    orgId: scope.orgId,
    shelterId: scope.shelterId
  });

  return (
    <DashboardShell
      sidebar={nav.sidebar}
      sidebarFooter={nav.footer}
      headerRight={
        scope.isShelterManager ? (
          <Link
            href={`/shelter/request${qs}`}
            className={cn(
              buttonVariants({ variant: "default", size: "action" }),
              "gap-wb-xs"
            )}
          >
            <PlusCircle size={ICON_SIZES.ui} aria-hidden="true" />
            <span>New Request</span>
          </Link>
        ) : null
      }
    >
      <DashboardContent>
        <div className="flex flex-col justify-between gap-wb-md sm:flex-row sm:items-end">
          <div className="flex flex-col gap-wb-xs">
            <p className="text-label-sm uppercase tracking-wider text-primary-blue">
              Shelter Workspace • Request History
            </p>
            <h1 className="text-headline-lg-mobile lg:text-headline-lg text-light-on-surface">
              My Shelter Requests
            </h1>
          </div>

          <select
            aria-label="Filter shelter requests by status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as "" | ShelterRequestStatus);
              setLoaded(false);
            }}
            className="rounded-default border border-light-border bg-light-surface px-wb-md py-wb-sm text-body-sm text-light-on-surface"
          >
            {STATUS_OPTIONS.map((opt) => (
              <option key={opt.label} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {error ? (
          <AlertBanner tone="error" icon={AlertCircle} title="Request Error">
            {error}
          </AlertBanner>
        ) : null}

        {session.status === "loading" || loading ? (
          <Card padding="feature" className="flex items-center gap-wb-md">
            <Loader2
              size={ICON_SIZES.header}
              className="animate-spin text-primary-blue"
              aria-hidden="true"
            />
            <span className="text-body-md text-light-on-surface-muted">
              Loading shelter requests...
            </span>
          </Card>
        ) : !scope.authorized ? (
          <AlertBanner
            tone="warning"
            icon={ShieldAlert}
            title="Permission Required"
          >
            Active <strong>SHELTER_MANAGER</strong> access is required.
          </AlertBanner>
        ) : items.length === 0 ? (
          <Card
            padding="feature"
            className="flex flex-col items-center gap-wb-sm text-center"
          >
            <Package
              size={ICON_SIZES.empty}
              className="text-light-on-surface-muted"
              aria-hidden="true"
            />
            <h2 className="text-title-lg text-light-on-surface">
              No shelter requests match this filter
            </h2>
            {scope.isShelterManager ? (
              <Link
                href={`/shelter/request${qs}`}
                className={buttonVariants({
                  variant: "default",
                  size: "action"
                })}
              >
                Submit Blanket Request
              </Link>
            ) : null}
          </Card>
        ) : (
          <Card padding="none" className="overflow-hidden">
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-light-border bg-light-surface-subtle">
                    <th className="px-wb-lg py-wb-md text-label-sm text-light-on-surface-muted">
                      Request ID
                    </th>
                    <th className="px-wb-lg py-wb-md text-label-sm text-light-on-surface-muted">
                      Requested
                    </th>
                    <th className="px-wb-lg py-wb-md text-label-sm text-light-on-surface-muted">
                      Approved / Allocated
                    </th>
                    <th className="px-wb-lg py-wb-md text-label-sm text-light-on-surface-muted">
                      Fulfilled
                    </th>
                    <th className="px-wb-lg py-wb-md text-label-sm text-light-on-surface-muted">
                      Status
                    </th>
                    <th className="px-wb-lg py-wb-md text-right text-label-sm text-light-on-surface-muted">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-border">
                  {items.map((req) => {
                    const canCancel =
                      (req.status === "SUBMITTED" ||
                        req.status === "APPROVED" ||
                        req.status === "PARTIALLY_APPROVED") &&
                      (req.allocatedQty === 0 ||
                        req.approvedQty > req.allocatedQty);
                    return (
                      <tr key={req.requestId}>
                        <td className="px-wb-lg py-wb-md text-label-md text-numeric text-primary-blue">
                          {req.requestId.slice(0, 8).toUpperCase()}
                        </td>
                        <td className="px-wb-lg py-wb-md text-body-sm text-numeric">
                          {req.requestedQty} blankets
                        </td>
                        <td className="px-wb-lg py-wb-md text-body-sm text-numeric">
                          {req.approvedQty} / {req.allocatedQty}
                        </td>
                        <td className="px-wb-lg py-wb-md text-body-sm text-numeric">
                          {req.fulfilledQty}
                        </td>
                        <td className="px-wb-lg py-wb-md">
                          <ShelterRequestStatusPill status={req.status} />
                        </td>
                        <td className="px-wb-lg py-wb-md text-right">
                          <div className="inline-flex items-center gap-wb-sm">
                            {canCancel ? (
                              <Button
                                type="button"
                                variant="destructive-outline"
                                size="compact"
                                disabled={cancellingId === req.requestId}
                                onClick={() => void handleCancel(req.requestId)}
                              >
                                {req.allocatedQty > 0
                                  ? "Cancel Remainder"
                                  : "Cancel"}
                              </Button>
                            ) : null}
                            <Link
                              href={`/shelter/requests/${encodeURIComponent(req.requestId)}${qs}`}
                              className={buttonVariants({
                                variant: "outline",
                                size: "compact"
                              })}
                            >
                              Track Details
                            </Link>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex flex-col divide-y divide-light-border md:hidden">
              {items.map((req) => (
                <div
                  key={req.requestId}
                  className="flex flex-col gap-wb-sm p-wb-base"
                >
                  <div className="flex items-center justify-between gap-wb-sm">
                    <span className="text-label-md text-numeric text-primary-blue">
                      {req.requestId.slice(0, 8).toUpperCase()}
                    </span>
                    <ShelterRequestStatusPill status={req.status} />
                  </div>
                  <p className="text-body-sm text-numeric text-light-on-surface-muted">
                    Requested: {req.requestedQty} • Approved: {req.approvedQty}{" "}
                    • Allocated: {req.allocatedQty}
                  </p>
                  <Link
                    href={`/shelter/requests/${encodeURIComponent(req.requestId)}${qs}`}
                    className={buttonVariants({
                      variant: "outline",
                      size: "compact"
                    })}
                  >
                    Track Details
                  </Link>
                </div>
              ))}
            </div>

            {nextCursor ? (
              <div className="border-t border-light-border p-wb-base text-center">
                <Button
                  type="button"
                  variant="outline"
                  size="action"
                  disabled={loadingMore}
                  onClick={() => void handleLoadMore()}
                >
                  {loadingMore ? "Loading..." : "Load More Requests"}
                </Button>
              </div>
            ) : null}
          </Card>
        )}
      </DashboardContent>
    </DashboardShell>
  );
}

export default function ShelterRequestsPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-light-surface-subtle text-body-sm text-light-on-surface-muted">
          Loading shelter requests...
        </div>
      }
    >
      <ShelterRequestsListContent />
    </React.Suspense>
  );
}
