"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  Loader2,
  Package,
  PackagePlus
} from "lucide-react";
import { useAuthenticatedSession } from "@/components/auth/session-header";
import { DonorOnlyRouteGuard } from "@/components/auth/donor-only-gate";
import {
  DonationStatusPill,
  DonorSidebar
} from "@/components/donations/role-sidebars";
import { DashboardShell } from "@/components/layout/app-shell";
import { DashboardContent } from "@/components/layout/containers";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  cancelBlanketPledge,
  fetchMyDonations,
  type DonationRecord,
  type DonationStatus
} from "@/lib/donations-api";
import { PaymentStatusPill } from "@/components/platform/super-admin-sidebar";
import {
  fetchMyPayments,
  formatInrFromPaise,
  type PaymentRecord
} from "@/lib/platform-api";
import { resolveEffectiveAccountCapabilities } from "@/lib/effective-role";
import { cn } from "@/lib/utils";

const STATUS_FILTER_OPTIONS: Array<{
  label: string;
  value: "" | DonationStatus;
}> = [
  { label: "All Statuses", value: "" },
  { label: "Pledged (Awaiting Drop-off)", value: "PLEDGED" },
  { label: "Accepted into Stock", value: "ACCEPTED" },
  { label: "Partially Accepted", value: "PARTIALLY_ACCEPTED" },
  { label: "Rejected at Inspection", value: "REJECTED" },
  { label: "Cancelled", value: "CLOSED" }
];

export default function DonorDonationsHistoryPage() {
  const session = useAuthenticatedSession();
  const caps = resolveEffectiveAccountCapabilities(session.memberships);
  const [statusFilter, setStatusFilter] = React.useState<"" | DonationStatus>(
    ""
  );
  const [items, setItems] = React.useState<DonationRecord[]>([]);
  const [payments, setPayments] = React.useState<PaymentRecord[]>([]);
  const [nextCursor, setNextCursor] = React.useState<string | null>(null);
  const [loaded, setLoaded] = React.useState(false);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [cancellingId, setCancellingId] = React.useState<string | null>(null);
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

    void Promise.all([
      fetchMyDonations(token, {
        status: statusFilter || undefined,
        limit: 20
      }),
      fetchMyPayments(token, { limit: 20 })
    ]).then(
      ([res, payRes]) => {
        if (!active) return;
        setItems(res.items);
        setPayments(payRes.items);
        setNextCursor(res.nextCursor);
        setError(null);
        setLoaded(true);
      },
      (err: unknown) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Unable to fetch your donation history."
        );
        setLoaded(true);
      }
    );

    return () => {
      active = false;
    };
  }, [session.status, session.accessToken, statusFilter, caps.hasSpecializedRole]);

  async function handleFilterChange(next: "" | DonationStatus) {
    setStatusFilter(next);
    if (!session.accessToken) return;
    setLoaded(false);
  }

  async function handleLoadMore() {
    if (!session.accessToken || !nextCursor) return;
    setLoadingMore(true);
    try {
      const page = await fetchMyDonations(session.accessToken, {
        status: statusFilter || undefined,
        limit: 20,
        cursor: nextCursor
      });
      setItems((prev) => [...prev, ...page.items]);
      setNextCursor(page.nextCursor);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Unable to load additional rows."
      );
    } finally {
      setLoadingMore(false);
    }
  }

  async function handleCancel(donationId: string) {
    if (!session.accessToken) return;
    setCancellingId(donationId);
    setError(null);
    try {
      const updated = await cancelBlanketPledge(
        session.accessToken,
        donationId,
        "Cancelled by donor before drop-off"
      );
      setItems((prev) =>
        prev.map((d) => (d.donationId === donationId ? updated : d))
      );
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Unable to cancel blanket pledge."
      );
    } finally {
      setCancellingId(null);
    }
  }

  const loading = session.status === "authenticated" && !loaded;
  const nav = DonorSidebar({ activeRoute: "history" });

  if (session.status !== "authenticated" || caps.hasSpecializedRole) {
    return (
      <DonorOnlyRouteGuard
        session={session}
        actionTitle="Personal Donation History Restricted"
        actionDescription="Personal donation history and pledge cancellation belong exclusively to Donor accounts."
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
          href="/donor/pledge"
          className={cn(
            buttonVariants({ variant: "default", size: "action" }),
            "gap-wb-xs"
          )}
        >
          <PackagePlus size={ICON_SIZES.ui} aria-hidden="true" />
          <span>New Blanket Pledge</span>
        </Link>
      }
    >
      <DashboardContent>
        <div className="flex flex-col justify-between gap-wb-md sm:flex-row sm:items-end">
          <div className="flex flex-col gap-wb-xs">
            <p className="text-label-sm uppercase tracking-wider text-primary-blue">
              Donor Workspace • My Pledges
            </p>
            <h1 className="text-headline-lg-mobile lg:text-headline-lg text-light-on-surface">
              Physical Donation History
            </h1>
          </div>

          <div className="flex items-center gap-wb-sm">
            <label htmlFor="donor-status-filter" className="sr-only">
              Filter pledges by status
            </label>
            <select
              id="donor-status-filter"
              value={statusFilter}
              onChange={(e) =>
                void handleFilterChange(e.target.value as "" | DonationStatus)
              }
              className="rounded-default border border-light-border bg-light-surface px-wb-md py-wb-sm text-body-sm text-light-on-surface"
            >
              {STATUS_FILTER_OPTIONS.map((opt) => (
                <option key={opt.label} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {error ? (
          <AlertBanner tone="error" icon={AlertCircle} title="Request Error">
            {error}
          </AlertBanner>
        ) : null}

        {loading ? (
          <Card padding="feature" className="flex items-center gap-wb-md">
            <Loader2
              size={ICON_SIZES.header}
              className="animate-spin text-primary-blue"
              aria-hidden="true"
            />
            <span className="text-body-md text-light-on-surface-muted">
              Loading your blanket pledges...
            </span>
          </Card>
        ) : items.length === 0 ? (
          <Card
            padding="feature"
            className="flex flex-col items-center gap-wb-sm text-center"
          >
            <Package
              size={ICON_SIZES.empty}
              className="text-light-on-surface-muted"
              aria-hidden="true"
            />
            <h2 className="text-title-lg text-light-on-surface">
              No matching blanket pledges
            </h2>
            <p className="text-body-sm text-light-on-surface-muted">
              Try clearing the status filter or submit a new blanket pledge to
              an approved collection centre.
            </p>
            <Link
              href="/donor/pledge"
              className={buttonVariants({ variant: "default", size: "action" })}
            >
              Donate Blankets
            </Link>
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
                      NGO &amp; Collection Centre
                    </th>
                    <th className="px-wb-lg py-wb-md text-label-sm text-light-on-surface-muted">
                      Pledged
                    </th>
                    <th className="px-wb-lg py-wb-md text-label-sm text-light-on-surface-muted">
                      Inspection Outcome
                    </th>
                    <th className="px-wb-lg py-wb-md text-label-sm text-light-on-surface-muted">
                      Status
                    </th>
                    <th className="px-wb-lg py-wb-md text-right text-label-sm text-light-on-surface-muted">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-border">
                  {items.map((item) => (
                    <tr key={item.donationId}>
                      <td className="px-wb-lg py-wb-md text-label-md text-numeric text-primary-blue">
                        {item.donationId.slice(0, 8).toUpperCase()}
                      </td>
                      <td className="px-wb-lg py-wb-md text-body-sm text-light-on-surface">
                        {item.organisationName || item.organisationId} •{" "}
                        {item.centreName || item.centreId}
                      </td>
                      <td className="px-wb-lg py-wb-md text-body-sm text-numeric">
                        {item.pledgedQty} blankets
                      </td>
                      <td className="px-wb-lg py-wb-md text-body-sm text-numeric text-light-on-surface-muted">
                        {typeof item.acceptedQty === "number"
                          ? `${item.acceptedQty} accepted / ${item.rejectedQty ?? 0} rejected`
                          : "Pending inspection"}
                      </td>
                      <td className="px-wb-lg py-wb-md">
                        <DonationStatusPill status={item.status} />
                      </td>
                      <td className="px-wb-lg py-wb-md text-right">
                        <div className="inline-flex items-center gap-wb-sm">
                          {item.status === "PLEDGED" ? (
                            <Button
                              type="button"
                              variant="destructive-outline"
                              size="compact"
                              disabled={cancellingId === item.donationId}
                              onClick={() => void handleCancel(item.donationId)}
                            >
                              Cancel
                            </Button>
                          ) : null}
                          <Link
                            href={`/donor/donations/${encodeURIComponent(item.donationId)}`}
                            className={buttonVariants({
                              variant: "outline",
                              size: "compact"
                            })}
                          >
                            View Details
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-col divide-y divide-light-border md:hidden">
              {items.map((item) => (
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
                  <p className="text-body-sm text-light-on-surface">
                    {item.organisationName || item.organisationId} •{" "}
                    {item.centreName || item.centreId}
                  </p>
                  <p className="text-body-sm text-numeric text-light-on-surface-muted">
                    Pledged: {item.pledgedQty} blankets
                    {typeof item.acceptedQty === "number"
                      ? ` • ${item.acceptedQty} accepted / ${item.rejectedQty ?? 0} rejected`
                      : ""}
                  </p>
                  <div className="flex flex-wrap gap-wb-sm pt-wb-xs">
                    <Link
                      href={`/donor/donations/${encodeURIComponent(item.donationId)}`}
                      className={buttonVariants({
                        variant: "outline",
                        size: "compact"
                      })}
                    >
                      View Details
                    </Link>
                    {item.status === "PLEDGED" ? (
                      <Button
                        type="button"
                        variant="destructive-outline"
                        size="compact"
                        disabled={cancellingId === item.donationId}
                        onClick={() => void handleCancel(item.donationId)}
                      >
                        Cancel Pledge
                      </Button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>

            {nextCursor ? (
              <div className="border-t border-light-border p-wb-base text-center">
                <Button
                  type="button"
                  variant="outline"
                  size="action"
                  disabled={loadingMore}
                  onClick={() => void handleLoadMore()}
                >
                  {loadingMore ? "Loading..." : "Load More Pledges"}
                </Button>
              </div>
            ) : null}
          </Card>
        )}

        <Card padding="none" className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-wb-sm border-b border-light-border px-wb-lg py-wb-md">
            <div>
              <h2 className="font-heading text-title-md text-light-on-surface">
                Financial Donations (Razorpay Test Mode)
              </h2>
              <p className="text-body-sm text-light-on-surface-muted">
                Separate financial ledger — does not alter physical blanket stock.
              </p>
            </div>
            <Link
              href="/donor/donate-money"
              className={buttonVariants({ variant: "outline", size: "compact" })}
            >
              Make Test Contribution
            </Link>
          </div>
          {payments.length === 0 ? (
            <p className="p-wb-lg text-body-sm text-light-on-surface-muted">
              No Razorpay Test Mode contributions recorded yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-light-border bg-light-surface-subtle text-label-sm text-light-on-surface-muted">
                    <th className="px-wb-lg py-wb-md">Order ID</th>
                    <th className="px-wb-lg py-wb-md">NGO</th>
                    <th className="px-wb-lg py-wb-md">Amount</th>
                    <th className="px-wb-lg py-wb-md">Status</th>
                    <th className="px-wb-lg py-wb-md text-right">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-border text-body-sm">
                  {payments.map((pay) => (
                    <tr key={pay.paymentId}>
                      <td className="px-wb-lg py-wb-md font-mono text-light-on-surface">
                        {pay.providerOrderId}
                      </td>
                      <td className="px-wb-lg py-wb-md">
                        {pay.organisationName || pay.organisationId}
                      </td>
                      <td className="px-wb-lg py-wb-md text-label-md text-numeric">
                        {formatInrFromPaise(pay.amount)}
                      </td>
                      <td className="px-wb-lg py-wb-md">
                        <PaymentStatusPill status={pay.paymentStatus} />
                      </td>
                      <td className="px-wb-lg py-wb-md text-right text-light-on-surface-muted text-numeric">
                        {new Date(pay.createdAt).toLocaleDateString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </DashboardContent>
    </DashboardShell>
  );
}
