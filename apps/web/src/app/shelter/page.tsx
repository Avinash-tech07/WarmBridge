"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Home,
  Loader2,
  Package,
  PlusCircle,
  ShieldAlert
} from "lucide-react";
import { useAuthenticatedSession } from "@/components/auth/session-header";
import {
  ShelterRequestStatusPill,
  ShelterSidebar
} from "@/components/allocations/role-sidebars";
import { useShelterMembershipScope } from "@/components/allocations/use-org-scope";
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
import {
  fetchShelterRequests,
  type ShelterRequestRecord
} from "@/lib/allocations-api";
import { cn } from "@/lib/utils";

function ShelterDashboardContent() {
  const session = useAuthenticatedSession();
  const scope = useShelterMembershipScope(session);

  const [requests, setRequests] = React.useState<ShelterRequestRecord[]>([]);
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

    void fetchShelterRequests(session.accessToken, scope.orgId, {
      shelterId: scope.shelterId || undefined,
      limit: 50
    }).then(
      (res) => {
        if (!active) return;
        setRequests(res.items);
        setError(null);
        setLoaded(true);
      },
      (err: unknown) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load shelter requests."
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
    scope.shelterId
  ]);

  const qs =
    scope.orgId || scope.shelterId
      ? `?${new URLSearchParams({
          ...(scope.orgId ? { orgId: scope.orgId } : {}),
          ...(scope.shelterId ? { shelterId: scope.shelterId } : {})
        }).toString()}`
      : "";

  const loading =
    session.status === "authenticated" && scope.authorized && !loaded;
  const nav = ShelterSidebar({
    activeRoute: "overview",
    orgId: scope.orgId,
    shelterId: scope.shelterId
  });

  const pendingCount = requests.filter((r) => r.status === "SUBMITTED").length;
  const activeApproved = requests.filter(
    (r) => r.status === "APPROVED" || r.status === "PARTIALLY_APPROVED"
  ).length;
  const totalAllocated = requests.reduce((s, r) => s + r.allocatedQty, 0);
  const totalFulfilled = requests.reduce((s, r) => s + r.fulfilledQty, 0);

  return (
    <DashboardShell
      sidebar={nav.sidebar}
      sidebarFooter={nav.footer}
      headerRight={
        <StatusPill
          tone="primary"
          icon={Home}
          label={
            requests[0]?.shelterName || scope.shelterId || "Shelter Scope"
          }
        />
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
              Loading shelter operations...
            </span>
          </Card>
        ) : !scope.authorized ? (
          <AlertBanner
            tone="warning"
            icon={ShieldAlert}
            title="Shelter Permission Required"
          >
            <p>
              You need an active <strong>SHELTER_MANAGER</strong> membership
              assigned to an approved NGO shelter to manage requests.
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
                  Shelter Workspace • Blankets Only (MVP)
                </span>
                <h1 className="text-headline-lg-mobile lg:text-headline-lg text-light-on-surface">
                  {requests[0]?.shelterName || "Shelter Dashboard"}
                </h1>
                <p className="text-body-md text-light-on-surface-muted">
                  Submit winter blanket requests for NGO review, track reserved
                  allocations, and monitor incoming delivery tasks.
                </p>
              </div>
              <div className="flex flex-wrap gap-wb-sm">
                {scope.isShelterManager ? (
                  <Link
                    href={`/shelter/request${qs}`}
                    className={cn(
                      buttonVariants({ variant: "default", size: "action" }),
                      "gap-wb-xs"
                    )}
                  >
                    <PlusCircle size={ICON_SIZES.ui} aria-hidden="true" />
                    <span>New Blanket Request</span>
                  </Link>
                ) : null}
                <Link
                  href={`/shelter/requests${qs}`}
                  className={buttonVariants({
                    variant: "outline",
                    size: "action"
                  })}
                >
                  Track Requests
                </Link>
              </div>
            </Card>

            {error ? (
              <AlertBanner tone="error" icon={AlertCircle} title="Load Error">
                {error}
              </AlertBanner>
            ) : null}

            <MetricCardGrid className="grid-cols-2 sm:grid-cols-4">
              <MetricCard
                label="Pending Review"
                value={pendingCount}
                icon={Clock}
                tone="amber"
              />
              <MetricCard
                label="Approved Active"
                value={activeApproved}
                icon={ClipboardCheck}
                tone="primary"
              />
              <MetricCard
                label="Allocated Blankets"
                value={totalAllocated}
                icon={Package}
                tone="info"
              />
              <MetricCard
                label="Verified Received"
                value={totalFulfilled}
                icon={CheckCircle2}
                tone="success"
              />
            </MetricCardGrid>

            <Card padding="none" className="overflow-hidden">
              <div className="flex items-center justify-between border-b border-light-border px-wb-lg py-wb-md">
                <h2 className="text-title-lg text-light-on-surface">
                  Recent Blanket Requests
                </h2>
                <Link
                  href={`/shelter/requests${qs}`}
                  className="text-label-md text-primary-blue hover:underline"
                >
                  View All
                </Link>
              </div>

              {requests.length === 0 ? (
                <div className="flex flex-col items-center gap-wb-sm p-wb-2xl text-center">
                  <Package
                    size={ICON_SIZES.empty}
                    className="text-light-on-surface-muted"
                    aria-hidden="true"
                  />
                  <h3 className="text-title-md text-light-on-surface">
                    No shelter requests submitted yet
                  </h3>
                  <p className="text-body-sm text-light-on-surface-muted">
                    Submit a blanket request to notify your NGO administrator of
                    needed winter stock.
                  </p>
                  {scope.isShelterManager ? (
                    <Link
                      href={`/shelter/request${qs}`}
                      className={buttonVariants({
                        variant: "default",
                        size: "action"
                      })}
                    >
                      Submit First Request
                    </Link>
                  ) : null}
                </div>
              ) : (
                <div className="divide-y divide-light-border">
                  {requests.slice(0, 5).map((req) => (
                    <div
                      key={req.requestId}
                      className="flex flex-col justify-between gap-wb-md px-wb-lg py-wb-base sm:flex-row sm:items-center"
                    >
                      <div className="flex flex-col gap-wb-xs">
                        <div className="flex flex-wrap items-center gap-wb-sm">
                          <span className="text-label-md text-numeric text-primary-blue">
                            {req.requestId.slice(0, 8).toUpperCase()}
                          </span>
                          <ShelterRequestStatusPill status={req.status} />
                        </div>
                        <p className="text-body-sm text-numeric text-light-on-surface-muted">
                          Requested: {req.requestedQty} • Approved:{" "}
                          {req.approvedQty} • Allocated: {req.allocatedQty} •
                          Fulfilled: {req.fulfilledQty}
                        </p>
                      </div>
                      <Link
                        href={`/shelter/requests/${encodeURIComponent(req.requestId)}${qs}`}
                        className={buttonVariants({
                          variant: "outline",
                          size: "compact"
                        })}
                      >
                        Track Progress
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

export default function ShelterDashboardPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-light-surface-subtle text-body-sm text-light-on-surface-muted">
          Loading shelter workspace...
        </div>
      }
    >
      <ShelterDashboardContent />
    </React.Suspense>
  );
}
