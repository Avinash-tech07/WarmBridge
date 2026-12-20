"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertCircle, CheckCircle2, Info, Loader2 } from "lucide-react";
import { useAuthenticatedSession } from "@/components/auth/session-header";
import { DonorOnlyRouteGuard } from "@/components/auth/donor-only-gate";
import { DonorSidebar } from "@/components/donations/role-sidebars";
import { DashboardShell } from "@/components/layout/app-shell";
import { DashboardContent } from "@/components/layout/containers";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { StatusPill } from "@/components/shared/status-pill";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { fetchDonationDetail, type DonationRecord } from "@/lib/donations-api";
import { resolveEffectiveAccountCapabilities } from "@/lib/effective-role";

function DonorConfirmationContent() {
  const searchParams = useSearchParams();
  const donationId = searchParams.get("donationId")?.trim() ?? "";
  const session = useAuthenticatedSession();
  const caps = resolveEffectiveAccountCapabilities(session.memberships);

  const [donation, setDonation] = React.useState<DonationRecord | null>(null);
  const [loaded, setLoaded] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (
      !donationId ||
      session.status !== "authenticated" ||
      !session.accessToken ||
      caps.hasSpecializedRole
    ) {
      return;
    }
    let active = true;
    void fetchDonationDetail(session.accessToken, donationId).then(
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
            : "Unable to verify confirmation details."
        );
        setLoaded(true);
      }
    );

    return () => {
      active = false;
    };
  }, [donationId, session.status, session.accessToken, caps.hasSpecializedRole]);

  const nav = DonorSidebar({ activeRoute: "pledge" });

  if (session.status !== "authenticated" || caps.hasSpecializedRole) {
    return (
      <DonorOnlyRouteGuard
        session={session}
        actionTitle="Personal Donation Confirmation Restricted"
        actionDescription="Personal pledge confirmations are restricted to Donor accounts."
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
        <Link
          href="/donor"
          className="text-label-md text-primary-blue hover:underline"
        >
          Return to Dashboard
        </Link>
      }
    >
      <DashboardContent>
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-wb-lg">
          {!donationId ? (
            <AlertBanner
              tone="warning"
              icon={Info}
              title="No Pledge Reference Selected"
            >
              Submit a blanket pledge first or view your submitted pledges under
              My Donations.
            </AlertBanner>
          ) : !loaded ? (
            <Card padding="feature" className="flex items-center gap-wb-md">
              <Loader2
                size={ICON_SIZES.header}
                className="animate-spin text-primary-blue"
                aria-hidden="true"
              />
              <span className="text-body-md text-light-on-surface-muted">
                Confirming pledge record...
              </span>
            </Card>
          ) : error ? (
            <AlertBanner
              tone="error"
              icon={AlertCircle}
              title="Unable to Load Confirmation"
            >
              {error}
            </AlertBanner>
          ) : donation ? (
            <Card padding="feature" className="flex flex-col gap-wb-lg">
              <div className="flex items-center justify-between gap-wb-sm">
                <div className="flex size-12 items-center justify-center rounded-full bg-success-tint text-success">
                  <CheckCircle2
                    size={ICON_SIZES.feature}
                    aria-hidden="true"
                  />
                </div>
                <StatusPill tone="primary" label="Physical Pledge" />
              </div>

              <div>
                <h1 className="text-headline-lg-mobile lg:text-headline-md text-light-on-surface">
                  Blanket Pledge Confirmed
                </h1>
                <p className="mt-wb-xs text-body-sm text-light-on-surface-muted">
                  Reference ID:{" "}
                  <strong className="text-numeric text-primary-blue">
                    {donation.donationId}
                  </strong>
                </p>
              </div>

              <div className="flex flex-col gap-wb-xs rounded-md border border-light-border bg-light-surface-subtle p-wb-base text-body-sm">
                <div className="flex justify-between gap-wb-sm">
                  <span className="text-light-on-surface-muted">
                    Pledged Quantity
                  </span>
                  <span className="font-semibold text-numeric text-light-on-surface">
                    {donation.pledgedQty} blankets
                  </span>
                </div>
                <div className="flex justify-between gap-wb-sm">
                  <span className="text-light-on-surface-muted">NGO</span>
                  <span className="font-semibold text-light-on-surface">
                    {donation.organisationName || donation.organisationId}
                  </span>
                </div>
                <div className="flex justify-between gap-wb-sm">
                  <span className="text-light-on-surface-muted">
                    Collection Centre
                  </span>
                  <span className="font-semibold text-light-on-surface">
                    {donation.centreName || donation.centreId}
                  </span>
                </div>
              </div>

              <AlertBanner
                tone="info"
                icon={Info}
                title="Drop-off Instructions"
              >
                Bring your blankets to the selected collection centre and share
                your reference ID. Inventory increases only after physical
                inspection and acceptance.
              </AlertBanner>

              <div className="flex flex-col gap-wb-sm sm:flex-row">
                <Link
                  href={`/donor/donations/${encodeURIComponent(donation.donationId)}`}
                  className={buttonVariants({
                    variant: "default",
                    size: "default",
                    className: "flex-1"
                  })}
                >
                  View Donation Tracking
                </Link>
                <Link
                  href="/donor"
                  className={buttonVariants({
                    variant: "outline",
                    size: "default",
                    className: "flex-1"
                  })}
                >
                  Return to Donor Dashboard
                </Link>
              </div>
            </Card>
          ) : null}
        </div>
      </DashboardContent>
    </DashboardShell>
  );
}

export default function DonorConfirmationPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-light-surface-subtle text-body-sm text-light-on-surface-muted">
          Loading confirmation...
        </div>
      }
    >
      <DonorConfirmationContent />
    </React.Suspense>
  );
}
