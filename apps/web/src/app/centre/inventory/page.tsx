"use client";

import * as React from "react";
import {
  AlertCircle,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  ShieldAlert,
  Truck,
  XCircle
} from "lucide-react";
import { useAuthenticatedSession } from "@/components/auth/session-header";
import { CentreSidebar } from "@/components/donations/role-sidebars";
import { useCentreMembershipScope } from "@/components/donations/use-centre-scope";
import { DashboardShell } from "@/components/layout/app-shell";
import {
  DashboardContent,
  MetricCardGrid
} from "@/components/layout/containers";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { MetricCard } from "@/components/shared/metric-card";
import { StatusPill } from "@/components/shared/status-pill";
import { Card } from "@/components/ui/card";
import {
  fetchInventoryBalances,
  fetchInventoryMovements,
  isAccountingInvariantValid,
  type InventoryBalanceRecord,
  type InventoryMovementRecord
} from "@/lib/donations-api";

function CentreInventoryContent() {
  const session = useAuthenticatedSession();
  const scope = useCentreMembershipScope(session);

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

    void Promise.all([
      fetchInventoryBalances(
        session.accessToken,
        scope.orgId,
        scope.centreId || undefined
      ),
      fetchInventoryMovements(session.accessToken, scope.orgId, {
        centreId: scope.centreId || undefined,
        limit: 50
      })
    ]).then(
      ([balRes, movRes]) => {
        if (!active) return;
        setBalances(balRes);
        setMovements(movRes.items);
        setError(null);
        setLoaded(true);
      },
      (err: unknown) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load inventory ledger."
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
    activeRoute: "inventory",
    orgId: scope.orgId,
    centreId: scope.centreId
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
            invariantOk ? "Ledger Invariant Verified" : "Ledger Check Warning"
          }
        />
      }
    >
      <DashboardContent>
        <div className="flex flex-col justify-between gap-wb-sm sm:flex-row sm:items-end">
          <div className="flex flex-col gap-wb-xs">
            <p className="text-label-sm uppercase tracking-wider text-primary-blue">
              Collection Centre • Read-Only Stock Ledger
            </p>
            <h1 className="text-headline-lg-mobile lg:text-headline-lg text-light-on-surface">
              {balances[0]?.centreName || "Centre Blanket Inventory"}
            </h1>
          </div>
          <span className="text-body-sm text-numeric text-light-on-surface-muted">
            acceptedTotal ({totals.acceptedTotal}) = available + reserved +
            inTransit + delivered + writtenOff
          </span>
        </div>

        {session.status === "loading" || loading ? (
          <Card padding="feature" className="flex items-center gap-wb-md">
            <Loader2
              size={ICON_SIZES.header}
              className="animate-spin text-primary-blue"
              aria-hidden="true"
            />
            <span className="text-body-md text-light-on-surface-muted">
              Loading stock balances &amp; movements...
            </span>
          </Card>
        ) : !scope.authorized ? (
          <AlertBanner
            tone="warning"
            icon={ShieldAlert}
            title="Permission Required"
          >
            Active <strong>CENTRE_MANAGER</strong> or <strong>NGO_ADMIN</strong>{" "}
            membership is required to inspect inventory balances.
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
                  Inventory Movement Audit Log
                </h2>
                <span className="text-body-sm text-light-on-surface-muted">
                  Category: blankets
                </span>
              </div>

              {movements.length === 0 ? (
                <p className="p-wb-lg text-body-sm text-light-on-surface-muted">
                  No accepted stock movements recorded yet for this scope.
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
                          Linked Donation / Task
                        </th>
                        <th className="px-wb-lg py-wb-md text-right text-label-sm text-light-on-surface-muted">
                          Timestamp
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-light-border">
                      {movements.map((mov) => (
                        <tr key={mov.movementId}>
                          <td className="px-wb-lg py-wb-md text-label-md text-numeric text-primary-blue">
                            {mov.movementId.slice(0, 8).toUpperCase()}
                          </td>
                          <td className="px-wb-lg py-wb-md">
                            <StatusPill tone="success" label={mov.movementType} />
                          </td>
                          <td className="px-wb-lg py-wb-md text-label-md text-numeric text-success">
                            +{mov.quantity} blankets
                          </td>
                          <td className="px-wb-lg py-wb-md text-body-sm text-light-on-surface-muted">
                            {mov.linkedEntityId.slice(0, 8).toUpperCase()}
                            {mov.note ? ` • ${mov.note}` : ""}
                          </td>
                          <td className="px-wb-lg py-wb-md text-right text-body-sm text-numeric text-light-on-surface-muted">
                            {new Date(mov.timestamp).toLocaleString()}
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

export default function CentreInventoryPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-light-surface-subtle text-body-sm text-light-on-surface-muted">
          Loading inventory ledger...
        </div>
      }
    >
      <CentreInventoryContent />
    </React.Suspense>
  );
}
