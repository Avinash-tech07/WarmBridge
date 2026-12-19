"use client";

import * as React from "react";
import {
  AlertCircle,
  Loader2,
  Lock,
  RefreshCw,
  ScrollText,
  ShieldCheck
} from "lucide-react";
import { useAuthenticatedSession } from "@/components/auth/session-header";
import { DashboardShell } from "@/components/layout/app-shell";
import { DashboardContent } from "@/components/layout/containers";
import { SuperAdminSidebar } from "@/components/platform/super-admin-sidebar";
import { AlertBanner } from "@/components/shared/alert-banner";
import { EmptyState } from "@/components/shared/empty-state";
import { ICON_SIZES } from "@/components/shared/icon";
import { StatusPill } from "@/components/shared/status-pill";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { fetchAuditEvents, type AuditEventRecord } from "@/lib/platform-api";

export default function AdminAuditLogsPage() {
  const session = useAuthenticatedSession();
  const isSuperAdmin = (session.memberships ?? []).some(
    (m) => m.role === "SUPER_ADMIN" && m.status === "ACTIVE"
  );

  const [events, setEvents] = React.useState<AuditEventRecord[]>([]);
  const [entityType, setEntityType] = React.useState("");
  const [orgScope, setOrgScope] = React.useState("");
  const [loaded, setLoaded] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const loadAudits = React.useCallback(
    (token: string, nextEntityType?: string, nextOrgScope?: string) => {
      return fetchAuditEvents(token, {
        entityType: nextEntityType?.trim() || undefined,
        orgScope: nextOrgScope?.trim() || undefined,
        limit: 50
      }).then(
        (res) => {
          setEvents(res.items);
          setError(null);
          setLoaded(true);
        },
        (err: unknown) => {
          setError(
            err instanceof Error ? err.message : "Unable to load audit logs."
          );
          setLoaded(true);
        }
      );
    },
    []
  );

  React.useEffect(() => {
    if (
      session.status !== "authenticated" ||
      !session.accessToken ||
      !isSuperAdmin
    ) {
      return;
    }
    void loadAudits(session.accessToken, entityType, orgScope);
  }, [
    session.status,
    session.accessToken,
    isSuperAdmin,
    entityType,
    orgScope,
    loadAudits
  ]);

  const nav = SuperAdminSidebar({ activeRoute: "audit" });
  const loading =
    session.status === "authenticated" && isSuperAdmin && !loaded;

  return (
    <DashboardShell
      sidebar={nav.sidebar}
      sidebarFooter={nav.footer}
      headerRight={
        <div className="flex items-center gap-wb-sm">
          <StatusPill tone="berry" icon={ShieldCheck} label="Super Admin" />
          {session.accessToken && isSuperAdmin ? (
            <Button
              type="button"
              variant="outline"
              size="compact"
              onClick={() =>
                void loadAudits(session.accessToken!, entityType, orgScope)
              }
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
          <p className="text-label-sm text-deep-berry">
            Platform Administration &gt; Audit Logs
          </p>
          <h1 className="text-display-lg-mobile lg:text-display-lg text-light-on-surface">
            Immutable Governance Audit Logs
          </h1>
        </div>

        <AlertBanner tone="info" icon={Lock} title="Read-Only Redacted Log">
          Audit records are append-only and never expose credentials, access
          tokens, Razorpay secrets, or 6-digit delivery OTPs.
        </AlertBanner>

        {session.status === "loading" || loading ? (
          <Card padding="feature" className="flex items-center gap-wb-md">
            <Loader2
              size={ICON_SIZES.header}
              className="animate-spin text-primary-blue"
              aria-hidden="true"
            />
            <span className="text-body-md text-light-on-surface-muted">
              Loading platform audit trail...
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
            Platform audit logs are restricted to bootstrapped{" "}
            <code className="font-mono">SUPER_ADMIN</code> accounts.
          </AlertBanner>
        ) : (
          <>
            <Card
              padding="compact"
              className="flex flex-wrap items-center gap-wb-sm"
            >
              <select
                aria-label="Filter by entity type"
                value={entityType}
                onChange={(e) => setEntityType(e.target.value)}
                className="rounded-default border border-light-border bg-light-surface px-wb-md py-wb-xs text-body-sm"
              >
                <option value="">All Entity Types</option>
                <option value="ORGANISATION">ORGANISATION</option>
                <option value="Payment">Payment (Financial)</option>
                <option value="Donation">Donation (Physical)</option>
                <option value="PickupTask">PickupTask</option>
                <option value="Allocation">Allocation</option>
              </select>
              <input
                type="text"
                value={orgScope}
                onChange={(e) => setOrgScope(e.target.value)}
                placeholder="Scope (default PLATFORM or orgId)"
                aria-label="Audit scope filter"
                className="rounded-default border border-light-border bg-light-surface px-wb-md py-wb-xs text-body-sm"
              />
            </Card>

            {error ? (
              <AlertBanner tone="error" icon={AlertCircle} title="Load Error">
                {error}
              </AlertBanner>
            ) : events.length === 0 ? (
              <Card padding="feature">
                <EmptyState
                  icon={ScrollText}
                  title="No matching audit events"
                  description="Immutable governance, inventory, and financial audit events appear here once actions occur."
                />
              </Card>
            ) : (
              <Card padding="none" className="overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="border-b border-light-border bg-light-surface-subtle text-label-sm text-light-on-surface-muted">
                        <th className="px-wb-lg py-wb-md">Action</th>
                        <th className="px-wb-lg py-wb-md">Actor</th>
                        <th className="px-wb-lg py-wb-md">Scope & Entity</th>
                        <th className="px-wb-lg py-wb-md text-right">
                          Timestamp
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-light-border text-body-sm">
                      {events.map((evt) => (
                        <tr key={evt.eventId}>
                          <td className="px-wb-lg py-wb-md">
                            <StatusPill
                              tone={
                                evt.entityType === "Payment" ? "amber" : "primary"
                              }
                              label={evt.action}
                            />
                          </td>
                          <td className="px-wb-lg py-wb-md text-numeric">
                            {evt.actorId}
                          </td>
                          <td className="px-wb-lg py-wb-md text-numeric">
                            {evt.orgScope} • {evt.entityType} ({evt.entityId})
                          </td>
                          <td className="px-wb-lg py-wb-md text-right text-light-on-surface-muted text-numeric">
                            {new Date(evt.createdAt).toLocaleString()}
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
