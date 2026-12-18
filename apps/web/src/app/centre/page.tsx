"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Inbox,
  Loader2,
  ShieldAlert,
  UserPlus,
  Warehouse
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
  DashboardPanelGrid,
  MetricCardGrid
} from "@/components/layout/containers";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { MetricCard } from "@/components/shared/metric-card";
import { StatusPill } from "@/components/shared/status-pill";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  fetchCentreDonations,
  fetchInventoryBalances,
  type DonationRecord,
  type InventoryBalanceRecord
} from "@/lib/donations-api";
import { cn } from "@/lib/utils";

function CentreDashboardContent() {
  const session = useAuthenticatedSession();
  const scope = useCentreMembershipScope(session);

  const [donations, setDonations] = React.useState<DonationRecord[]>([]);
  const [balances, setBalances] = React.useState<InventoryBalanceRecord[]>([]);
  const [loaded, setLoaded] = React.useState(false);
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
    const token = session.accessToken;

    void Promise.all([
      fetchCentreDonations(token, scope.orgId, {
        centreId: scope.centreId || undefined,
        limit: 50
      }),
      fetchInventoryBalances(token, scope.orgId, scope.centreId || undefined)
    ]).then(
      ([donRes, balRes]) => {
        if (!active) return;
        setDonations(donRes.items);
        setBalances(balRes);
        setError(null);
        setLoaded(true);
      },
      (err: unknown) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load collection centre overview."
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
    scope.centreId
  ]);

  const loading = session.status === "authenticated" && scope.authorized && !loaded;
  const nav = CentreSidebar({
    activeRoute: "overview",
    orgId: scope.orgId,
    centreId: scope.centreId
  });

  const qs =
    scope.orgId || scope.centreId
      ? `?${new URLSearchParams({
          ...(scope.orgId ? { orgId: scope.orgId } : {}),
          ...(scope.centreId ? { centreId: scope.centreId } : {})
        }).toString()}`
      : "";

  const pendingPledges = donations.filter((d) => d.status === "PLEDGED");
  const inspectedReceipts = donations.filter(
    (d) =>
      d.status === "ACCEPTED" ||
      d.status === "PARTIALLY_ACCEPTED" ||
      d.status === "REJECTED"
  );
  const totalAvailable = balances.reduce((s, b) => s + b.available, 0);
  const totalReserved = balances.reduce((s, b) => s + b.reserved, 0);
  const totalInTransit = balances.reduce((s, b) => s + b.inTransit, 0);
  const totalAccepted = balances.reduce((s, b) => s + b.acceptedTotal, 0);

  return (
    <DashboardShell
      sidebar={nav.sidebar}
      sidebarFooter={nav.footer}
      headerRight={
        <div className="flex items-center gap-wb-sm">
          <StatusPill
            tone="primary"
            icon={Warehouse}
            label={
              balances[0]?.centreName ||
              scope.centreId ||
              "Collection Centre Scope"
            }
          />
          <StatusPill tone="neutral" label={scope.roleLabel} />
        </div>
      }
    >
      <DashboardContent>
        {session.status === "loading" || loading ? (
          <Card padding="feature" className="flex items-center gap-wb-md">
            <Loader2
              size={ICON_SIZES.header}
              className="animate-spin text-primary-blue"
              aria-hidden="true"
            />
            <span className="text-body-md text-light-on-surface-muted">
              Loading collection centre operations...
            </span>
          </Card>
        ) : !scope.authorized ? (
          <AlertBanner
            tone="warning"
            icon={ShieldAlert}
            title="Collection Centre Permission Required"
          >
            <p>
              You need an active <strong>CENTRE_MANAGER</strong> (or read-only{" "}
              <strong>NGO_ADMIN</strong>) membership to view collection centre
              operations.
            </p>
            <Link
              href="/workspaces"
              className={cn(
                buttonVariants({ variant: "outline", size: "action" }),
                "mt-wb-sm"
              )}
            >
              Return to Workspaces
            </Link>
          </AlertBanner>
        ) : (
          <>
            <Card
              padding="feature"
              className="flex flex-col justify-between gap-wb-lg lg:flex-row lg:items-center"
            >
              <div className="flex flex-col gap-wb-xs">
                <span className="text-label-sm uppercase tracking-wider text-primary-blue">
                  Collection Centre Workspace • Blankets Ledger
                </span>
                <h1 className="text-headline-lg-mobile lg:text-headline-lg text-light-on-surface">
                  {balances[0]?.centreName ||
                    "Collection Centre Overview"}
                </h1>
                <p className="text-body-md text-light-on-surface-muted">
                  Receive incoming blanket pledges, record anonymous/walk-in
                  drop-offs, and reconcile accepted vs. rejected counts into
                  available inventory.
                </p>
              </div>
              <div className="flex flex-wrap gap-wb-sm">
                <Link
                  href={`/centre/incoming${qs}`}
                  className={cn(
                    buttonVariants({ variant: "default", size: "action" }),
                    "gap-wb-xs"
                  )}
                >
                  <Inbox size={ICON_SIZES.ui} aria-hidden="true" />
                  <span>Incoming Pledges</span>
                </Link>
                {scope.isCentreManager ? (
                  <Link
                    href={`/centre/walk-in${qs}`}
                    className={cn(
                      buttonVariants({ variant: "secondary", size: "action" }),
                      "gap-wb-xs"
                    )}
                  >
                    <UserPlus size={ICON_SIZES.ui} aria-hidden="true" />
                    <span>Walk-in Intake</span>
                  </Link>
                ) : null}
                <Link
                  href={`/centre/inventory${qs}`}
                  className={cn(
                    buttonVariants({ variant: "outline", size: "action" }),
                    "gap-wb-xs"
                  )}
                >
                  <Boxes size={ICON_SIZES.ui} aria-hidden="true" />
                  <span>Inventory Ledger</span>
                </Link>
              </div>
            </Card>

            {error ? (
              <AlertBanner
                tone="error"
                icon={AlertCircle}
                title="Centre Data Unavailable"
              >
                {error}
              </AlertBanner>
            ) : null}

            <MetricCardGrid className="grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
              <MetricCard
                label="Pending Pledges"
                value={pendingPledges.length}
                icon={Clock}
                tone="amber"
              />
              <MetricCard
                label="Available Blankets"
                value={totalAvailable}
                icon={Boxes}
                tone="primary"
              />
              <MetricCard
                label="Reserved Stock"
                value={totalReserved}
                icon={ClipboardCheck}
                tone="info"
              />
              <MetricCard
                label="In Transit"
                value={totalInTransit}
                icon={Warehouse}
                tone="berry"
              />
              <MetricCard
                label="Accepted Total"
                value={totalAccepted}
                icon={CheckCircle2}
                tone="success"
              />
            </MetricCardGrid>

            <DashboardPanelGrid className="lg:grid-cols-2">
              <Card padding="none" className="overflow-hidden">
                <div className="flex items-center justify-between border-b border-light-border px-wb-lg py-wb-md">
                  <h2 className="text-title-md text-light-on-surface">
                    Incoming Pledges Awaiting Drop-Off
                  </h2>
                  <Link
                    href={`/centre/incoming${qs}`}
                    className="text-label-sm text-primary-blue hover:underline"
                  >
                    View Queue
                  </Link>
                </div>

                {pendingPledges.length === 0 ? (
                  <p className="p-wb-lg text-body-sm text-light-on-surface-muted">
                    No pending pledges currently awaiting drop-off.
                  </p>
                ) : (
                  <div className="divide-y divide-light-border">
                    {pendingPledges.slice(0, 5).map((item) => (
                      <div
                        key={item.donationId}
                        className="flex items-center justify-between gap-wb-sm px-wb-lg py-wb-md"
                      >
                        <div>
                          <p className="text-label-md text-numeric text-light-on-surface">
                            {item.donationId.slice(0, 8).toUpperCase()} •{" "}
                            {item.pledgedQty} blankets
                          </p>
                          <p className="text-body-sm text-light-on-surface-muted">
                            {item.centreName || item.centreId}
                          </p>
                        </div>
                        {scope.isCentreManager ? (
                          <Link
                            href={`/centre/inspect/${encodeURIComponent(item.donationId)}${qs}`}
                            className={buttonVariants({
                              variant: "secondary",
                              size: "compact"
                            })}
                          >
                            Inspect &amp; Receive
                          </Link>
                        ) : (
                          <DonationStatusPill status={item.status} />
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card padding="none" className="overflow-hidden">
                <div className="flex items-center justify-between border-b border-light-border px-wb-lg py-wb-md">
                  <h2 className="text-title-md text-light-on-surface">
                    Recent Inspected Receipts
                  </h2>
                  <Link
                    href={`/centre/inventory${qs}`}
                    className="text-label-sm text-primary-blue hover:underline"
                  >
                    Movements
                  </Link>
                </div>

                {inspectedReceipts.length === 0 ? (
                  <p className="p-wb-lg text-body-sm text-light-on-surface-muted">
                    No inspected receipts logged yet.
                  </p>
                ) : (
                  <div className="divide-y divide-light-border">
                    {inspectedReceipts.slice(0, 5).map((item) => (
                      <div
                        key={item.donationId}
                        className="flex items-center justify-between gap-wb-sm px-wb-lg py-wb-md"
                      >
                        <div>
                          <p className="text-label-md text-numeric text-light-on-surface">
                            {item.source === "WALK_IN" ? "Walk-in" : "Pledge"} •{" "}
                            {item.acceptedQty ?? 0} accepted /{" "}
                            {item.rejectedQty ?? 0} rejected
                          </p>
                          <p className="text-body-sm text-light-on-surface-muted">
                            {item.donationId.slice(0, 8).toUpperCase()}
                            {item.donorNote ? ` • ${item.donorNote}` : ""}
                          </p>
                        </div>
                        <DonationStatusPill status={item.status} />
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </DashboardPanelGrid>
          </>
        )}
      </DashboardContent>
    </DashboardShell>
  );
}

export default function CentreDashboardPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-light-surface-subtle text-body-sm text-light-on-surface-muted">
          Loading collection centre dashboard...
        </div>
      }
    >
      <CentreDashboardContent />
    </React.Suspense>
  );
}
