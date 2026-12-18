"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  ShieldAlert,
  UserPlus
} from "lucide-react";
import { useAuthenticatedSession } from "@/components/auth/session-header";
import { CentreSidebar } from "@/components/donations/role-sidebars";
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
  recordWalkInDonation,
  validateInspectionQuantities,
  type DonationRecord,
  type InventoryBalanceRecord
} from "@/lib/donations-api";

function CentreWalkInContent() {
  const session = useAuthenticatedSession();
  const scope = useCentreMembershipScope(session);

  const [receivedQtyRaw, setReceivedQtyRaw] = React.useState("4");
  const [acceptedQtyRaw, setAcceptedQtyRaw] = React.useState("4");
  const [rejectedQtyRaw, setRejectedQtyRaw] = React.useState("0");
  const [donorNote, setDonorNote] = React.useState("");
  const [rejectionReason, setRejectionReason] = React.useState("");

  const [validationError, setValidationError] = React.useState<string | null>(
    null
  );
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [receipt, setReceipt] = React.useState<{
    donation: DonationRecord;
    balance: InventoryBalanceRecord;
  } | null>(null);

  const idempotencyKeyRef = React.useRef<string | null>(null);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!session.accessToken || !scope.isCentreManager || !scope.centreId) {
      return;
    }

    const receivedQty = Number(receivedQtyRaw);
    const acceptedQty = Number(acceptedQtyRaw);
    const rejectedQty = Number(rejectedQtyRaw);
    const err = validateInspectionQuantities({
      receivedQty,
      acceptedQty,
      rejectedQty
    });
    if (err) {
      setValidationError(err);
      return;
    }

    setValidationError(null);
    setSubmitError(null);
    setSubmitting(true);
    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = createClientIdempotencyKey();
    }

    try {
      const result = await recordWalkInDonation(
        session.accessToken,
        scope.orgId,
        scope.centreId,
        {
          category: "blankets",
          receivedQty,
          acceptedQty,
          rejectedQty,
          donorNote: donorNote.trim() || undefined,
          rejectionReason:
            rejectedQty > 0 ? rejectionReason.trim() || undefined : undefined
        },
        idempotencyKeyRef.current
      );
      setReceipt(result);
    } catch (e: unknown) {
      setSubmitError(
        e instanceof Error
          ? e.message
          : "Unable to record walk-in blanket intake."
      );
    } finally {
      setSubmitting(false);
    }
  }

  function resetFormForNext() {
    idempotencyKeyRef.current = null;
    setReceipt(null);
    setDonorNote("");
    setRejectionReason("");
    setSubmitError(null);
    setValidationError(null);
  }

  const qs =
    scope.orgId || scope.centreId
      ? `?${new URLSearchParams({
          ...(scope.orgId ? { orgId: scope.orgId } : {}),
          ...(scope.centreId ? { centreId: scope.centreId } : {})
        }).toString()}`
      : "";

  const nav = CentreSidebar({
    activeRoute: "walk-in",
    orgId: scope.orgId,
    centreId: scope.centreId
  });

  return (
    <DashboardShell sidebar={nav.sidebar} sidebarFooter={nav.footer}>
      <DashboardContent>
        <div className="flex flex-col gap-wb-xs">
          <p className="text-label-sm uppercase tracking-wider text-primary-blue">
            Collection Centre • Walk-in Intake
          </p>
          <h1 className="text-headline-lg-mobile lg:text-headline-lg text-light-on-surface">
            Record Walk-in Blanket Donation
          </h1>
        </div>

        <AlertBanner
          tone="warning"
          icon={ShieldAlert}
          title="No Uncontracted Donor PII & Mandatory Inspection"
        >
          Per WarmBridge security contracts, walk-in intake accepts optional
          non-PII notes only (do not enter donor names, phone numbers, or
          emails). Only accepted blankets increment available inventory.
        </AlertBanner>

        {session.status === "loading" ? (
          <Card padding="feature" className="flex items-center gap-wb-md">
            <Loader2
              size={ICON_SIZES.header}
              className="animate-spin text-primary-blue"
              aria-hidden="true"
            />
            <span className="text-body-md text-light-on-surface-muted">
              Verifying centre manager permissions...
            </span>
          </Card>
        ) : !scope.isCentreManager || !scope.centreId ? (
          <AlertBanner
            tone="error"
            icon={ShieldAlert}
            title="Assigned Centre Manager Role Required"
          >
            Only an active <strong>CENTRE_MANAGER</strong> assigned to a
            specific collection centre can record walk-in intake.
          </AlertBanner>
        ) : (
          <DashboardPanelGrid className="lg:grid-cols-12 items-start">
            <Card padding="feature" className="lg:col-span-7">
              {submitError ? (
                <AlertBanner
                  tone="error"
                  icon={AlertCircle}
                  title="Walk-in Recording Failed"
                  className="mb-wb-lg"
                >
                  {submitError}
                </AlertBanner>
              ) : null}

              {receipt ? (
                <div className="flex flex-col gap-wb-lg">
                  <AlertBanner
                    tone="success"
                    icon={CheckCircle2}
                    title="Walk-in Receipt & Inspection Recorded"
                  >
                    Reference{" "}
                    <strong className="text-numeric">
                      {receipt.donation.donationId}
                    </strong>{" "}
                    logged ({receipt.donation.acceptedQty} accepted,{" "}
                    {receipt.donation.rejectedQty} rejected). Centre Available:{" "}
                    <strong className="text-numeric">
                      {receipt.balance.available} blankets
                    </strong>
                    .
                  </AlertBanner>

                  <div className="flex flex-wrap gap-wb-sm">
                    <Button
                      type="button"
                      variant="default"
                      onClick={resetFormForNext}
                    >
                      Record Another Walk-in
                    </Button>
                    <Link
                      href={`/centre/inventory${qs}`}
                      className={buttonVariants({
                        variant: "outline",
                        size: "default"
                      })}
                    >
                      View Inventory Ledger
                    </Link>
                  </div>
                </div>
              ) : (
                <form
                  onSubmit={(e) => void handleSubmit(e)}
                  className="flex flex-col gap-wb-lg"
                  noValidate
                >
                  <FormField>
                    <FormLabel htmlFor="walkin-cat">Category (MVP)</FormLabel>
                    <Input
                      id="walkin-cat"
                      type="text"
                      value="Blankets (blankets)"
                      readOnly
                      className="bg-light-surface-subtle text-light-on-surface-muted"
                    />
                  </FormField>

                  <div className="grid grid-cols-1 gap-wb-base sm:grid-cols-3">
                    <FormField>
                      <FormLabel htmlFor="walkin-rec">Received Qty</FormLabel>
                      <Input
                        id="walkin-rec"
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
                      <FormLabel htmlFor="walkin-acc">Accepted Qty</FormLabel>
                      <Input
                        id="walkin-acc"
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
                      <FormLabel htmlFor="walkin-rej">Rejected Qty</FormLabel>
                      <Input
                        id="walkin-rej"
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
                      <FormLabel htmlFor="walkin-rej-reason">
                        Rejection Reason (Optional)
                      </FormLabel>
                      <Input
                        id="walkin-rej-reason"
                        type="text"
                        maxLength={240}
                        value={rejectionReason}
                        onChange={(e) => {
                          setRejectionReason(e.target.value);
                          idempotencyKeyRef.current = null;
                        }}
                        placeholder="e.g., Damp fabric or torn stitching"
                      />
                    </FormField>
                  ) : null}

                  <FormField>
                    <FormLabel htmlFor="walkin-note">
                      Non-PII Donor / Packaging Note (Optional)
                    </FormLabel>
                    <Input
                      id="walkin-note"
                      type="text"
                      maxLength={240}
                      value={donorNote}
                      onChange={(e) => {
                        setDonorNote(e.target.value);
                        idempotencyKeyRef.current = null;
                      }}
                      placeholder="e.g., Two sealed cartons dropped at gate B"
                    />
                  </FormField>

                  {validationError ? (
                    <FormError>{validationError}</FormError>
                  ) : null}

                  <div className="flex flex-wrap justify-end gap-wb-sm border-t border-light-border pt-wb-base">
                    <Link
                      href={`/centre${qs}`}
                      className={buttonVariants({
                        variant: "outline",
                        size: "default"
                      })}
                    >
                      Cancel
                    </Link>
                    <Button
                      type="submit"
                      disabled={submitting}
                      className="gap-wb-sm"
                    >
                      {submitting ? (
                        <Loader2
                          size={ICON_SIZES.ui}
                          className="animate-spin"
                          aria-hidden="true"
                        />
                      ) : (
                        <UserPlus size={ICON_SIZES.ui} aria-hidden="true" />
                      )}
                      <span>
                        {submitting
                          ? "Recording Receipt..."
                          : "Record Walk-in Receipt"}
                      </span>
                    </Button>
                  </div>
                </form>
              )}
            </Card>

            <Card
              padding="standard"
              className="flex flex-col gap-wb-md lg:col-span-5"
            >
              <h2 className="text-title-lg text-light-on-surface">
                Stock Accounting Preview
              </h2>
              <div className="flex flex-col gap-wb-sm rounded-md border border-light-border bg-light-surface-subtle p-wb-base text-body-sm">
                <div className="flex justify-between">
                  <span className="text-light-on-surface-muted">Received</span>
                  <span className="font-semibold text-numeric">
                    {Number(receivedQtyRaw) || 0} blankets
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="font-semibold text-success">
                    Enters Available Stock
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
              <p className="text-body-sm text-light-on-surface-muted">
                Invariant preserved:{" "}
                <span className="text-numeric">
                  acceptedTotal = available + reserved + inTransit + delivered +
                  writtenOff
                </span>
                .
              </p>
            </Card>
          </DashboardPanelGrid>
        )}
      </DashboardContent>
    </DashboardShell>
  );
}

export default function CentreWalkInPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-light-surface-subtle text-body-sm text-light-on-surface-muted">
          Loading walk-in intake...
        </div>
      }
    >
      <CentreWalkInContent />
    </React.Suspense>
  );
}
