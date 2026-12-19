"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  Boxes,
  Building2,
  ClipboardCheck,
  Home,
  Loader2,
  ShieldAlert,
  Truck,
  Users,
  Warehouse
} from "lucide-react";
import { useAuthenticatedSession } from "@/components/auth/session-header";
import {
  AllocationStatusPill,
  NgoAdminSidebar,
  ShelterRequestStatusPill
} from "@/components/allocations/role-sidebars";
import { useNgoAdminScope } from "@/components/allocations/use-org-scope";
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
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  fetchAllocations,
  fetchShelterRequests,
  type AllocationRecord,
  type ShelterRequestRecord
} from "@/lib/allocations-api";
import {
  fetchInventoryBalances,
  type InventoryBalanceRecord
} from "@/lib/donations-api";
import {
  listOrganisationCentres,
  listOrganisationMemberships,
  listOrganisationShelters
} from "@/lib/onboarding-api";
import { cn } from "@/lib/utils";

function NgoOverviewContent() {
  const session = useAuthenticatedSession();
  const scope = useNgoAdminScope(session);

  const [centresCount, setCentresCount] = React.useState(0);
  const [sheltersCount, setSheltersCount] = React.useState(0);
  const [volunteersCount, setVolunteersCount] = React.useState(0);
  const [balances, setBalances] = React.useState<InventoryBalanceRecord[]>([]);
  const [requests, setRequests] = React.useState<ShelterRequestRecord[]>([]);
  const [allocations, setAllocations] = React.useState<AllocationRecord[]>([]);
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
      listOrganisationShelters(token, scope.orgId),
      listOrganisationMemberships(token, scope.orgId),
      fetchInventoryBalances(token, scope.orgId),
      fetchShelterRequests(token, scope.orgId, { limit: 25 }),
      fetchAllocations(token, scope.orgId, { limit: 25 })
    ]).then(
      ([centres, shelters, members, bal, reqRes, allocRes]) => {
        if (!active) return;
        setCentresCount(centres.length);
        setSheltersCount(shelters.length);
        setVolunteersCount(
          members.filter((m) => m.role === "VOLUNTEER" && m.status === "ACTIVE")
            .length
        );
        setBalances(bal);
        setRequests(reqRes.items);
        setAllocations(allocRes.items);
        setError(null);
        setLoaded(true);
      },
      (err: unknown) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load NGO Admin overview."
        );
        setLoaded(true);
      }
    );

    return () => {
      active = false;
    };
  }, [session.status, session.accessToken, scope.authorized, scope.orgId]);

  const qs = scope.orgId
    ? `?${new URLSearchParams({ orgId: scope.orgId }).toString()}`
    : "";
  const loading =
    session.status === "authenticated" && scope.authorized && !loaded;
  const nav = NgoAdminSidebar({ activeRoute: "overview", orgId: scope.orgId });

  const availableSum = balances.reduce((s, b) => s + b.available, 0);
  const reservedSum = balances.reduce((s, b) => s + b.reserved, 0);
  const inTransitSum = balances.reduce((s, b) => s + b.inTransit, 0);

  return (
    <DashboardShell
      sidebar={nav.sidebar}
      sidebarFooter={nav.footer}
      headerRight={
        <div className="flex items-center gap-wb-sm">
          {scope.orgId ? (
            <StatusPill
              tone="success"
              icon={Building2}
              label={`NGO Admin • ${scope.orgId}`}
            />
          ) : null}
          <Link
            href="/workspaces"
            className={buttonVariants({ variant: "outline", size: "compact" })}
          >
            Workspaces
          </Link>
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
              Loading NGO Admin workspace...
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
            title="NGO Admin Membership Required"
          >
            <p>
              You need an active <strong>NGO_ADMIN</strong> membership for an
              approved NGO organisation.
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
                  NGO Admin Workspace • Operational Command
                </span>
                <h1 className="text-headline-lg-mobile lg:text-headline-lg text-light-on-surface">
                  NGO Operations Overview
                </h1>
                <p className="text-body-md text-light-on-surface-muted">
                  Review shelter blanket requests, allocate available centre
                  inventory atomically, and oversee team invitations and pickup
                  tasks.
                </p>
              </div>
              <div className="flex flex-wrap gap-wb-sm">
                <Link
                  href={`/ngo/centres${qs}`}
                  className={cn(
                    buttonVariants({ variant: "default", size: "action" }),
                    "gap-wb-xs"
                  )}
                >
                  <Warehouse size={ICON_SIZES.ui} aria-hidden="true" />
                  <span>Collection Centres</span>
                </Link>
                <Link
                  href={`/ngo/requests${qs}`}
                  className={cn(
                    buttonVariants({ variant: "outline", size: "action" }),
                    "gap-wb-xs"
                  )}
                >
                  <ClipboardCheck size={ICON_SIZES.ui} aria-hidden="true" />
                  <span>Review Requests</span>
                </Link>
                <Link
                  href={`/ngo/inventory${qs}`}
                  className={cn(
                    buttonVariants({ variant: "outline", size: "action" }),
                    "gap-wb-xs"
                  )}
                >
                  <Boxes size={ICON_SIZES.ui} aria-hidden="true" />
                  <span>Inventory Ledger</span>
                </Link>
                <Link
                  href={`/ngo/volunteers${qs}`}
                  className={cn(
                    buttonVariants({ variant: "outline", size: "action" }),
                    "gap-wb-xs"
                  )}
                >
                  <Users size={ICON_SIZES.ui} aria-hidden="true" />
                  <span>Volunteers &amp; Team</span>
                </Link>
              </div>
            </Card>

            {error ? (
              <AlertBanner tone="error" icon={AlertCircle} title="Load Error">
                {error}
              </AlertBanner>
            ) : null}

            <MetricCardGrid className="grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
              <MetricCard
                label="Centres"
                value={centresCount}
                icon={Warehouse}
                tone="primary"
              />
              <MetricCard
                label="Shelters"
                value={sheltersCount}
                icon={Home}
                tone="info"
              />
              <MetricCard
                label="Volunteers"
                value={volunteersCount}
                icon={Users}
                tone="amber"
              />
              <MetricCard
                label="Available"
                value={availableSum}
                icon={Boxes}
                tone="primary"
              />
              <MetricCard
                label="Reserved"
                value={reservedSum}
                icon={ClipboardCheck}
                tone="amber"
              />
              <MetricCard
                label="In Transit"
                value={inTransitSum}
                icon={Truck}
                tone="berry"
              />
            </MetricCardGrid>

            <DashboardPanelGrid className="lg:grid-cols-2">
              <Card padding="none" className="overflow-hidden">
                <div className="flex items-center justify-between border-b border-light-border px-wb-lg py-wb-md">
                  <h2 className="text-title-md text-light-on-surface">
                    Recent Shelter Requests
                  </h2>
                  <Link
                    href={`/ngo/requests${qs}`}
                    className="text-label-sm text-primary-blue hover:underline"
                  >
                    Open Workbench
                  </Link>
                </div>
                {requests.length === 0 ? (
                  <p className="p-wb-lg text-body-sm text-light-on-surface-muted">
                    No shelter requests submitted yet.
                  </p>
                ) : (
                  <div className="divide-y divide-light-border">
                    {requests.slice(0, 5).map((req) => (
                      <div
                        key={req.requestId}
                        className="flex items-center justify-between gap-wb-sm px-wb-lg py-wb-md"
                      >
                        <div>
                          <p className="text-label-md text-numeric text-light-on-surface">
                            {req.shelterName || req.shelterId} •{" "}
                            {req.requestedQty} blankets
                          </p>
                          <p className="text-body-sm text-numeric text-light-on-surface-muted">
                            Approved: {req.approvedQty} • Allocated:{" "}
                            {req.allocatedQty}
                          </p>
                        </div>
                        <ShelterRequestStatusPill status={req.status} />
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card padding="none" className="overflow-hidden">
                <div className="flex items-center justify-between border-b border-light-border px-wb-lg py-wb-md">
                  <h2 className="text-title-md text-light-on-surface">
                    Recent Stock Allocations
                  </h2>
                  <Link
                    href={`/ngo/allocations${qs}`}
                    className="text-label-sm text-primary-blue hover:underline"
                  >
                    View Allocations
                  </Link>
                </div>
                {allocations.length === 0 ? (
                  <p className="p-wb-lg text-body-sm text-light-on-surface-muted">
                    No stock allocations created yet.
                  </p>
                ) : (
                  <div className="divide-y divide-light-border">
                    {allocations.slice(0, 5).map((alloc) => (
                      <div
                        key={alloc.allocationId}
                        className="flex items-center justify-between gap-wb-sm px-wb-lg py-wb-md"
                      >
                        <div>
                          <p className="text-label-md text-numeric text-light-on-surface">
                            {alloc.centreName || alloc.centreId} →{" "}
                            {alloc.shelterName || alloc.shelterId}
                          </p>
                          <p className="text-body-sm text-numeric text-light-on-surface-muted">
                            {alloc.quantity} blankets • Task{" "}
                            {alloc.taskId.slice(0, 8)}
                          </p>
                        </div>
                        <AllocationStatusPill status={alloc.status} />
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

export default function NgoOverviewPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-light-surface-subtle text-body-sm text-light-on-surface-muted">
          Loading NGO overview...
        </div>
      }
    >
      <NgoOverviewContent />
    </React.Suspense>
  );
}
