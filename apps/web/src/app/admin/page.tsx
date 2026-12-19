"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  Loader2,
  ShieldCheck
} from "lucide-react";
import { useAuthenticatedSession } from "@/components/auth/session-header";
import { DashboardShell } from "@/components/layout/app-shell";
import {
  DashboardContent,
  DashboardPanelGrid,
  MetricCardGrid
} from "@/components/layout/containers";
import { SuperAdminSidebar } from "@/components/platform/super-admin-sidebar";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { MetricCard } from "@/components/shared/metric-card";
import { StatusPill } from "@/components/shared/status-pill";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  fetchAdminOrganisations,
  type OrganisationApplication
} from "@/lib/onboarding-api";
import { fetchAuditEvents, type AuditEventRecord } from "@/lib/platform-api";

export default function SuperAdminOverviewPage() {
  const session = useAuthenticatedSession();
  const isSuperAdmin = (session.memberships ?? []).some(
    (m) => m.role === "SUPER_ADMIN" && m.status === "ACTIVE"
  );

  const [orgs, setOrgs] = React.useState<OrganisationApplication[]>([]);
  const [audits, setAudits] = React.useState<AuditEventRecord[]>([]);
  const [loaded, setLoaded] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (
      session.status !== "authenticated" ||
      !session.accessToken ||
      !isSuperAdmin
    ) {
      return;
    }
    let active = true;

    void Promise.all([
      fetchAdminOrganisations(session.accessToken),
      fetchAuditEvents(session.accessToken, { limit: 10 })
    ]).then(
      ([orgList, auditRes]) => {
        if (!active) return;
        setOrgs(orgList);
        setAudits(auditRes.items);
        setError(null);
        setLoaded(true);
      },
      (err: unknown) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load platform overview."
        );
        setLoaded(true);
      }
    );

    return () => {
      active = false;
    };
  }, [session.status, session.accessToken, isSuperAdmin]);

  const nav = SuperAdminSidebar({ activeRoute: "overview" });
  const loading =
    session.status === "authenticated" && isSuperAdmin && !loaded;

  const pendingCount = orgs.filter(
    (o) => o.status === "PENDING_REVIEW" || o.status === "NEEDS_INFO"
  ).length;
  const approvedCount = orgs.filter((o) => o.status === "APPROVED").length;
  const suspendedCount = orgs.filter((o) => o.status === "SUSPENDED").length;

  return (
    <DashboardShell
      sidebar={nav.sidebar}
      sidebarFooter={nav.footer}
      headerRight={
        <StatusPill tone="berry" icon={ShieldCheck} label="Super Admin" />
      }
    >
      <DashboardContent>
        <div className="flex flex-wrap items-end justify-between gap-wb-md">
          <div>
            <p className="text-label-sm text-deep-berry">
              Platform Administration &gt; Overview
            </p>
            <h1 className="text-display-lg-mobile lg:text-display-lg text-light-on-surface">
              Platform Governance Overview
            </h1>
          </div>
          <div className="flex flex-wrap gap-wb-sm">
            <Link
              href="/admin/applications"
              className={buttonVariants({ variant: "default", size: "action" })}
            >
              Review NGO Queue
            </Link>
            <Link
              href="/admin/audit"
              className={buttonVariants({ variant: "outline", size: "action" })}
            >
              Audit Logs
            </Link>
          </div>
        </div>

        {session.status === "loading" || loading ? (
          <Card padding="feature" className="flex items-center gap-wb-md">
            <Loader2
              size={ICON_SIZES.header}
              className="animate-spin text-primary-blue"
              aria-hidden="true"
            />
            <span className="text-body-md text-light-on-surface-muted">
              Loading platform governance metrics...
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
        ) : !isSuperAdmin ? (
          <AlertBanner
            tone="error"
            icon={AlertCircle}
            title="Super Admin access required"
          >
            Platform administration is restricted to bootstrapped{" "}
            <code className="font-mono">SUPER_ADMIN</code> accounts.
          </AlertBanner>
        ) : error ? (
          <AlertBanner tone="error" icon={AlertCircle} title="Load Error">
            {error}
          </AlertBanner>
        ) : (
          <>
            <MetricCardGrid className="grid-cols-2 lg:grid-cols-4">
              <MetricCard
                label="Pending / Needs Info"
                value={pendingCount}
                tone="amber"
              />
              <MetricCard
                label="Approved NGOs"
                value={approvedCount}
                tone="success"
              />
              <MetricCard
                label="Suspended NGOs"
                value={suspendedCount}
                tone="urgent"
              />
              <MetricCard
                label="Recent Platform Audits"
                value={audits.length}
                tone="primary"
              />
            </MetricCardGrid>

            <DashboardPanelGrid className="grid-cols-1 lg:grid-cols-2">
              <Card padding="none" className="overflow-hidden">
                <div className="flex items-center justify-between border-b border-light-border px-wb-lg py-wb-md">
                  <h2 className="font-heading text-title-md">
                    Pending Review Queue
                  </h2>
                  <Link
                    href="/admin/applications"
                    className="text-label-sm text-primary-blue hover:underline"
                  >
                    Open Full Queue
                  </Link>
                </div>
                {pendingCount === 0 ? (
                  <p className="p-wb-lg text-body-sm text-light-on-surface-muted">
                    No NGO applications awaiting Super Admin review.
                  </p>
                ) : (
                  <div className="divide-y divide-light-border">
                    {orgs
                      .filter(
                        (o) =>
                          o.status === "PENDING_REVIEW" ||
                          o.status === "NEEDS_INFO"
                      )
                      .slice(0, 5)
                      .map((org) => (
                        <div
                          key={org.organisationId}
                          className="flex items-center justify-between gap-wb-sm px-wb-lg py-wb-md"
                        >
                          <div>
                            <p className="text-label-md text-light-on-surface">
                              {org.name}
                            </p>
                            <p className="text-body-sm text-light-on-surface-muted">
                              {org.status}
                            </p>
                          </div>
                          <Link
                            href={`/admin/applications/${encodeURIComponent(org.organisationId)}`}
                            className={buttonVariants({
                              variant: "outline",
                              size: "compact"
                            })}
                          >
                            Review
                          </Link>
                        </div>
                      ))}
                  </div>
                )}
              </Card>

              <Card padding="none" className="overflow-hidden">
                <div className="flex items-center justify-between border-b border-light-border px-wb-lg py-wb-md">
                  <h2 className="font-heading text-title-md">
                    Recent Platform Audit Trail
                  </h2>
                  <Link
                    href="/admin/audit"
                    className="text-label-sm text-primary-blue hover:underline"
                  >
                    Inspect All
                  </Link>
                </div>
                {audits.length === 0 ? (
                  <p className="p-wb-lg text-body-sm text-light-on-surface-muted">
                    No platform audit events recorded yet.
                  </p>
                ) : (
                  <div className="divide-y divide-light-border">
                    {audits.slice(0, 5).map((evt) => (
                      <div
                        key={evt.eventId}
                        className="flex items-center justify-between gap-wb-sm px-wb-lg py-wb-md text-body-sm"
                      >
                        <div>
                          <p className="text-label-md text-light-on-surface">
                            {evt.action}
                          </p>
                          <p className="text-light-on-surface-muted text-numeric">
                            {evt.entityType} • {evt.entityId}
                          </p>
                        </div>
                        <span className="text-light-on-surface-muted text-numeric">
                          {new Date(evt.createdAt).toLocaleDateString()}
                        </span>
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
