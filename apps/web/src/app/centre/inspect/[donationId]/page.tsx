"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  ShieldAlert
} from "lucide-react";
import { useAuthenticatedSession } from "@/components/auth/session-header";
import {
  CentreSidebar,
  DonationStatusPill
} from "@/components/donations/role-sidebars";
import { useCentreMembershipScope } from "@/components/donations/use-centre-scope";
import { DashboardShell } from "@/components/layout/app-shell";
import {
  DashboardContent,
  DashboardPanelGrid
} from "@/components/layout/containers";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  FormError,
  FormField,
  FormLabel,
  Input
} from "@/components/ui/input";
import {
  createClientIdempotencyKey,
  fetchDonationDetail,
  inspectAndReceiveDonation,
  validateInspectionQuantities,
  type DonationRecord,
  type InventoryBalanceRecord
} from "@/lib/donations-api";

function CentreInspectDetailContent() {
  const params = useParams<{ donationId: string }>();
  const donationId = params?.donationId ?? "";
  const session = useAuthenticatedSession();
  const scope = useCentreMembershipScope(session);

  const [donation, setDonation] = React.useState<DonationRecord | null>(null);
  const [balanceAfter, setBalanceAfter] =
    React.useState<InventoryBalanceRecord | null>(null);
  const [loaded, setLoaded] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const [receivedQtyRaw, setReceivedQtyRaw] = React.useState("");
  const [acceptedQtyRaw, setAcceptedQtyRaw] = React.useState("");
  const [rejectedQtyRaw, setRejectedQtyRaw] = React.useState("0");
  const [rejectionReason, setRejectionReason] = React.useState("");
  const [inspectionNotes, setInspectionNotes] = React.useState("");

  const [validationError, setValidationError] = React.useState<string | null>(
    null
  );
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);

  const idempotencyKeyRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (
      session.status !== "authenticated" ||
      !session.accessToken ||
      !scope.authorized ||
      !donationId
    ) {
      return;
    }
    let active = true;

    void fetchDonationDetail(session.accessToken, donationId, scope.orgId).then(
      (record) => {
        if (!active) return;
        setDonation(record);
        setReceivedQtyRaw(String(record.receivedQty ?? record.pledgedQty));
        setAcceptedQtyRaw(String(record.acceptedQty ?? record.pledgedQty));
        setRejectedQtyRaw(String(record.rejectedQty ?? 0));
        setError(null);
        setLoaded(true);
      },
      (err: unknown) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load donation inspection record."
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
    donationId
  ]);

  const qs =
    scope.orgId || scope.centreId
      ? `?${new URLSearchParams({
          ...(scope.orgId ? { orgId: scope.orgId } : {}),
          ...(scope.centreId ? { centreId: scope.centreId } : {})
        }).toString()}`
      : "";

  function handlePrepareConfirm(event: React.FormEvent) {
    event.preventDefault();
    const err = validateInspectionQuantities({
      receivedQty: Number(receivedQtyRaw),
      acceptedQty: Number(acceptedQtyRaw),
      rejectedQty: Number(rejectedQtyRaw)
    });
    if (err) {
      setValidationError(err);
      return;
    }
    setValidationError(null);
    setConfirmOpen(true);
  }

  async function handleFinalCommit() {
    if (
      !session.accessToken ||
      !scope.isCentreManager ||
      !donation ||
      donation.status !== "PLEDGED"
    ) {
      return;
    }

    const receivedQty = Number(receivedQtyRaw);
    const acceptedQty = Number(acceptedQtyRaw);
    const rejectedQty = Number(rejectedQtyRaw);

    setSubmitting(true);
    setSubmitError(null);
    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = createClientIdempotencyKey();
    }

    try {
      const res = await inspectAndReceiveDonation(
        session.accessToken,
        scope.orgId,
        donation.donationId,
        {
          receivedQty,
          acceptedQty,
          rejectedQty,
          rejectionReason:
            rejectedQty > 0 ? rejectionReason.trim() || undefined : undefined,
          inspectionNotes: inspectionNotes.trim() || undefined
        },
        idempotencyKeyRef.current
      );
      setDonation(res.donation);
      setBalanceAfter(res.balance);
      setConfirmOpen(false);
    } catch (e: unknown) {
      setSubmitError(
        e instanceof Error ? e.message : "Unable to finalize inspection."
      );
      setConfirmOpen(false);
    } finally {
      setSubmitting(false);
    }
  }

  const loading =
    session.status === "authenticated" && scope.authorized && !loaded;
  const nav = CentreSidebar({
    activeRoute: "inspect",
    orgId: scope.orgId,
    centreId: scope.centreId
  });

  return (
    <DashboardShell
      sidebar={nav.sidebar}
      sidebarFooter={nav.footer}
      headerRight={
        donation ? <DonationStatusPill status={donation.status} /> : null
      }
    >
      <DashboardContent>
        <Link
          href={`/centre/incoming${qs}`}
          className="inline-flex items-center gap-wb-xs text-label-md text-primary-blue hover:underline"
        >
          <ArrowLeft size={ICON_SIZES.ui} aria-hidden="true" />
          <span>Back to Incoming Queue</span>
        </Link>

        {session.status === "loading" || loading ? (
          <Card padding="feature" className="flex items-center gap-wb-md">
            <Loader2
              size={ICON_SIZES.header}
              className="animate-spin text-primary-blue"
              aria-hidden="true"
            />
            <span className="text-body-md text-light-on-surface-muted">
              Loading pledge inspection record...
            </span>
          </Card>
        ) : !scope.isCentreManager ? (
          <AlertBanner
            tone="warning"
            icon={ShieldAlert}
            title="Assigned Centre Manager Required"
          >
            Only the assigned <strong>CENTRE_MANAGER</strong> can inspect and
            accept physical pledges.
          </AlertBanner>
        ) : error ? (
          <AlertBanner
            tone="error"
            icon={AlertCircle}
            title="Unable to Load Pledge"
          >
            {error}
          </AlertBanner>
        ) : !donation ? (
          <AlertBanner tone="warning" icon={ShieldAlert} title="Not Found">
            Donation record was not found for this centre.
          </AlertBanner>
        ) : (
          <DashboardPanelGrid className="lg:grid-cols-12 items-start">
            <Card padding="feature" className="lg:col-span-7">
              <div className="mb-wb-lg flex flex-wrap items-start justify-between gap-wb-sm border-b border-light-border pb-wb-md">
                <div>
                  <span className="text-label-sm uppercase tracking-wider text-primary-blue">
                    Physical Inspection &amp; Receipt
                  </span>
                  <h1 className="mt-wb-xs text-headline-md text-light-on-surface text-numeric">
                    {donation.donationId.slice(0, 8).toUpperCase()} •{" "}
                    {donation.pledgedQty} blankets pledged
                  </h1>
                  <p className="text-body-sm text-light-on-surface-muted">
                    {donation.centreName || donation.centreId}
                  </p>
                </div>
                <DonationStatusPill status={donation.status} />
              </div>

              {submitError ? (
                <AlertBanner
                  tone="error"
                  icon={AlertCircle}
                  title="Inspection Commit Failed"
                  className="mb-wb-lg"
                >
                  {submitError}
                </AlertBanner>
              ) : null}

              {donation.status !== "PLEDGED" ? (
                <div className="flex flex-col gap-wb-md">
                  <AlertBanner
                    tone={
                      donation.status === "REJECTED" ? "warning" : "success"
                    }
                    icon={CheckCircle2}
                    title="Inspection Locked"
                  >
                    This donation is finalized as{" "}
                    <strong>{donation.status}</strong> (
                    {donation.acceptedQty ?? 0} accepted,{" "}
                    {donation.rejectedQty ?? 0} rejected). Completed inspections
                    cannot be reprocessed to double-count stock.
                    {balanceAfter
                      ? ` Updated centre available stock: ${balanceAfter.available} blankets.`
                      : ""}
                  </AlertBanner>

                  <Link
                    href={`/centre/inventory${qs}`}
                    className={buttonVariants({
                      variant: "default",
                      size: "default"
                    })}
                  >
                    View Centre Inventory Ledger
                  </Link>
                </div>
              ) : (
                <form
                  onSubmit={handlePrepareConfirm}
                  className="flex flex-col gap-wb-lg"
                  noValidate
                >
                  <div className="grid grid-cols-1 gap-wb-base sm:grid-cols-3">
                    <FormField>
                      <FormLabel htmlFor="insp-rec">Received Qty</FormLabel>
                      <Input
                        id="insp-rec"
                        type="number"
                        min={1}
                        max={10000}
                        value={receivedQtyRaw}
                        onChange={(e) => {
                          setReceivedQtyRaw(e.target.value);
                          idempotencyKeyRef.current = null;
                          setValidationError(null);
                        }}
                        className="text-numeric"
                      />
                    </FormField>

                    <FormField>
                      <FormLabel htmlFor="insp-acc">Accepted Qty</FormLabel>
                      <Input
                        id="insp-acc"
                        type="number"
                        min={0}
                        max={10000}
                        value={acceptedQtyRaw}
                        onChange={(e) => {
                          setAcceptedQtyRaw(e.target.value);
                          idempotencyKeyRef.current = null;
                          setValidationError(null);
                        }}
                        className="text-numeric"
                      />
                    </FormField>

                    <FormField>
                      <FormLabel htmlFor="insp-rej">Rejected Qty</FormLabel>
                      <Input
                        id="insp-rej"
                        type="number"
                        min={0}
                        max={10000}
                        value={rejectedQtyRaw}
                        onChange={(e) => {
                          setRejectedQtyRaw(e.target.value);
                          idempotencyKeyRef.current = null;
                          setValidationError(null);
                        }}
                        className="text-numeric"
                      />
                    </FormField>
                  </div>

                  {Number(rejectedQtyRaw) > 0 ? (
                    <FormField>
                      <FormLabel htmlFor="insp-reason">
                        Rejection Reason (Optional)
                      </FormLabel>
                      <Input
                        id="insp-reason"
                        type="text"
                        maxLength={240}
                        value={rejectionReason}
                        onChange={(e) => {
                          setRejectionReason(e.target.value);
                          idempotencyKeyRef.current = null;
                        }}
                        placeholder="e.g., Damaged fabric unsuitable for shelter distribution"
                      />
                    </FormField>
                  ) : null}

                  <FormField>
                    <FormLabel htmlFor="insp-notes">
                      Inspection Notes (Optional)
                    </FormLabel>
                    <Input
                      id="insp-notes"
                      type="text"
                      maxLength={500}
                      value={inspectionNotes}
                      onChange={(e) => {
                        setInspectionNotes(e.target.value);
                        idempotencyKeyRef.current = null;
                      }}
                      placeholder="Add verification notes for audit ledger..."
                    />
                  </FormField>

                  {validationError ? (
                    <FormError>{validationError}</FormError>
                  ) : null}

                  {confirmOpen ? (
                    <div className="flex flex-col gap-wb-md rounded-md border border-warm-amber bg-amber-tint/40 p-wb-base">
                      <p className="text-body-sm text-light-on-surface">
                        Confirm recording{" "}
                        <strong className="text-numeric">
                          +{Number(acceptedQtyRaw) || 0} accepted blankets
                        </strong>{" "}
                        into available centre inventory and{" "}
                        <strong className="text-numeric">
                          {Number(rejectedQtyRaw) || 0} rejected
                        </strong>
                        ? This permanently locks this inspection.
                      </p>
                      <div className="flex flex-wrap justify-end gap-wb-sm">
                        <Button
                          type="button"
                          variant="outline"
                          size="action"
                          onClick={() => setConfirmOpen(false)}
                        >
                          Edit Counts
                        </Button>
                        <Button
                          type="button"
                          variant="default"
                          size="action"
                          disabled={submitting}
                          onClick={() => void handleFinalCommit()}
                        >
                          {submitting
                            ? "Committing..."
                            : "Confirm & Lock Inspection"}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex justify-end border-t border-light-border pt-wb-base">
                      <Button type="submit">
                        Review &amp; Confirm Inspection
                      </Button>
                    </div>
                  )}
                </form>
              )}
            </Card>

            <Card
              padding="standard"
              className="flex flex-col gap-wb-md lg:col-span-5"
            >
              <div className="border-b border-light-border pb-wb-sm">
                <span className="text-label-sm uppercase tracking-wider text-primary-blue">
                  Inventory Impact Preview
                </span>
                <h2 className="text-title-lg text-light-on-surface">
                  Accounting Summary
                </h2>
              </div>

              <div className="flex flex-col gap-wb-sm rounded-md border border-light-border bg-light-surface-subtle p-wb-base text-body-sm">
                <div className="flex justify-between">
                  <span className="text-light-on-surface-muted">Received</span>
                  <span className="font-semibold text-numeric">
                    {Number(receivedQtyRaw) || 0} blankets
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="font-semibold text-success">
                    Accepted into Available Stock
                  </span>
                  <span className="font-semibold text-numeric text-success">
                    +{Math.max(0, Number(acceptedQtyRaw) || 0)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="font-semibold text-raspberry-pink">
                    Rejected (Not Stocked)
                  </span>
                  <span className="font-semibold text-numeric text-raspberry-pink">
                    {Math.max(0, Number(rejectedQtyRaw) || 0)}
                  </span>
                </div>
              </div>

              <ul className="flex flex-col gap-wb-xs text-body-sm text-light-on-surface-muted">
                <li>• Only accepted blankets increase available stock.</li>
                <li>• Rejected blankets never enter usable inventory.</li>
                <li>• Completed inspections are locked against duplicates.</li>
              </ul>
            </Card>
          </DashboardPanelGrid>
        )}
      </DashboardContent>
    </DashboardShell>
  );
}

export default function CentreInspectDetailPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-light-surface-subtle text-body-sm text-light-on-surface-muted">
          Loading inspection form...
        </div>
      }
    >
      <CentreInspectDetailContent />
    </React.Suspense>
  );
}
