"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  Loader2,
  ShieldAlert
} from "lucide-react";
import { useAuthenticatedSession } from "@/components/auth/session-header";
import { DonorOnlyRouteGuard } from "@/components/auth/donor-only-gate";
import {
  DonationStatusPill,
  DonorSidebar
} from "@/components/donations/role-sidebars";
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
  cancelBlanketPledge,
  fetchDonationDetail,
  type DonationRecord
} from "@/lib/donations-api";
import { resolveEffectiveAccountCapabilities } from "@/lib/effective-role";

function DonorDonationDetailContent() {
  const params = useParams<{ donationId: string }>();
  const donationId = params?.donationId ?? "";
  const session = useAuthenticatedSession();
  const caps = resolveEffectiveAccountCapabilities(session.memberships);

  const [donation, setDonation] = React.useState<DonationRecord | null>(null);
  const [loaded, setLoaded] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [cancelling, setCancelling] = React.useState(false);

  React.useEffect(() => {
    if (
      session.status !== "authenticated" ||
      !session.accessToken ||
      !donationId ||
      caps.hasSpecializedRole
    ) {
      return;
    }
    let active = true;
    const token = session.accessToken;

    void fetchDonationDetail(token, donationId).then(
      (record) => {
        if (!active) return;
        setDonation(record);
        setError(null);
        setLoaded(true);
      },
      (err: unknown) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load blanket pledge details."
        );
        setLoaded(true);
      }
    );

    return () => {
      active = false;
    };
  }, [session.status, session.accessToken, donationId, caps.hasSpecializedRole]);

  async function handleCancel() {
    if (!session.accessToken || !donation) return;
    setCancelling(true);
    setError(null);
    try {
      const updated = await cancelBlanketPledge(
        session.accessToken,
        donation.donationId,
        "Cancelled by donor before physical receipt"
      );
      setDonation(updated);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Unable to cancel blanket pledge."
      );
    } finally {
      setCancelling(false);
    }
  }

  const loading = session.status === "authenticated" && !loaded;
  const nav = DonorSidebar({ activeRoute: "history" });

  if (session.status !== "authenticated" || caps.hasSpecializedRole) {
    return (
      <DonorOnlyRouteGuard
        session={session}
        actionTitle="Personal Donation Detail Restricted"
        actionDescription="Personal pledge details and cancellation are restricted to Donor accounts."
      >
        {null}
      </DonorOnlyRouteGuard>
    );
  }

  return (
    <DashboardShell
      sidebar={nav.sidebar}
      sidebarFooter={nav.footer}
      headerRight={
        donation ? <DonationStatusPill status={donation.status} /> : null
      }
    >
      <DashboardContent>
        <div className="flex items-center justify-between gap-wb-md">
          <Link
            href="/donor/donations"
            className="inline-flex items-center gap-wb-xs text-label-md text-primary-blue hover:underline"
          >
            <ArrowLeft size={ICON_SIZES.ui} aria-hidden="true" />
            <span>Back to My Donations</span>
          </Link>
        </div>

        {loading ? (
          <Card padding="feature" className="flex items-center gap-wb-md">
            <Loader2
              size={ICON_SIZES.header}
              className="animate-spin text-primary-blue"
              aria-hidden="true"
            />
            <span className="text-body-md text-light-on-surface-muted">
              Loading pledge tracking details...
            </span>
          </Card>
        ) : error ? (
          <AlertBanner
            tone="error"
            icon={AlertCircle}
            title="Unable to Load Donation"
          >
            {error}
          </AlertBanner>
        ) : !donation ? (
          <AlertBanner tone="warning" icon={ShieldAlert} title="Not Found">
            No matching blanket pledge was found for your account.
          </AlertBanner>
        ) : (
          <>
            <DashboardPanelGrid className="lg:grid-cols-12">
              <Card
                padding="standard"
                className="flex flex-col gap-wb-md lg:col-span-5"
              >
                <div className="flex items-center justify-between gap-wb-sm">
                  <h1 className="text-title-lg text-light-on-surface">
                    Donation Details
                  </h1>
                  <DonationStatusPill status={donation.status} />
                </div>

                <dl className="flex flex-col gap-wb-sm border-t border-light-border pt-wb-sm text-body-sm">
                  <div className="flex justify-between gap-wb-sm">
                    <dt className="text-light-on-surface-muted">Reference</dt>
                    <dd className="text-label-md text-numeric text-primary-blue">
                      {donation.donationId}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-wb-sm">
                    <dt className="text-light-on-surface-muted">NGO</dt>
                    <dd className="text-label-md text-light-on-surface">
                      {donation.organisationName || donation.organisationId}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-wb-sm">
                    <dt className="text-light-on-surface-muted">
                      Collection Centre
                    </dt>
                    <dd className="text-label-md text-light-on-surface">
                      {donation.centreName || donation.centreId}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-wb-sm">
                    <dt className="text-light-on-surface-muted">Category</dt>
                    <dd className="text-label-md capitalize text-light-on-surface">
                      {donation.category}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-wb-sm">
                    <dt className="text-light-on-surface-muted">Submitted</dt>
                    <dd className="text-numeric text-light-on-surface">
                      {new Date(donation.createdAt).toLocaleString()}
                    </dd>
                  </div>
                </dl>

                {donation.status === "PLEDGED" ? (
                  <Button
                    type="button"
                    variant="destructive-outline"
                    size="action"
                    disabled={cancelling}
                    onClick={() => void handleCancel()}
                  >
                    {cancelling ? "Cancelling..." : "Cancel Pledge Before Drop-off"}
                  </Button>
                ) : null}
              </Card>

              <Card
                padding="standard"
                className="flex flex-col gap-wb-md lg:col-span-7"
              >
                <h2 className="text-title-lg text-light-on-surface">
                  Quantity Inspection Summary
                </h2>
                <div className="grid grid-cols-2 gap-wb-md sm:grid-cols-4">
                  <div className="rounded-md border border-light-border bg-light-surface-subtle p-wb-base">
                    <p className="text-label-sm text-light-on-surface-muted">
                      Pledged
                    </p>
                    <p className="text-headline-md text-numeric text-light-on-surface">
                      {donation.pledgedQty}
                    </p>
                  </div>
                  <div className="rounded-md border border-light-border bg-light-surface-subtle p-wb-base">
                    <p className="text-label-sm text-light-on-surface-muted">
                      Received
                    </p>
                    <p className="text-headline-md text-numeric text-primary-blue">
                      {donation.receivedQty ?? "—"}
                    </p>
                  </div>
                  <div className="rounded-md border border-success bg-success-tint p-wb-base">
                    <p className="text-label-sm text-on-success-tint">
                      Accepted
                    </p>
                    <p className="text-headline-md text-numeric text-on-success-tint">
                      {donation.acceptedQty ?? "—"}
                    </p>
                  </div>
                  <div className="rounded-md border border-raspberry-pink bg-raspberry-tint p-wb-base">
                    <p className="text-label-sm text-on-raspberry-tint">
                      Rejected
                    </p>
                    <p className="text-headline-md text-numeric text-on-raspberry-tint">
                      {donation.rejectedQty ?? "—"}
                    </p>
                  </div>
                </div>

                {donation.rejectionReason ? (
                  <AlertBanner
                    tone="warning"
                    title="Inspection Rejection Note"
                  >
                    {donation.rejectionReason}
                  </AlertBanner>
                ) : null}

                {donation.inspectionNotes ? (
                  <p className="text-body-sm text-light-on-surface-muted">
                    <strong>Centre Notes:</strong> {donation.inspectionNotes}
                  </p>
                ) : (
                  <p className="text-body-sm text-light-on-surface-muted">
                    Available collection-centre inventory increases only with the
                    verified Accepted quantity recorded above.
                  </p>
                )}
              </Card>
            </DashboardPanelGrid>

            <Card padding="standard" className="flex flex-col gap-wb-md">
              <h2 className="text-title-lg text-light-on-surface">
                Custody Timeline
              </h2>
              <ol className="ml-wb-sm flex flex-col gap-wb-lg border-l-2 border-primary-blue pl-wb-lg">
                <li>
                  <div className="flex flex-wrap items-center justify-between gap-wb-sm">
                    <span className="text-title-md text-light-on-surface">
                      1. Pledge Submitted
                    </span>
                    <span className="text-label-sm text-numeric text-light-on-surface-muted">
                      {new Date(donation.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-body-sm text-light-on-surface-muted">
                    Donor pledged {donation.pledgedQty} blankets for drop-off
                    (zero stock added).
                  </p>
                </li>
                {donation.inspectedAt ? (
                  <li>
                    <div className="flex flex-wrap items-center justify-between gap-wb-sm">
                      <span className="text-title-md text-light-on-surface">
                        2. Received &amp; Inspected at Centre
                      </span>
                      <span className="text-label-sm text-numeric text-light-on-surface-muted">
                        {new Date(donation.inspectedAt).toLocaleString()}
                      </span>
                    </div>
                    <p className="text-body-sm text-light-on-surface-muted">
                      {donation.receivedQty} received: {donation.acceptedQty}{" "}
                      accepted into inventory, {donation.rejectedQty} rejected.
                    </p>
                  </li>
                ) : donation.cancelledAt ? (
                  <li>
                    <div className="flex flex-wrap items-center justify-between gap-wb-sm">
                      <span className="text-title-md text-light-on-surface">
                        2. Pledge Cancelled
                      </span>
                      <span className="text-label-sm text-numeric text-light-on-surface-muted">
                        {new Date(donation.cancelledAt).toLocaleString()}
                      </span>
                    </div>
                    <p className="text-body-sm text-light-on-surface-muted">
                      Closed before physical drop-off. Zero stock changed.
                    </p>
                  </li>
                ) : (
                  <li>
                    <span className="text-title-md text-light-on-surface-muted">
                      2. Awaiting Physical Drop-off &amp; Inspection
                    </span>
                  </li>
                )}
              </ol>
            </Card>
          </>
        )}

        <div className="flex justify-end">
          <Link
            href="/donor/pledge"
            className={buttonVariants({ variant: "default", size: "action" })}
          >
            Create Another Pledge
          </Link>
        </div>
      </DashboardContent>
    </DashboardShell>
  );
}

export default function DonorDonationDetailPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-light-surface-subtle text-body-sm text-light-on-surface-muted">
          Loading donation details...
        </div>
      }
    >
      <DonorDonationDetailContent />
    </React.Suspense>
  );
}
