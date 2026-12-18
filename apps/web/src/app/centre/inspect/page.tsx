"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, ClipboardCheck, Loader2, ShieldAlert } from "lucide-react";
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
import { fetchCentreDonations, type DonationRecord } from "@/lib/donations-api";

function CentreInspectIndexContent() {
  const session = useAuthenticatedSession();
  const scope = useCentreMembershipScope(session);

  const [pledges, setPledges] = React.useState<DonationRecord[]>([]);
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
      status: "PLEDGED",
      limit: 50
    }).then(
      (res) => {
        if (!active) return;
        setPledges(res.items);
        setError(null);
        setLoaded(true);
      },
      (err: unknown) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load pledges pending inspection."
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

  const qs =
    scope.orgId || scope.centreId
      ? `?${new URLSearchParams({
          ...(scope.orgId ? { orgId: scope.orgId } : {}),
          ...(scope.centreId ? { centreId: scope.centreId } : {})
        }).toString()}`
      : "";

  const loading = session.status === "authenticated" && scope.authorized && !loaded;
  const nav = CentreSidebar({
    activeRoute: "inspect",
    orgId: scope.orgId,
    centreId: scope.centreId
  });

  return (
    <DashboardShell sidebar={nav.sidebar} sidebarFooter={nav.footer}>
      <DashboardContent>
        <div className="flex flex-col gap-wb-xs">
          <p className="text-label-sm uppercase tracking-wider text-primary-blue">
            Collection Centre • Inspection Queue
          </p>
          <h1 className="text-headline-lg-mobile lg:text-headline-lg text-light-on-surface">
            Select a Pledge to Inspect &amp; Receive
          </h1>
        </div>

        {session.status === "loading" || loading ? (
          <Card padding="feature" className="flex items-center gap-wb-md">
            <Loader2
              size={ICON_SIZES.header}
              className="animate-spin text-primary-blue"
              aria-hidden="true"
            />
            <span className="text-body-md text-light-on-surface-muted">
              Loading pledges awaiting inspection...
            </span>
          </Card>
        ) : !scope.isCentreManager || !scope.centreId ? (
          <AlertBanner
            tone="warning"
            icon={ShieldAlert}
            title="Assigned Centre Manager Required"
          >
            Only an active <strong>CENTRE_MANAGER</strong> assigned to this
            collection centre may perform inspections.
          </AlertBanner>
        ) : error ? (
          <AlertBanner tone="error" icon={AlertCircle} title="Load Error">
            {error}
          </AlertBanner>
        ) : pledges.length === 0 ? (
          <Card
            padding="feature"
            className="flex flex-col items-center gap-wb-sm text-center"
          >
            <ClipboardCheck
              size={ICON_SIZES.empty}
              className="text-light-on-surface-muted"
              aria-hidden="true"
            />
            <h2 className="text-title-lg text-light-on-surface">
              No pledges pending inspection
            </h2>
            <p className="text-body-sm text-light-on-surface-muted">
              All pledged drop-offs for this centre have already been inspected,
              or new walk-ins can be logged directly.
            </p>
            <Link
              href={`/centre/walk-in${qs}`}
              className={buttonVariants({ variant: "default", size: "action" })}
            >
              Record Walk-in Donation
            </Link>
          </Card>
        ) : (
          <Card padding="none" className="divide-y divide-light-border">
            {pledges.map((item) => (
              <div
                key={item.donationId}
                className="flex flex-col justify-between gap-wb-md p-wb-lg sm:flex-row sm:items-center"
              >
                <div className="flex flex-col gap-wb-xs">
                  <div className="flex flex-wrap items-center gap-wb-sm">
                    <span className="text-label-md text-numeric text-primary-blue">
                      {item.donationId.slice(0, 8).toUpperCase()}
                    </span>
                    <DonationStatusPill status={item.status} />
                  </div>
                  <p className="text-body-sm text-numeric text-light-on-surface">
                    Pledged: {item.pledgedQty} blankets • Submitted{" "}
                    {new Date(item.createdAt).toLocaleString()}
                  </p>
                </div>
                <Link
                  href={`/centre/inspect/${encodeURIComponent(item.donationId)}${qs}`}
                  className={buttonVariants({
                    variant: "default",
                    size: "action"
                  })}
                >
                  Open Inspection Form
                </Link>
              </div>
            ))}
          </Card>
        )}
      </DashboardContent>
    </DashboardShell>
  );
}

export default function CentreInspectIndexPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-light-surface-subtle text-body-sm text-light-on-surface-muted">
          Loading inspection queue...
        </div>
      }
    >
      <CentreInspectIndexContent />
    </React.Suspense>
  );
}
