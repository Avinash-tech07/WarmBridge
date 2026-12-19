"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  Info,
  Loader2,
  ShieldAlert,
  Truck,
  XCircle
} from "lucide-react";
import { useAuthenticatedSession } from "@/components/auth/session-header";
import { NgoAdminSidebar } from "@/components/allocations/role-sidebars";
import { useNgoAdminScope } from "@/components/allocations/use-org-scope";
import { DashboardShell } from "@/components/layout/app-shell";
import {
  DashboardContent,
  MetricCardGrid
} from "@/components/layout/containers";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { MetricCard } from "@/components/shared/metric-card";
import { StatusPill } from "@/components/shared/status-pill";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  fetchInventoryBalances,
  fetchInventoryMovements,
  isAccountingInvariantValid,
  type InventoryBalanceRecord,
  type InventoryMovementRecord
} from "@/lib/donations-api";
import {
  listOrganisationCentres,
  type CentreSummary
} from "@/lib/onboarding-api";

function NgoInventoryContent() {
  const session = useAuthenticatedSession();
  const scope = useNgoAdminScope(session);

  const [selectedCentreId, setSelectedCentreId] = React.useState("");
  const [centres, setCentres] = React.useState<CentreSummary[]>([]);
  const [balances, setBalances] = React.useState<InventoryBalanceRecord[]>([]);
  const [movements, setMovements] = React.useState<InventoryMovementRecord[]>(
    []
  );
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
      listOrganisationCentres(token, scope.orgId),
      fetchInventoryBalances(token, scope.orgId, selectedCentreId || undefined),
      fetchInventoryMovements(token, scope.orgId, {
        centreId: selectedCentreId || undefined,
        limit: 50
      })
    ]).then(
      ([cList, bList, mRes]) => {
        if (!active) return;
        setCentres(cList);
        setBalances(bList);
        setMovements(mRes.items);
        setError(null);
        setLoaded(true);
      },
      (err: unknown) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load NGO blanket inventory."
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
    selectedCentreId
  ]);

  const loading =
    session.status === "authenticated" && scope.authorized && !loaded;
  const nav = NgoAdminSidebar({
    activeRoute: "inventory",
    orgId: scope.orgId
  });

  const totals = balances.reduce(
    (acc, b) => ({
      acceptedTotal: acc.acceptedTotal + b.acceptedTotal,
      available: acc.available + b.available,
      reserved: acc.reserved + b.reserved,
      inTransit: acc.inTransit + b.inTransit,
      delivered: acc.delivered + b.delivered,
      writtenOff: acc.writtenOff + b.writtenOff
    }),
    {
      acceptedTotal: 0,
      available: 0,
      reserved: 0,
      inTransit: 0,
      delivered: 0,
      writtenOff: 0
    }
  );
  const invariantOk = balances.every(isAccountingInvariantValid);

  return (
    <DashboardShell
      sidebar={nav.sidebar}
      sidebarFooter={nav.footer}
      headerRight={
        <StatusPill
          tone={invariantOk ? "success" : "urgent"}
          label={
            invariantOk ? "Accounting Invariant Verified" : "Ledger Mismatch"
          }
        />
      }
    >
      <DashboardContent>
        <div className="flex flex-col justify-between gap-wb-md sm:flex-row sm:items-end">
          <div className="flex flex-col gap-wb-xs">
            <p className="text-label-sm uppercase tracking-wider text-primary-blue">
              NGO Admin • Physical Stock Ledger
            </p>
            <h1 className="text-headline-lg-mobile lg:text-headline-lg text-light-on-surface">
              Organisation Blanket Inventory
            </h1>
          </div>

          <select
            aria-label="Filter inventory by collection centre"
            value={selectedCentreId}
            onChange={(e) => {
              setSelectedCentreId(e.target.value);
              setLoaded(false);
            }}
            className="rounded-default border border-light-border bg-light-surface px-wb-md py-wb-sm text-body-sm text-light-on-surface"
          >
            <option value="">All Collection Centres</option>
            {centres.map((c) => (
              <option key={c.centreId} value={c.centreId}>
                {c.name} ({c.city})
              </option>
            ))}
          </select>
        </div>

        <AlertBanner tone="warning" icon={Info} title="Audit Rule">
          Pledged or rejected blankets are never included in available stock.
          Balances change strictly through collection-centre inspection, shelter
          allocations, pre-handover releases, handovers, and OTP deliveries.
        </AlertBanner>

        {session.status === "loading" || loading ? (
          <Card padding="feature" className="flex items-center gap-wb-md">
            <Loader2
              size={ICON_SIZES.header}
              className="animate-spin text-primary-blue"
              aria-hidden="true"
            />
            <span className="text-body-md text-light-on-surface-muted">
              Loading organisation inventory...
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
        ) : error ? (
          <AlertBanner tone="error" icon={AlertCircle} title="Load Error">
            {error}
          </AlertBanner>
        ) : (
          <>
            <MetricCardGrid className="grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
              <MetricCard
                label="Accepted Total"
                value={totals.acceptedTotal}
                icon={CheckCircle2}
                tone="success"
              />
              <MetricCard
                label="Available"
                value={totals.available}
                icon={Boxes}
                tone="primary"
              />
              <MetricCard
                label="Reserved"
                value={totals.reserved}
                icon={ClipboardCheck}
                tone="amber"
              />
              <MetricCard
                label="In Transit"
                value={totals.inTransit}
                icon={Truck}
                tone="info"
              />
              <MetricCard
                label="Delivered"
                value={totals.delivered}
                icon={CheckCircle2}
                tone="success"
              />
              <MetricCard
                label="Written Off"
                value={totals.writtenOff}
                icon={XCircle}
                tone="urgent"
              />
            </MetricCardGrid>

            <Card padding="none" className="overflow-hidden">
              <div className="flex items-center justify-between border-b border-light-border px-wb-lg py-wb-md">
                <h2 className="text-title-lg text-light-on-surface">
                  Movement Audit History
                </h2>
                <span className="text-body-sm text-light-on-surface-muted">
                  Blankets only
                </span>
              </div>
              {movements.length === 0 ? (
                <p className="p-wb-lg text-body-sm text-light-on-surface-muted">
                  No stock movements recorded for this selection yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="border-b border-light-border bg-light-surface-subtle">
                        <th className="px-wb-lg py-wb-md text-label-sm text-light-on-surface-muted">
                          Movement ID
                        </th>
                        <th className="px-wb-lg py-wb-md text-label-sm text-light-on-surface-muted">
                          Type
                        </th>
                        <th className="px-wb-lg py-wb-md text-label-sm text-light-on-surface-muted">
                          Quantity
                        </th>
                        <th className="px-wb-lg py-wb-md text-label-sm text-light-on-surface-muted">
                          Reference &amp; Centre
                        </th>
                        <th className="px-wb-lg py-wb-md text-right text-label-sm text-light-on-surface-muted">
                          Timestamp
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-light-border">
                      {movements.map((m) => (
                        <tr key={m.movementId}>
                          <td className="px-wb-lg py-wb-md text-label-md text-numeric text-primary-blue">
                            {m.movementId.slice(0, 8).toUpperCase()}
                          </td>
                          <td className="px-wb-lg py-wb-md">
                            <StatusPill
                              tone={
                                m.movementType === "RESERVE"
                                  ? "amber"
                                  : m.movementType === "RELEASE"
                                    ? "primary"
                                    : "success"
                              }
                              label={m.movementType}
                            />
                          </td>
                          <td className="px-wb-lg py-wb-md text-label-md text-numeric">
                            {m.quantity} blankets
                          </td>
                          <td className="px-wb-lg py-wb-md text-body-sm text-light-on-surface-muted">
                            {m.linkedEntityId.slice(0, 8).toUpperCase()} •{" "}
                            {m.centreId}
                            {m.note ? ` (${m.note})` : ""}
                          </td>
                          <td className="px-wb-lg py-wb-md text-right text-body-sm text-numeric text-light-on-surface-muted">
                            {new Date(m.timestamp).toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </>
        )}
      </DashboardContent>
    </DashboardShell>
  );
}

export default function NgoInventoryPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-light-surface-subtle text-body-sm text-light-on-surface-muted">
          Loading NGO inventory...
        </div>
      }
    >
      <NgoInventoryContent />
    </React.Suspense>
  );
}
