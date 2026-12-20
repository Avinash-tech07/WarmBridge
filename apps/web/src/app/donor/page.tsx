"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Info,
  Loader2,
  Package,
  PackagePlus,
  XCircle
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
  MetricCardGrid
} from "@/components/layout/containers";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { MetricCard } from "@/components/shared/metric-card";
import { StatusPill } from "@/components/shared/status-pill";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { fetchMyDonations, type DonationRecord } from "@/lib/donations-api";
import { resolveEffectiveAccountCapabilities } from "@/lib/effective-role";
import { cn } from "@/lib/utils";

export default function DonorDashboardPage() {
  const session = useAuthenticatedSession();
  const caps = resolveEffectiveAccountCapabilities(session.memberships);
  const [donations, setDonations] = React.useState<DonationRecord[]>([]);
  const [loaded, setLoaded] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (
      session.status !== "authenticated" ||
      !session.accessToken ||
      caps.hasSpecializedRole
    ) {
      return;
    }
    let active = true;
    const token = session.accessToken;

    void fetchMyDonations(token, { limit: 50 }).then(
      (res) => {
        if (!active) return;
        setDonations(res.items);
        setError(null);
        setLoaded(true);
      },
      (err: unknown) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load your donation records."
        );
        setLoaded(true);
      }
    );

    return () => {
      active = false;
    };
  }, [session.status, session.accessToken, caps.hasSpecializedRole]);

  const loading = session.status === "authenticated" && !loaded;
  const nav = DonorSidebar({ activeRoute: "overview" });

  if (session.status !== "authenticated" || caps.hasSpecializedRole) {
    return (
      <DonorOnlyRouteGuard
        session={session}
        actionTitle="Personal Donor Workspace Restricted"
        actionDescription="Personal blanket pledges, financial donations, and donor dashboards are restricted to Donor accounts."
      >
        {null}
      </DonorOnlyRouteGuard>
    );
  }

  const totalPledges = donations.length;
  const activePledges = donations.filter((d) => d.status === "PLEDGED").length;
  const acceptedBlankets = donations.reduce(
    (sum, d) => sum + (d.acceptedQty ?? 0),
    0
  );
  const rejectedBlankets = donations.reduce(
    (sum, d) => sum + (d.rejectedQty ?? 0),
    0
  );

  return (
    <DashboardShell
      sidebar={nav.sidebar}
      sidebarFooter={nav.footer}
      headerRight={
        <div className="flex items-center gap-wb-md">
          <StatusPill tone="primary" label="Personal Donor Workspace" />
          <span className="hidden text-label-md text-light-on-surface sm:inline">
            {session.user?.name || session.user?.email || "Authenticated Donor"}
          </span>
        </div>
      }
    >
      <DashboardContent>
        {loading ? (
          <Card padding="feature" className="flex items-center gap-wb-md">
            <Loader2
              size={ICON_SIZES.header}
              className="animate-spin text-primary-blue"
              aria-hidden="true"
            />
            <span className="text-body-md text-light-on-surface-muted">
              Loading your Donor workspace...
            </span>
          </Card>
        ) : (
          <>
            <Card
              padding="feature"
              className="flex flex-col justify-between gap-wb-lg lg:flex-row lg:items-center"
            >
              <div className="flex max-w-2xl flex-col gap-wb-xs">
                <span className="text-label-sm uppercase tracking-wider text-primary-blue">
                  Donor Overview • Blankets Only (MVP)
                </span>
                <h1 className="text-headline-lg-mobile lg:text-headline-lg text-light-on-surface">
                  Welcome back, {session.user?.name || "Donor"}
                </h1>
                <p className="text-body-md text-light-on-surface-muted">
                  Pledge physical blankets to an approved collection centre and
                  follow inspection status. Financial Test Mode payments are
                  isolated in a separate ledger.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-wb-sm">
                <Link
                  href="/donor/pledge"
                  className={cn(
                    buttonVariants({ variant: "default", size: "default" }),
                    "gap-wb-sm"
                  )}
                >
                  <PackagePlus size={ICON_SIZES.ui} aria-hidden="true" />
                  <span>Donate Blankets</span>
                </Link>
                <Link
                  href="/donor/donate-money"
                  className={buttonVariants({
                    variant: "secondary",
                    size: "default"
                  })}
                >
                  Donate Money (Test)
                </Link>
                <Link
                  href="/donor/donations"
                  className={buttonVariants({
                    variant: "outline",
                    size: "default"
                  })}
                >
                  View All Pledges
                </Link>
              </div>
            </Card>

            <AlertBanner
              tone="info"
              icon={Info}
              title="Pledges Do Not Enter Inventory Until Inspected"
            >
              Creating a blanket pledge schedules drop-off only. Available NGO
              inventory increases only after a collection centre manager records
              physical receipt and accepts usable blankets.
            </AlertBanner>

            {error ? (
              <AlertBanner
                tone="error"
                icon={AlertCircle}
                title="Unable to Load Donation History"
              >
                {error}
              </AlertBanner>
            ) : null}

            <MetricCardGrid className="grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
              <MetricCard
                label="Physical Pledges"
                value={totalPledges}
                hint="Submitted to approved NGOs"
                icon={Package}
                tone="primary"
              />
              <MetricCard
                label="Accepted Blankets"
                value={acceptedBlankets}
                hint="Verified into centre inventory"
                icon={CheckCircle2}
                tone="success"
              />
              <MetricCard
                label="Awaiting Drop-off"
                value={activePledges}
                hint="Pledged batches pending inspection"
                icon={Clock}
                tone="amber"
              />
              <MetricCard
                label="Rejected Items"
                value={rejectedBlankets}
                hint="Logged separately, excluded from stock"
                icon={XCircle}
                tone="urgent"
              />
            </MetricCardGrid>

            <Card padding="none" className="overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-wb-sm border-b border-light-border px-wb-lg py-wb-base">
                <h2 className="text-title-lg text-light-on-surface">
                  Recent Blanket Pledges
                </h2>
                <Link
                  href="/donor/donations"
                  className="text-label-md text-primary-blue hover:underline"
                >
                  View Full History
                </Link>
              </div>

              {donations.length === 0 ? (
                <div className="flex flex-col items-center gap-wb-sm p-wb-2xl text-center">
                  <Package
                    size={ICON_SIZES.empty}
                    className="text-light-on-surface-muted"
                    aria-hidden="true"
                  />
                  <h3 className="text-title-md text-light-on-surface">
                    No blanket pledges yet
                  </h3>
                  <p className="max-w-md text-body-sm text-light-on-surface-muted">
                    Select an approved NGO collection centre to pledge winter
                    blankets for verified shelter delivery.
                  </p>
                  <Link
                    href="/donor/pledge"
                    className={cn(
                      buttonVariants({ variant: "default", size: "action" }),
                      "mt-wb-xs gap-wb-sm"
                    )}
                  >
                    <span>Create First Blanket Pledge</span>
                    <ArrowRight size={ICON_SIZES.ui} aria-hidden="true" />
                  </Link>
                </div>
              ) : (
                <div className="divide-y divide-light-border">
                  {donations.slice(0, 5).map((item) => (
                    <div
                      key={item.donationId}
                      className="flex flex-col justify-between gap-wb-md px-wb-lg py-wb-base sm:flex-row sm:items-center"
                    >
                      <div className="flex flex-col gap-wb-xs">
                        <div className="flex flex-wrap items-center gap-wb-sm">
                          <span className="text-label-md text-numeric text-primary-blue">
                            {item.donationId.slice(0, 8).toUpperCase()}
                          </span>
                          <DonationStatusPill status={item.status} />
                        </div>
                        <p className="text-body-sm text-light-on-surface">
                          {item.organisationName || item.organisationId} •{" "}
                          {item.centreName || item.centreId}
                        </p>
                        <p className="text-body-sm text-light-on-surface-muted text-numeric">
                          Pledged: {item.pledgedQty} blankets
                          {typeof item.acceptedQty === "number"
                            ? ` • Accepted: ${item.acceptedQty} / Rejected: ${item.rejectedQty ?? 0}`
                            : ""}
                        </p>
                      </div>
                      <Link
                        href={`/donor/donations/${encodeURIComponent(item.donationId)}`}
                        className={cn(
                          buttonVariants({ variant: "outline", size: "action" }),
                          "shrink-0"
                        )}
                      >
                        Track Details
                      </Link>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </>
        )}
      </DashboardContent>
    </DashboardShell>
  );
}
