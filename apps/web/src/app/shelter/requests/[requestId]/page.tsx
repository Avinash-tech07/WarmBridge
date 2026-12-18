"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AlertCircle, ArrowLeft, Check, Info, Loader2, ShieldAlert } from "lucide-react";
import { useAuthenticatedSession } from "@/components/auth/session-header";
import {
  AllocationStatusPill,
  ShelterRequestStatusPill,
  ShelterSidebar
} from "@/components/allocations/role-sidebars";
import { useShelterMembershipScope } from "@/components/allocations/use-org-scope";
import { DashboardShell } from "@/components/layout/app-shell";
import {
  DashboardContent,
  DashboardPanelGrid
} from "@/components/layout/containers";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  cancelShelterRequest,
  fetchShelterRequestDetail,
  type AllocationRecord,
  type ShelterRequestRecord
} from "@/lib/allocations-api";

function ShelterRequestDetailContent() {
  const params = useParams<{ requestId: string }>();
  const requestId = params?.requestId ?? "";
  const session = useAuthenticatedSession();
  const scope = useShelterMembershipScope(session);

  const [requestRecord, setRequestRecord] =
    React.useState<ShelterRequestRecord | null>(null);
  const [allocations, setAllocations] = React.useState<AllocationRecord[]>([]);
  const [loaded, setLoaded] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [cancelling, setCancelling] = React.useState(false);

  React.useEffect(() => {
    if (
      session.status !== "authenticated" ||
      !session.accessToken ||
      !scope.authorized ||
      !requestId
    ) {
      return;
    }
    let active = true;

    void fetchShelterRequestDetail(
      session.accessToken,
      scope.orgId,
      requestId
    ).then(
      (res) => {
        if (!active) return;
        setRequestRecord(res.request);
        setAllocations(res.allocations);
        setError(null);
        setLoaded(true);
      },
      (err: unknown) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load shelter request details."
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
    requestId
  ]);

  const qs =
    scope.orgId || scope.shelterId
      ? `?${new URLSearchParams({
          ...(scope.orgId ? { orgId: scope.orgId } : {}),
          ...(scope.shelterId ? { shelterId: scope.shelterId } : {})
        }).toString()}`
      : "";

  async function handleCancel() {
    if (!session.accessToken || !scope.orgId || !requestRecord) return;
    setCancelling(true);
    setError(null);
    try {
      const updated = await cancelShelterRequest(
        session.accessToken,
        scope.orgId,
        requestRecord.requestId,
        "Cancelled unallocated balance by shelter"
      );
      setRequestRecord(updated);
    } catch (e: unknown) {
      setError(
        e instanceof Error
          ? e.message
          : "Unable to cancel shelter request."
      );
    } finally {
      setCancelling(false);
    }
  }

  const loading =
    session.status === "authenticated" && scope.authorized && !loaded;
  const nav = ShelterSidebar({
    activeRoute: "requests",
    orgId: scope.orgId,
    shelterId: scope.shelterId
  });

  const canCancel =
    requestRecord &&
    (requestRecord.status === "SUBMITTED" ||
      requestRecord.status === "APPROVED" ||
      requestRecord.status === "PARTIALLY_APPROVED") &&
    (requestRecord.allocatedQty === 0 ||
      requestRecord.approvedQty > requestRecord.allocatedQty);

  return (
    <DashboardShell
      sidebar={nav.sidebar}
      sidebarFooter={nav.footer}
      headerRight={
        requestRecord ? (
          <ShelterRequestStatusPill status={requestRecord.status} />
        ) : null
      }
    >
      <DashboardContent>
        <Link
          href={`/shelter/requests${qs}`}
          className="inline-flex items-center gap-wb-xs text-label-md text-primary-blue hover:underline"
        >
          <ArrowLeft size={ICON_SIZES.ui} aria-hidden="true" />
          <span>Back to My Requests</span>
        </Link>

        {session.status === "loading" || loading ? (
          <Card padding="feature" className="flex items-center gap-wb-md">
            <Loader2
              size={ICON_SIZES.header}
              className="animate-spin text-primary-blue"
              aria-hidden="true"
            />
            <span className="text-body-md text-light-on-surface-muted">
              Loading request timeline &amp; allocations...
            </span>
          </Card>
        ) : !scope.authorized ? (
          <AlertBanner
            tone="warning"
            icon={ShieldAlert}
            title="Permission Required"
          >
            Active shelter manager permission is required.
          </AlertBanner>
        ) : error ? (
          <AlertBanner tone="error" icon={AlertCircle} title="Load Error">
            {error}
          </AlertBanner>
        ) : !requestRecord ? (
          <AlertBanner tone="warning" icon={ShieldAlert} title="Not Found">
            Shelter request record was not found.
          </AlertBanner>
        ) : (
          <DashboardPanelGrid className="lg:grid-cols-12 items-start">
            <div className="flex flex-col gap-wb-lg lg:col-span-8">
              <Card padding="feature" className="flex flex-col gap-wb-lg">
                <div className="flex flex-wrap items-start justify-between gap-wb-sm border-b border-light-border pb-wb-md">
                  <div>
                    <span className="text-label-sm uppercase tracking-wider text-primary-blue text-numeric">
                      {requestRecord.requestId.slice(0, 8).toUpperCase()} •{" "}
                      {requestRecord.shelterName || requestRecord.shelterId}
                    </span>
                    <h1 className="mt-wb-xs text-headline-md text-light-on-surface">
                      Blanket Request Tracking
                    </h1>
                  </div>
                  <ShelterRequestStatusPill status={requestRecord.status} />
                </div>

                <div className="grid grid-cols-2 gap-wb-md sm:grid-cols-4">
                  <div className="rounded-md border border-light-border bg-light-surface-subtle p-wb-md">
                    <p className="text-label-sm text-light-on-surface-muted">
                      Requested
                    </p>
                    <p className="text-headline-md text-numeric">
                      {requestRecord.requestedQty}
                    </p>
                  </div>
                  <div className="rounded-md border border-light-border bg-light-surface-subtle p-wb-md">
                    <p className="text-label-sm text-light-on-surface-muted">
                      Approved
                    </p>
                    <p className="text-headline-md text-numeric text-primary-blue">
                      {requestRecord.approvedQty}
                    </p>
                  </div>
                  <div className="rounded-md border border-light-border bg-light-surface-subtle p-wb-md">
                    <p className="text-label-sm text-light-on-surface-muted">
                      Allocated
                    </p>
                    <p className="text-headline-md text-numeric text-on-amber-tint">
                      {requestRecord.allocatedQty}
                    </p>
                  </div>
                  <div className="rounded-md border border-light-border bg-light-surface-subtle p-wb-md">
                    <p className="text-label-sm text-light-on-surface-muted">
                      Fulfilled
                    </p>
                    <p className="text-headline-md text-numeric text-success">
                      {requestRecord.fulfilledQty}
                    </p>
                  </div>
                </div>

                <AlertBanner
                  tone="info"
                  icon={Info}
                  title="Delivery Verification Rule"
                >
                  Approval and centre stock allocation do not mark blankets as
                  fulfilled. Fulfilled count increments only after volunteer
                  delivery OTP verification (Phase 7).
                </AlertBanner>

                {requestRecord.reason ? (
                  <div className="rounded-md border border-light-border bg-light-surface-subtle p-wb-md text-body-sm">
                    <p className="text-label-sm text-light-on-surface-muted">
                      NGO Review / Status Note
                    </p>
                    <p className="mt-wb-xs text-light-on-surface">
                      {requestRecord.reason}
                    </p>
                  </div>
                ) : null}

                {canCancel ? (
                  <div>
                    <Button
                      type="button"
                      variant="destructive-outline"
                      size="action"
                      disabled={cancelling}
                      onClick={() => void handleCancel()}
                    >
                      {cancelling
                        ? "Cancelling..."
                        : requestRecord.allocatedQty > 0
                          ? "Cancel Unallocated Remaining Qty"
                          : "Cancel Request"}
                    </Button>
                  </div>
                ) : null}
              </Card>

              <Card padding="standard" className="flex flex-col gap-wb-md">
                <h2 className="text-title-lg text-light-on-surface">
                  Linked Stock Allocations
                </h2>
                {allocations.length === 0 ? (
                  <p className="text-body-sm text-light-on-surface-muted">
                    No centre blanket stock has been allocated to this request
                    yet.
                  </p>
                ) : (
                  <div className="divide-y divide-light-border">
                    {allocations.map((alloc) => (
                      <div
                        key={alloc.allocationId}
                        className="flex flex-wrap items-center justify-between gap-wb-sm py-wb-md"
                      >
                        <div>
                          <p className="text-label-md text-numeric text-light-on-surface">
                            {alloc.centreName || alloc.centreId} •{" "}
                            {alloc.quantity} blankets
                          </p>
                          <p className="text-body-sm text-numeric text-light-on-surface-muted">
                            Allocation {alloc.allocationId.slice(0, 8)} • Task{" "}
                            {alloc.taskId.slice(0, 8)}
                          </p>
                        </div>
                        <AllocationStatusPill status={alloc.status} />
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>

            <Card
              padding="standard"
              className="flex flex-col gap-wb-md lg:col-span-4"
            >
              <h2 className="border-b border-light-border pb-wb-sm text-title-md text-light-on-surface">
                Lifecycle Stages
              </h2>
              <ol className="flex flex-col gap-wb-md text-body-sm">
                <li className="flex items-start gap-wb-sm">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-success-tint text-on-success-tint">
                    <Check size={ICON_SIZES.badge} aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-label-md">1. Request Submitted</p>
                    <p className="text-numeric text-light-on-surface-muted">
                      {new Date(requestRecord.createdAt).toLocaleString()}
                    </p>
                  </div>
                </li>
                <li className="flex items-start gap-wb-sm">
                  <span
                    className={`flex size-6 shrink-0 items-center justify-center rounded-full text-label-sm ${
                      requestRecord.reviewedAt
                        ? "bg-success-tint text-on-success-tint"
                        : "border border-light-border text-light-on-surface-muted"
                    }`}
                  >
                    2
                  </span>
                  <div>
                    <p className="text-label-md">2. NGO Review</p>
                    <p className="text-light-on-surface-muted">
                      {requestRecord.reviewedAt
                        ? `${requestRecord.status} (${requestRecord.approvedQty} blankets)`
                        : "Pending NGO admin decision"}
                    </p>
                  </div>
                </li>
                <li className="flex items-start gap-wb-sm">
                  <span
                    className={`flex size-6 shrink-0 items-center justify-center rounded-full text-label-sm ${
                      requestRecord.allocatedQty > 0
                        ? "bg-success-tint text-on-success-tint"
                        : "border border-light-border text-light-on-surface-muted"
                    }`}
                  >
                    3
                  </span>
                  <div>
                    <p className="text-label-md">3. Centre Stock Reserved</p>
                    <p className="text-numeric text-light-on-surface-muted">
                      {requestRecord.allocatedQty} / {requestRecord.approvedQty}{" "}
                      blankets allocated
                    </p>
                  </div>
                </li>
                <li className="flex items-start gap-wb-sm">
                  <span
                    className={`flex size-6 shrink-0 items-center justify-center rounded-full text-label-sm ${
                      requestRecord.fulfilledQty > 0
                        ? "bg-success-tint text-on-success-tint"
                        : "border border-light-border text-light-on-surface-muted"
                    }`}
                  >
                    4
                  </span>
                  <div>
                    <p className="text-label-md">4. Shelter OTP Delivery</p>
                    <p className="text-light-on-surface-muted">
                      {requestRecord.fulfilledQty > 0
                        ? `${requestRecord.fulfilledQty} blankets delivered`
                        : "Volunteer pickup & OTP verification in Phase 7"}
                    </p>
                  </div>
                </li>
              </ol>
            </Card>
          </DashboardPanelGrid>
        )}
      </DashboardContent>
    </DashboardShell>
  );
}

export default function ShelterRequestDetailPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-light-surface-subtle text-body-sm text-light-on-surface-muted">
          Loading request tracking...
        </div>
      }
    >
      <ShelterRequestDetailContent />
    </React.Suspense>
  );
}
