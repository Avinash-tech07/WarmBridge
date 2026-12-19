"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  ShieldCheck
} from "lucide-react";
import { useAuthenticatedSession } from "@/components/auth/session-header";
import { DashboardShell } from "@/components/layout/app-shell";
import { DashboardContent } from "@/components/layout/containers";
import { SuperAdminSidebar } from "@/components/platform/super-admin-sidebar";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { StatusPill } from "@/components/shared/status-pill";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  fetchAdminOrganisations,
  reviewOrganisationApplication,
  type OrganisationApplication
} from "@/lib/onboarding-api";

export default function AdminOrganisationsPage() {
  const session = useAuthenticatedSession();
  const isSuperAdmin = (session.memberships ?? []).some(
    (m) => m.role === "SUPER_ADMIN" && m.status === "ACTIVE"
  );

  const [orgs, setOrgs] = React.useState<OrganisationApplication[]>([]);
  const [loaded, setLoaded] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [suspendTargetId, setSuspendTargetId] = React.useState<string | null>(
    null
  );
  const [suspendReason, setSuspendReason] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  const loadOrgs = React.useCallback((token: string) => {
    return fetchAdminOrganisations(token).then(
      (items) => {
        setOrgs(items);
        setError(null);
        setLoaded(true);
      },
      (err: unknown) => {
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load organisations."
        );
        setLoaded(true);
      }
    );
  }, []);

  React.useEffect(() => {
    if (
      session.status !== "authenticated" ||
      !session.accessToken ||
      !isSuperAdmin
    ) {
      return;
    }
    void loadOrgs(session.accessToken);
  }, [session.status, session.accessToken, isSuperAdmin, loadOrgs]);

  const nav = SuperAdminSidebar({ activeRoute: "organisations" });
  const loading =
    session.status === "authenticated" && isSuperAdmin && !loaded;

  async function handleSuspend(e: React.FormEvent) {
    e.preventDefault();
    if (!session.accessToken || !suspendTargetId || !suspendReason.trim()) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await reviewOrganisationApplication(
        session.accessToken,
        suspendTargetId,
        {
          decision: "SUSPEND",
          reason: suspendReason.trim()
        }
      );
      setNotice(`Organisation ${suspendTargetId} suspended.`);
      setSuspendTargetId(null);
      setSuspendReason("");
      await loadOrgs(session.accessToken);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to suspend organisation."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <DashboardShell
      sidebar={nav.sidebar}
      sidebarFooter={nav.footer}
      headerRight={
        <StatusPill tone="berry" icon={ShieldCheck} label="Super Admin" />
      }
    >
      <DashboardContent>
        <div>
          <p className="text-label-sm text-deep-berry">
            Platform Administration &gt; Organisations
          </p>
          <h1 className="text-display-lg-mobile lg:text-display-lg text-light-on-surface">
            Registered Organisations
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
              Loading platform organisations...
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
            Organisation governance actions require an active{" "}
            <code className="font-mono">SUPER_ADMIN</code> role.
          </AlertBanner>
        ) : (
          <>
            {error ? (
              <AlertBanner tone="error" icon={AlertCircle} title="Error">
                {error}
              </AlertBanner>
            ) : null}
            {notice ? (
              <AlertBanner tone="success" icon={CheckCircle2} title="Updated">
                {notice}
              </AlertBanner>
            ) : null}

            {suspendTargetId ? (
              <form onSubmit={(e) => void handleSuspend(e)}>
                <Card
                  padding="standard"
                  className="border-raspberry-pink bg-raspberry-tint flex flex-col gap-wb-sm"
                >
                  <p className="text-label-md text-on-raspberry-tint">
                    Suspend Organisation {suspendTargetId}
                  </p>
                  <input
                    required
                    value={suspendReason}
                    onChange={(e) => setSuspendReason(e.target.value)}
                    placeholder="Required governance reason for suspension..."
                    className="rounded-default border border-light-border bg-light-surface px-wb-md py-wb-sm text-body-md"
                  />
                  <div className="flex gap-wb-sm">
                    <Button
                      type="submit"
                      variant="destructive"
                      size="compact"
                      disabled={saving}
                    >
                      {saving ? "Suspending..." : "Confirm Suspend"}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="compact"
                      onClick={() => {
                        setSuspendTargetId(null);
                        setSuspendReason("");
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                </Card>
              </form>
            ) : null}

            <Card padding="none" className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-light-border bg-light-surface-subtle text-label-sm text-light-on-surface-muted">
                      <th className="px-wb-lg py-wb-md">Organisation</th>
                      <th className="px-wb-lg py-wb-md">Representative</th>
                      <th className="px-wb-lg py-wb-md">Status</th>
                      <th className="px-wb-lg py-wb-md text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-light-border text-body-sm">
                    {orgs.map((org) => (
                      <tr key={org.organisationId}>
                        <td className="px-wb-lg py-wb-md">
                          <p className="text-label-md text-light-on-surface">
                            {org.name}
                          </p>
                          <p className="text-body-sm text-light-on-surface-muted text-numeric">
                            {org.organisationId}
                          </p>
                        </td>
                        <td className="px-wb-lg py-wb-md">{org.representative}</td>
                        <td className="px-wb-lg py-wb-md">
                          <StatusPill
                            tone={
                              org.status === "APPROVED"
                                ? "success"
                                : org.status === "SUSPENDED" ||
                                    org.status === "REJECTED"
                                  ? "urgent"
                                  : "amber"
                            }
                            label={org.status}
                          />
                        </td>
                        <td className="px-wb-lg py-wb-md text-right">
                          <div className="flex justify-end gap-wb-sm">
                            <Link
                              href={`/admin/applications/${encodeURIComponent(org.organisationId)}`}
                              className={buttonVariants({
                                variant: "outline",
                                size: "compact"
                              })}
                            >
                              Inspect
                            </Link>
                            {org.status === "APPROVED" ? (
                              <Button
                                type="button"
                                variant="destructive"
                                size="compact"
                                onClick={() =>
                                  setSuspendTargetId(org.organisationId)
                                }
                              >
                                Suspend
                              </Button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </>
        )}
      </DashboardContent>
    </DashboardShell>
  );
}
