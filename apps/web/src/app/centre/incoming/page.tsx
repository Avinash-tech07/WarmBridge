"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  Inbox,
  Info,
  Loader2,
  Search,
  ShieldAlert
} from "lucide-react";
import { useAuthenticatedSession } from "@/components/auth/session-header";
import {
  CentreSidebar,
  DonationStatusPill
} from "@/components/donations/role-sidebars";
import { useCentreMembershipScope } from "@/components/donations/use-centre-scope";
import { DashboardShell } from "@/components/layout/app-shell";
import { DashboardContent } from "@/components/layout/containers";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  fetchCentreDonations,
  type DonationRecord,
  type DonationStatus
} from "@/lib/donations-api";

function CentreIncomingContent() {
  const session = useAuthenticatedSession();
  const scope = useCentreMembershipScope(session);

  const [statusFilter, setStatusFilter] = React.useState<"" | DonationStatus>(
    "PLEDGED"
  );
  const [searchTerm, setSearchTerm] = React.useState("");
  const [items, setItems] = React.useState<DonationRecord[]>([]);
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

    void fetchCentreDonations(session.accessToken, scope.orgId, {
      centreId: scope.centreId || undefined,
      status: statusFilter || undefined,
      limit: 50
    }).then(
      (res) => {
        if (!active) return;
        setItems(res.items);
        setError(null);
        setLoaded(true);
      },
      (err: unknown) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load incoming donations."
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
    scope.centreId,
    statusFilter
  ]);

  const filteredItems = React.useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.donationId.toLowerCase().includes(q) ||
        (item.centreName ?? "").toLowerCase().includes(q) ||
        (item.donorNote ?? "").toLowerCase().includes(q)
    );
  }, [items, searchTerm]);

  const qs =
    scope.orgId || scope.centreId
      ? `?${new URLSearchParams({
          ...(scope.orgId ? { orgId: scope.orgId } : {}),
          ...(scope.centreId ? { centreId: scope.centreId } : {})
        }).toString()}`
      : "";

  const loading = session.status === "authenticated" && scope.authorized && !loaded;
  const nav = CentreSidebar({
    activeRoute: "incoming",
    orgId: scope.orgId,
    centreId: scope.centreId
  });

  return (
    <DashboardShell sidebar={nav.sidebar} sidebarFooter={nav.footer}>
      <DashboardContent>
        <div className="flex flex-col justify-between gap-wb-md md:flex-row md:items-end">
          <div className="flex flex-col gap-wb-xs">
            <p className="text-label-sm uppercase tracking-wider text-primary-blue">
              Collection Centre • Intake Queue
            </p>
            <h1 className="text-headline-lg-mobile lg:text-headline-lg text-light-on-surface">
              Incoming Pledges &amp; Intake History
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-wb-sm">
            <div className="relative">
              <Search
                size={ICON_SIZES.ui}
                className="pointer-events-none absolute top-1/2 left-wb-md -translate-y-1/2 text-light-on-surface-muted"
                aria-hidden="true"
              />
              <Input
                type="search"
                variant="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search donation reference..."
                aria-label="Search donation reference"
              />
            </div>

            <select
              aria-label="Filter incoming status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as "" | DonationStatus);
                setLoaded(false);
              }}
              className="rounded-default border border-light-border bg-light-surface px-wb-md py-wb-sm text-body-sm text-light-on-surface"
            >
              <option value="PLEDGED">Pending Inspection (Pledged)</option>
              <option value="">All Centre Donations</option>
              <option value="ACCEPTED">Accepted</option>
              <option value="PARTIALLY_ACCEPTED">Partially Accepted</option>
              <option value="REJECTED">Rejected</option>
              <option value="CLOSED">Cancelled</option>
            </select>
          </div>
        </div>

        <AlertBanner tone="warning" icon={Info} title="Combined Inspection Rule">
          Physical pledge receipt and inspection are committed together
          atomically. Blankets enter <strong>available</strong> stock only when
          accepted at inspection.
        </AlertBanner>

        {session.status === "loading" || loading ? (
          <Card padding="feature" className="flex items-center gap-wb-md">
            <Loader2
              size={ICON_SIZES.header}
              className="animate-spin text-primary-blue"
              aria-hidden="true"
            />
            <span className="text-body-md text-light-on-surface-muted">
              Loading incoming centre pledges...
            </span>
          </Card>
        ) : !scope.authorized ? (
          <AlertBanner
            tone="warning"
            icon={ShieldAlert}
            title="Authorization Required"
          >
            Active collection centre permission is required.
          </AlertBanner>
        ) : error ? (
          <AlertBanner tone="error" icon={AlertCircle} title="Load Error">
            {error}
          </AlertBanner>
        ) : filteredItems.length === 0 ? (
          <Card
            padding="feature"
            className="flex flex-col items-center gap-wb-sm text-center"
          >
            <Inbox
              size={ICON_SIZES.empty}
              className="text-light-on-surface-muted"
              aria-hidden="true"
            />
            <h2 className="text-title-lg text-light-on-surface">
              No matching intake records
            </h2>
            <p className="text-body-sm text-light-on-surface-muted">
              Walk-in donors without a pledge ID can be logged directly from Walk-in
              Intake.
            </p>
            {scope.isCentreManager ? (
              <Link
                href={`/centre/walk-in${qs}`}
                className={buttonVariants({
                  variant: "default",
                  size: "action"
                })}
              >
                Record Walk-in Donation
              </Link>
            ) : null}
          </Card>
        ) : (
          <Card padding="none" className="overflow-hidden">
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-light-border bg-light-surface-subtle">
                    <th className="px-wb-lg py-wb-md text-label-sm text-light-on-surface-muted">
                      Donation ID
                    </th>
                    <th className="px-wb-lg py-wb-md text-label-sm text-light-on-surface-muted">
                      Source
                    </th>
                    <th className="px-wb-lg py-wb-md text-label-sm text-light-on-surface-muted">
                      Blankets
                    </th>
                    <th className="px-wb-lg py-wb-md text-label-sm text-light-on-surface-muted">
                      Status
                    </th>
                    <th className="px-wb-lg py-wb-md text-right text-label-sm text-light-on-surface-muted">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-border">
                  {filteredItems.map((item) => (
                    <tr key={item.donationId}>
                      <td className="px-wb-lg py-wb-md text-label-md text-numeric text-primary-blue">
                        {item.donationId.slice(0, 8).toUpperCase()}
                      </td>
                      <td className="px-wb-lg py-wb-md text-body-sm text-light-on-surface">
                        {item.source === "WALK_IN" ? "Walk-in" : "Online Pledge"}
                      </td>
                      <td className="px-wb-lg py-wb-md text-body-sm text-numeric">
                        {item.status === "PLEDGED"
                          ? `${item.pledgedQty} pledged`
                          : `${item.receivedQty ?? item.pledgedQty} received (${item.acceptedQty ?? 0} acc / ${item.rejectedQty ?? 0} rej)`}
                      </td>
                      <td className="px-wb-lg py-wb-md">
                        <DonationStatusPill status={item.status} />
                      </td>
                      <td className="px-wb-lg py-wb-md text-right">
                        {item.status === "PLEDGED" && scope.isCentreManager ? (
                          <Link
                            href={`/centre/inspect/${encodeURIComponent(item.donationId)}${qs}`}
                            className={buttonVariants({
                              variant: "default",
                              size: "compact"
                            })}
                          >
                            Inspect &amp; Receive
                          </Link>
                        ) : (
                          <span className="text-body-sm text-light-on-surface-muted">
                            {item.status === "PLEDGED"
                              ? "Centre Manager only"
                              : "Finalized"}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-col divide-y divide-light-border md:hidden">
              {filteredItems.map((item) => (
                <div
                  key={item.donationId}
                  className="flex flex-col gap-wb-sm p-wb-base"
                >
                  <div className="flex items-center justify-between gap-wb-sm">
                    <span className="text-label-md text-numeric text-primary-blue">
                      {item.donationId.slice(0, 8).toUpperCase()}
                    </span>
                    <DonationStatusPill status={item.status} />
                  </div>
                  <p className="text-body-sm text-numeric text-light-on-surface">
                    {item.source === "WALK_IN" ? "Walk-in" : "Online Pledge"} •{" "}
                    {item.status === "PLEDGED"
                      ? `${item.pledgedQty} pledged`
                      : `${item.acceptedQty ?? 0} accepted / ${item.rejectedQty ?? 0} rejected`}
                  </p>
                  {item.status === "PLEDGED" && scope.isCentreManager ? (
                    <Link
                      href={`/centre/inspect/${encodeURIComponent(item.donationId)}${qs}`}
                      className={buttonVariants({
                        variant: "default",
                        size: "action"
                      })}
                    >
                      Inspect &amp; Receive
                    </Link>
                  ) : null}
                </div>
              ))}
            </div>
          </Card>
        )}
      </DashboardContent>
    </DashboardShell>
  );
}

export default function CentreIncomingPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-light-surface-subtle text-body-sm text-light-on-surface-muted">
          Loading incoming queue...
        </div>
      }
    >
      <CentreIncomingContent />
    </React.Suspense>
  );
}
