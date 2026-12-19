"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  FlaskConical,
  IndianRupee,
  Loader2,
  RefreshCw,
  ShieldAlert
} from "lucide-react";
import { NgoAdminSidebar } from "@/components/allocations/role-sidebars";
import { useNgoAdminScope } from "@/components/allocations/use-org-scope";
import { useAuthenticatedSession } from "@/components/auth/session-header";
import { DashboardShell } from "@/components/layout/app-shell";
import { DashboardContent, MetricCardGrid } from "@/components/layout/containers";
import { PaymentStatusPill } from "@/components/platform/super-admin-sidebar";
import { AlertBanner } from "@/components/shared/alert-banner";
import { EmptyState } from "@/components/shared/empty-state";
import { ICON_SIZES } from "@/components/shared/icon";
import { MetricCard } from "@/components/shared/metric-card";
import { StatusPill } from "@/components/shared/status-pill";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  fetchAnalyticsOverview,
  fetchOrganisationPayments,
  formatInrFromPaise,
  type OrganisationAnalyticsOverview,
  type PaymentRecord
} from "@/lib/platform-api";

function NgoLedgerContent() {
  const session = useAuthenticatedSession();
  const scope = useNgoAdminScope(session);

  const [payments, setPayments] = React.useState<PaymentRecord[]>([]);
  const [analytics, setAnalytics] =
    React.useState<OrganisationAnalyticsOverview | null>(null);
  const [loaded, setLoaded] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const loadLedger = React.useCallback((token: string, orgId: string) => {
    return Promise.all([
      fetchOrganisationPayments(token, orgId, { limit: 100 }),
      fetchAnalyticsOverview(token, orgId)
    ]).then(
      ([payRes, analyticsRes]) => {
        setPayments(payRes.items);
        setAnalytics(analyticsRes);
        setError(null);
        setLoaded(true);
      },
      (err: unknown) => {
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load financial donation ledger."
        );
        setLoaded(true);
      }
    );
  }, []);

  React.useEffect(() => {
    if (
      session.status !== "authenticated" ||
      !session.accessToken ||
      !scope.authorized
    ) {
      return;
    }
    void loadLedger(session.accessToken, scope.orgId);
  }, [session.status, session.accessToken, scope.authorized, scope.orgId, loadLedger]);

  const nav = NgoAdminSidebar({ activeRoute: "ledger", orgId: scope.orgId });
  const loading =
    session.status === "authenticated" && scope.authorized && !loaded;

  const pCounts = analytics?.counts.payments;

  return (
    <DashboardShell
      sidebar={nav.sidebar}
      sidebarFooter={nav.footer}
      headerRight={
        <div className="flex items-center gap-wb-sm">
          <StatusPill tone="amber" icon={FlaskConical} label="Razorpay Test Mode" />
          {session.accessToken && scope.authorized ? (
            <Button
              type="button"
              variant="outline"
              size="compact"
              onClick={() => void loadLedger(session.accessToken!, scope.orgId)}
              className="gap-wb-xs"
            >
              <RefreshCw size={ICON_SIZES.badge} aria-hidden="true" />
              <span>Refresh</span>
            </Button>
          ) : null}
        </div>
      }
    >
      <DashboardContent>
        <div>
          <span className="text-label-sm uppercase tracking-wider text-deep-berry">
            Razorpay Test Mode Ledger • {scope.orgId || "—"}
          </span>
          <h1 className="text-headline-lg-mobile lg:text-headline-lg text-light-on-surface">
            Financial Donation Ledger
          </h1>
        </div>

        <AlertBanner
          tone="warning"
          icon={FlaskConical}
          title="Razorpay Test Mode — No real funds transferred"
        >
          Financial donations are recorded separately from physical blanket
          inventory and never modify blanket counts.
        </AlertBanner>

        {session.status === "loading" || loading ? (
          <Card padding="feature" className="flex items-center gap-wb-md">
            <Loader2
              size={ICON_SIZES.header}
              className="animate-spin text-primary-blue"
              aria-hidden="true"
            />
            <span className="text-body-md text-light-on-surface-muted">
              Loading organisation financial ledger...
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
            title="Active NGO Admin Membership Required"
          >
            <p>
              Only an active NGO Administrator may access the organisation
              financial ledger.
            </p>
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
            <MetricCardGrid className="grid-cols-1 md:grid-cols-3">
              <MetricCard
                label="Successful Test Donations"
                value={formatInrFromPaise(pCounts?.succeededPaise ?? 0)}
                hint={`${pCounts?.succeededCount ?? 0} verified transaction(s)`}
                tone="success"
              />
              <MetricCard
                label="Pending / Authorized"
                value={formatInrFromPaise(pCounts?.pendingPaise ?? 0)}
                hint={`${pCounts?.pendingCount ?? 0} awaiting capture/verify`}
                tone="amber"
              />
              <MetricCard
                label="Failed Test Attempts"
                value={formatInrFromPaise(pCounts?.failedPaise ?? 0)}
                hint={`${pCounts?.failedCount ?? 0} failed in Test Mode`}
                tone="primary"
              />
            </MetricCardGrid>

            {payments.length === 0 ? (
              <Card padding="feature">
                <EmptyState
                  icon={IndianRupee}
                  title="No Test-Mode financial donations yet"
                  description="When donors complete a Razorpay Test Mode contribution attributed to your NGO, ledger entries appear here."
                />
              </Card>
            ) : (
              <Card padding="none" className="overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="border-b border-light-border bg-light-surface-subtle text-label-sm text-light-on-surface-muted">
                        <th className="px-wb-lg py-wb-md">Transaction Ref</th>
                        <th className="px-wb-lg py-wb-md">Order ID</th>
                        <th className="px-wb-lg py-wb-md">Amount (INR)</th>
                        <th className="px-wb-lg py-wb-md">Status</th>
                        <th className="px-wb-lg py-wb-md text-right">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-light-border text-body-sm">
                      {payments.map((pay) => (
                        <tr key={pay.paymentId}>
                          <td className="px-wb-lg py-wb-md text-label-md text-numeric">
                            {pay.providerPaymentId ?? pay.paymentId}
                          </td>
                          <td className="px-wb-lg py-wb-md font-mono text-body-sm text-light-on-surface-muted">
                            {pay.providerOrderId}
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
              </Card>
            )}
          </>
        )}
      </DashboardContent>
    </DashboardShell>
  );
}

export default function NgoFinancialLedgerPage() {
  return (
    <React.Suspense fallback={<div className="min-h-screen bg-light-surface-subtle" />}>
      <NgoLedgerContent />
    </React.Suspense>
  );
}
