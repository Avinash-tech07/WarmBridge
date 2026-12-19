"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  ShieldAlert
} from "lucide-react";
import { useAuthenticatedSession } from "@/components/auth/session-header";
import {
  NgoAdminSidebar,
  ShelterRequestStatusPill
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
import { FormError, FormField, FormLabel, Input } from "@/components/ui/input";
import {
  createAllocation,
  fetchAllocationSuggestions,
  fetchShelterRequests,
  reviewShelterRequest,
  validateAllocationQuantity,
  validateReviewDecisionInput,
  type AllocationSuggestionSource,
  type ShelterRequestRecord,
  type ShelterRequestReviewDecision
} from "@/lib/allocations-api";
import { createClientIdempotencyKey } from "@/lib/donations-api";
import { cn } from "@/lib/utils";

function NgoRequestsContent() {
  const session = useAuthenticatedSession();
  const scope = useNgoAdminScope(session);

  const [requests, setRequests] = React.useState<ShelterRequestRecord[]>([]);
  const [selectedRequestId, setSelectedRequestId] = React.useState("");
  const [loaded, setLoaded] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = React.useState<string | null>(null);

  // Review state
  const [reviewDecision, setReviewDecision] =
    React.useState<ShelterRequestReviewDecision>("APPROVE");
  const [partialQtyRaw, setPartialQtyRaw] = React.useState("");
  const [reviewReason, setReviewReason] = React.useState("");
  const [reviewing, setReviewing] = React.useState(false);

  // Suggestion + Allocation state
  const [sources, setSources] = React.useState<AllocationSuggestionSource[]>(
    []
  );
  const [remainingQty, setRemainingQty] = React.useState(0);
  const [loadingSuggestions, setLoadingSuggestions] = React.useState(false);
  const [selectedCentreId, setSelectedCentreId] = React.useState("");
  const [allocQtyRaw, setAllocQtyRaw] = React.useState("");
  const [allocError, setAllocError] = React.useState<string | null>(null);
  const [confirmAlloc, setConfirmAlloc] = React.useState(false);
  const [allocating, setAllocating] = React.useState(false);

  const allocIdemRef = React.useRef<string | null>(null);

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
      limit: 50
    }).then(
      (res) => {
        if (!active) return;
        setRequests(res.items);
        if (res.items.length > 0) {
          setSelectedRequestId((prev) => prev || res.items[0]!.requestId);
        }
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
  }, [session.status, session.accessToken, scope.authorized, scope.orgId]);

  const selectedRequest = requests.find(
    (r) => r.requestId === selectedRequestId
  );

  // Automatically fetch read-only suggestions when an approved/partially-approved request has unallocated remainder
  React.useEffect(() => {
    if (
      session.status !== "authenticated" ||
      !session.accessToken ||
      !scope.authorized ||
      !selectedRequest ||
      (selectedRequest.status !== "APPROVED" &&
        selectedRequest.status !== "PARTIALLY_APPROVED") ||
      selectedRequest.approvedQty <= selectedRequest.allocatedQty
    ) {
      return;
    }
    let active = true;
    const reqId = selectedRequest.requestId;

    void fetchAllocationSuggestions(session.accessToken, scope.orgId, reqId).then(
      (res) => {
        if (!active) return;
        setSources(res.sources);
        setRemainingQty(res.remainingQty);
        if (res.sources.length > 0) {
          const best = res.sources[0]!;
          setSelectedCentreId(best.centreId);
          setAllocQtyRaw(String(best.suggestedQty || Math.min(best.available, res.remainingQty)));
        } else {
          setSelectedCentreId("");
          setAllocQtyRaw("0");
        }
        setLoadingSuggestions(false);
      },
      (err: unknown) => {
        if (!active) return;
        setAllocError(
          err instanceof Error
            ? err.message
            : "Unable to load stock availability suggestions."
        );
        setLoadingSuggestions(false);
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
    selectedRequest
  ]);

  function handleSelectRequest(req: ShelterRequestRecord) {
    setSelectedRequestId(req.requestId);
    setReviewDecision("APPROVE");
    setPartialQtyRaw(String(Math.max(1, req.requestedQty - 1)));
    setReviewReason("");
    setAllocError(null);
    setConfirmAlloc(false);
    setActionSuccess(null);
    allocIdemRef.current = null;
    if (
      (req.status === "APPROVED" || req.status === "PARTIALLY_APPROVED") &&
      req.approvedQty > req.allocatedQty
    ) {
      setLoadingSuggestions(true);
    } else {
      setSources([]);
      setRemainingQty(0);
    }
  }

  async function handleReviewSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!session.accessToken || !scope.orgId || !selectedRequest) return;

    const approvedQty =
      reviewDecision === "PARTIALLY_APPROVE"
        ? Number(partialQtyRaw)
        : undefined;
    const valErr = validateReviewDecisionInput({
      decision: reviewDecision,
      requestedQty: selectedRequest.requestedQty,
      approvedQty,
      reason: reviewReason
    });
    if (valErr) {
      setError(valErr);
      return;
    }

    setError(null);
    setActionSuccess(null);
    setReviewing(true);
    try {
      const updated = await reviewShelterRequest(
        session.accessToken,
        scope.orgId,
        selectedRequest.requestId,
        {
          decision: reviewDecision,
          approvedQty,
          reason: reviewReason.trim() || undefined
        }
      );
      setRequests((prev) =>
        prev.map((r) => (r.requestId === updated.requestId ? updated : r))
      );
      setActionSuccess(
        `Request ${updated.requestId.slice(0, 8)} marked ${updated.status}.`
      );
      if (
        updated.status === "APPROVED" ||
        updated.status === "PARTIALLY_APPROVED"
      ) {
        setLoadingSuggestions(true);
      }
    } catch (e: unknown) {
      setError(
        e instanceof Error ? e.message : "Unable to submit request review."
      );
    } finally {
      setReviewing(false);
    }
  }

  const chosenSource = sources.find((s) => s.centreId === selectedCentreId);

  function handlePrepareAllocation(event: React.FormEvent) {
    event.preventDefault();
    if (!selectedRequest || !chosenSource) return;

    const err = validateAllocationQuantity({
      quantity: Number(allocQtyRaw),
      remainingDemand: remainingQty,
      centreAvailable: chosenSource.available
    });
    if (err) {
      setAllocError(err);
      return;
    }
    setAllocError(null);
    setConfirmAlloc(true);
  }

  async function handleCommitAllocation() {
    if (
      !session.accessToken ||
      !scope.orgId ||
      !selectedRequest ||
      !selectedCentreId
    ) {
      return;
    }

    const quantity = Number(allocQtyRaw);
    setAllocating(true);
    setAllocError(null);
    setActionSuccess(null);
    if (!allocIdemRef.current) {
      allocIdemRef.current = createClientIdempotencyKey();
    }

    try {
      const res = await createAllocation(
        session.accessToken,
        scope.orgId,
        {
          requestId: selectedRequest.requestId,
          centreId: selectedCentreId,
          quantity
        },
        allocIdemRef.current
      );
      setRequests((prev) =>
        prev.map((r) => (r.requestId === res.request.requestId ? res.request : r))
      );
      setConfirmAlloc(false);
      allocIdemRef.current = null;
      setActionSuccess(
        `Reserved ${res.allocation.quantity} blankets from ${res.allocation.centreName || res.allocation.centreId}. Pickup task ${res.task.taskId.slice(0, 8)} created.`
      );
      if (res.request.approvedQty > res.request.allocatedQty) {
        setLoadingSuggestions(true);
      } else {
        setSources([]);
        setRemainingQty(0);
      }
    } catch (e: unknown) {
      setAllocError(
        e instanceof Error ? e.message : "Unable to reserve blanket stock."
      );
      setConfirmAlloc(false);
    } finally {
      setAllocating(false);
    }
  }

  const qs = scope.orgId
    ? `?${new URLSearchParams({ orgId: scope.orgId }).toString()}`
    : "";
  const loading =
    session.status === "authenticated" && scope.authorized && !loaded;
  const nav = NgoAdminSidebar({
    activeRoute: "requests",
    orgId: scope.orgId
  });

  const allocQtyNum = Number(allocQtyRaw) || 0;

  return (
    <DashboardShell
      sidebar={nav.sidebar}
      sidebarFooter={nav.footer}
      headerRight={
        <Link
          href={`/ngo/allocations${qs}`}
          className={buttonVariants({ variant: "outline", size: "action" })}
        >
          View Active Allocations
        </Link>
      }
    >
      <DashboardContent>
        <div className="flex flex-col gap-wb-xs">
          <p className="text-label-sm uppercase tracking-wider text-primary-blue">
            NGO Admin • Shelter Requests &amp; Allocation Workbench
          </p>
          <h1 className="text-headline-lg-mobile lg:text-headline-lg text-light-on-surface">
            Review Requests &amp; Allocate Blankets
          </h1>
        </div>

        {actionSuccess ? (
          <AlertBanner
            tone="success"
            icon={CheckCircle2}
            title="Action Committed"
          >
            {actionSuccess}
          </AlertBanner>
        ) : null}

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
              Loading organisation shelter requests...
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
                  Organisation Shelter Requests
                </h2>
              </div>
              {requests.length === 0 ? (
                <div className="flex flex-col items-center gap-wb-sm p-wb-2xl text-center">
                  <ClipboardCheck
                    size={ICON_SIZES.empty}
                    className="text-light-on-surface-muted"
                    aria-hidden="true"
                  />
                  <p className="text-title-md text-light-on-surface">
                    No shelter requests yet
                  </p>
                  <p className="text-body-sm text-light-on-surface-muted">
                    Shelter managers in your organisation submit blanket
                    requests from their Shelter workspace.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-light-border">
                  {requests.map((req) => {
                    const isSelected = req.requestId === selectedRequestId;
                    return (
                      <button
                        key={req.requestId}
                        type="button"
                        onClick={() => handleSelectRequest(req)}
                        className={cn(
                          "flex w-full items-center justify-between gap-wb-md px-wb-lg py-wb-md text-left transition-colors",
                          isSelected
                            ? "bg-primary-tint/40"
                            : "hover:bg-light-surface-subtle"
                        )}
                      >
                        <div>
                          <p className="text-label-md text-numeric text-light-on-surface">
                            {req.shelterName || req.shelterId} •{" "}
                            {req.requestedQty} blankets
                          </p>
                          <p className="text-body-sm text-numeric text-light-on-surface-muted">
                            {req.requestId.slice(0, 8).toUpperCase()} •
                            Approved: {req.approvedQty} / Allocated:{" "}
                            {req.allocatedQty}
                          </p>
                        </div>
                        <ShelterRequestStatusPill status={req.status} />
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
                  Allocation Workbench
                </span>
                <h2 className="text-title-lg text-light-on-surface">
                  {selectedRequest
                    ? `${selectedRequest.shelterName || selectedRequest.shelterId} (${selectedRequest.requestId.slice(0, 8).toUpperCase()})`
                    : "Select a Request"}
                </h2>
              </div>

              {!selectedRequest ? (
                <p className="text-body-sm text-light-on-surface-muted">
                  Choose a shelter request from the list to review or allocate
                  available blanket inventory.
                </p>
              ) : selectedRequest.status === "SUBMITTED" ? (
                <form
                  onSubmit={(e) => void handleReviewSubmit(e)}
                  className="flex flex-col gap-wb-md"
                >
                  <p className="text-body-sm text-numeric text-light-on-surface-muted">
                    Requested Quantity:{" "}
                    <strong className="text-light-on-surface">
                      {selectedRequest.requestedQty} blankets
                    </strong>
                  </p>

                  <FormField>
                    <FormLabel htmlFor="rev-decision">Review Decision</FormLabel>
                    <select
                      id="rev-decision"
                      value={reviewDecision}
                      onChange={(e) =>
                        setReviewDecision(
                          e.target.value as ShelterRequestReviewDecision
                        )
                      }
                      className="w-full rounded-default border border-light-border bg-light-surface px-wb-md py-wb-sm text-body-sm"
                    >
                      <option value="APPROVE">
                        Approve Full ({selectedRequest.requestedQty} blankets)
                      </option>
                      {selectedRequest.requestedQty > 1 ? (
                        <option value="PARTIALLY_APPROVE">
                          Partially Approve Fewer Blankets
                        </option>
                      ) : null}
                      <option value="REJECT">Reject Request</option>
                    </select>
                  </FormField>

                  {reviewDecision === "PARTIALLY_APPROVE" ? (
                    <FormField>
                      <FormLabel htmlFor="rev-partial-qty">
                        Approved Quantity (&lt; {selectedRequest.requestedQty})
                      </FormLabel>
                      <Input
                        id="rev-partial-qty"
                        type="number"
                        min={1}
                        max={selectedRequest.requestedQty - 1}
                        value={partialQtyRaw}
                        onChange={(e) => setPartialQtyRaw(e.target.value)}
                        className="text-numeric"
                      />
                    </FormField>
                  ) : null}

                  <FormField>
                    <FormLabel htmlFor="rev-reason">
                      {reviewDecision === "REJECT"
                        ? "Rejection Reason (Required)"
                        : "Review Note (Optional)"}
                    </FormLabel>
                    <Input
                      id="rev-reason"
                      type="text"
                      maxLength={240}
                      value={reviewReason}
                      onChange={(e) => setReviewReason(e.target.value)}
                      placeholder="Add explanation for shelter manager..."
                    />
                  </FormField>

                  <Button type="submit" disabled={reviewing}>
                    {reviewing ? "Submitting Decision..." : "Submit Review"}
                  </Button>
                </form>
              ) : (selectedRequest.status === "APPROVED" ||
                  selectedRequest.status === "PARTIALLY_APPROVED") &&
                selectedRequest.approvedQty > selectedRequest.allocatedQty ? (
                loadingSuggestions ? (
                  <div className="flex items-center gap-wb-sm text-body-sm text-light-on-surface-muted">
                    <Loader2
                      size={ICON_SIZES.ui}
                      className="animate-spin text-primary-blue"
                      aria-hidden="true"
                    />
                    <span>Checking read-only centre stock suggestions...</span>
                  </div>
                ) : sources.length === 0 ? (
                  <AlertBanner
                    tone="warning"
                    icon={AlertCircle}
                    title="Insufficient Available Stock"
                  >
                    Remaining approved demand is{" "}
                    <strong className="text-numeric">{remainingQty}</strong>{" "}
                    blankets, but no active collection centres currently have
                    available accepted inventory.
                  </AlertBanner>
                ) : (
                  <form
                    onSubmit={handlePrepareAllocation}
                    className="flex flex-col gap-wb-md"
                  >
                    <FormField>
                      <FormLabel htmlFor="alloc-centre">
                        Suggested Source Centre (Ordered by Available Stock)
                      </FormLabel>
                      <select
                        id="alloc-centre"
                        value={selectedCentreId}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          setSelectedCentreId(nextId);
                          const src = sources.find((s) => s.centreId === nextId);
                          if (src) {
                            setAllocQtyRaw(
                              String(
                                Math.min(src.available, remainingQty)
                              )
                            );
                          }
                          allocIdemRef.current = null;
                          setAllocError(null);
                          setConfirmAlloc(false);
                        }}
                        className="w-full rounded-default border border-light-border bg-light-surface px-wb-md py-wb-sm text-body-sm"
                      >
                        {sources.map((src) => (
                          <option key={src.centreId} value={src.centreId}>
                            {src.centreName} ({src.available} available)
                          </option>
                        ))}
                      </select>
                    </FormField>

                    <FormField>
                      <FormLabel htmlFor="alloc-qty">
                        Quantity to Reserve
                      </FormLabel>
                      <Input
                        id="alloc-qty"
                        type="number"
                        min={1}
                        max={chosenSource?.available ?? remainingQty}
                        value={allocQtyRaw}
                        onChange={(e) => {
                          setAllocQtyRaw(e.target.value);
                          allocIdemRef.current = null;
                          setAllocError(null);
                          setConfirmAlloc(false);
                        }}
                        className="text-numeric"
                      />
                    </FormField>

                    {chosenSource ? (
                      <div className="flex flex-col gap-wb-xs rounded-md border border-light-border bg-light-surface-subtle p-wb-md text-body-sm">
                        <div className="flex justify-between">
                          <span className="text-light-on-surface-muted">
                            Remaining Approved Demand
                          </span>
                          <span className="font-semibold text-numeric">
                            {remainingQty} blankets
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-light-on-surface-muted">
                            Available Before
                          </span>
                          <span className="font-semibold text-numeric">
                            {chosenSource.available} blankets
                          </span>
                        </div>
                        <div className="flex justify-between border-t border-light-border pt-wb-xs">
                          <span className="text-light-on-surface-muted">
                            Available After Reserve
                          </span>
                          <span className="font-semibold text-numeric text-primary-blue">
                            {chosenSource.available - allocQtyNum} blankets
                          </span>
                        </div>
                      </div>
                    ) : null}

                    {allocError ? <FormError>{allocError}</FormError> : null}

                    {confirmAlloc ? (
                      <div className="flex flex-col gap-wb-sm rounded-md border border-warm-amber bg-amber-tint/40 p-wb-md">
                        <p className="text-body-sm text-light-on-surface">
                          Atomically reserve{" "}
                          <strong className="text-numeric">
                            {allocQtyNum} blankets
                          </strong>{" "}
                          from{" "}
                          <strong>
                            {chosenSource?.centreName || selectedCentreId}
                          </strong>{" "}
                          and create a volunteer Pickup Task?
                        </p>
                        <div className="flex justify-end gap-wb-sm">
                          <Button
                            type="button"
                            variant="outline"
                            size="compact"
                            onClick={() => setConfirmAlloc(false)}
                          >
                            Edit
                          </Button>
                          <Button
                            type="button"
                            size="compact"
                            disabled={allocating}
                            onClick={() => void handleCommitAllocation()}
                          >
                            {allocating
                              ? "Reserving..."
                              : "Confirm & Reserve"}
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <Button type="submit">Reserve Stock &amp; Create Task</Button>
                    )}
                  </form>
                )
              ) : (
                <div className="flex flex-col gap-wb-sm">
                  <ShelterRequestStatusPill status={selectedRequest.status} />
                  <p className="text-body-sm text-numeric text-light-on-surface-muted">
                    Approved: {selectedRequest.approvedQty} • Allocated:{" "}
                    {selectedRequest.allocatedQty} • Fulfilled:{" "}
                    {selectedRequest.fulfilledQty}
                  </p>
                  <Link
                    href={`/ngo/allocations${qs}`}
                    className={buttonVariants({
                      variant: "outline",
                      size: "action"
                    })}
                  >
                    Manage Allocations
                  </Link>
                </div>
              )}
            </Card>
          </DashboardPanelGrid>
        )}
      </DashboardContent>
    </DashboardShell>
  );
}

export default function NgoRequestsPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-light-surface-subtle text-body-sm text-light-on-surface-muted">
          Loading shelter requests workbench...
        </div>
      }
    >
      <NgoRequestsContent />
    </React.Suspense>
  );
}
