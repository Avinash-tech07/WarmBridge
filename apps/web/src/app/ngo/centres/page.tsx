"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  ShieldAlert,
  UserPlus,
  Warehouse
} from "lucide-react";
import { NgoAdminSidebar } from "@/components/allocations/role-sidebars";
import { useNgoAdminScope } from "@/components/allocations/use-org-scope";
import { useAuthenticatedSession } from "@/components/auth/session-header";
import { DashboardShell } from "@/components/layout/app-shell";
import { DashboardContent, DashboardPanelGrid } from "@/components/layout/containers";
import { AlertBanner } from "@/components/shared/alert-banner";
import { EmptyState } from "@/components/shared/empty-state";
import { ICON_SIZES } from "@/components/shared/icon";
import { StatusPill } from "@/components/shared/status-pill";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  createOrganisationCentre,
  issueInvitation,
  listOrganisationCentres,
  type CentreSummary
} from "@/lib/onboarding-api";

function NgoCentresContent() {
  const session = useAuthenticatedSession();
  const scope = useNgoAdminScope(session);

  const [centres, setCentres] = React.useState<CentreSummary[]>([]);
  const [loaded, setLoaded] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const [name, setName] = React.useState("");
  const [address, setAddress] = React.useState("");
  const [city, setCity] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  const [inviteCentreId, setInviteCentreId] = React.useState("");
  const [inviteEmail, setInviteEmail] = React.useState("");
  const [issuedToken, setIssuedToken] = React.useState<string | null>(null);

  const loadCentres = React.useCallback((token: string, orgId: string) => {
    return listOrganisationCentres(token, orgId).then(
      (items) => {
        setCentres(items);
        if (items[0]?.centreId) {
          setInviteCentreId((prev) => prev || items[0]!.centreId);
        }
        setError(null);
        setLoaded(true);
      },
      (err: unknown) => {
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load collection centres."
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
    void loadCentres(session.accessToken, scope.orgId);
  }, [session.status, session.accessToken, scope.authorized, scope.orgId, loadCentres]);

  const nav = NgoAdminSidebar({ activeRoute: "centres", orgId: scope.orgId });
  const loading =
    session.status === "authenticated" && scope.authorized && !loaded;

  async function handleCreateCentre(e: React.FormEvent) {
    e.preventDefault();
    if (!session.accessToken || !scope.orgId) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const created = await createOrganisationCentre(
        session.accessToken,
        scope.orgId,
        {
          name: name.trim(),
          address: address.trim(),
          city: city.trim()
        }
      );
      setName("");
      setAddress("");
      setCity("");
      setNotice(`Collection centre "${created.name}" created.`);
      await loadCentres(session.accessToken, scope.orgId);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to create centre."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleInviteManager(e: React.FormEvent) {
    e.preventDefault();
    if (!session.accessToken || !scope.orgId || !inviteCentreId) return;
    setError(null);
    setNotice(null);
    setIssuedToken(null);
    try {
      const res = await issueInvitation(session.accessToken, scope.orgId, {
        email: inviteEmail.trim(),
        role: "CENTRE_MANAGER",
        scopeId: inviteCentreId
      });
      setInviteEmail("");
      setIssuedToken(res.inviteToken);
      setNotice(
        `24-hour CENTRE_MANAGER invitation created for ${res.invitation.email}.`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to send invitation."
      );
    }
  }

  return (
    <DashboardShell
      sidebar={nav.sidebar}
      sidebarFooter={nav.footer}
      headerRight={
        <StatusPill
          tone="primary"
          icon={Warehouse}
          label={scope.orgId || "NGO Admin"}
        />
      }
    >
      <DashboardContent>
        <div className="flex flex-wrap items-end justify-between gap-wb-md">
          <div>
            <span className="text-label-sm uppercase tracking-wider text-primary-blue">
              NGO Facility Management • {scope.orgId || "—"}
            </span>
            <h1 className="text-headline-lg-mobile lg:text-headline-lg text-light-on-surface">
              Collection Centres
            </h1>
          </div>
          <Link
            href={
              scope.orgId
                ? `/ngo/volunteers?orgId=${encodeURIComponent(scope.orgId)}`
                : "/ngo/volunteers"
            }
            className={buttonVariants({ variant: "outline", size: "compact" })}
          >
            All Memberships & Invites
          </Link>
        </div>

        {session.status === "loading" || loading ? (
          <Card padding="feature" className="flex items-center gap-wb-md">
            <Loader2
              size={ICON_SIZES.header}
              className="animate-spin text-primary-blue"
              aria-hidden="true"
            />
            <span className="text-body-md text-light-on-surface-muted">
              Loading collection centres...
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
            <p>Only approved NGO Administrators can manage collection centres.</p>
            <Link
              href="/workspaces"
              className="mt-wb-xs inline-block text-label-md text-primary-blue underline"
            >
              Return to Workspaces
            </Link>
          </AlertBanner>
        ) : (
          <>
            {error ? (
              <AlertBanner tone="error" icon={AlertCircle} title="Error">
                {error}
              </AlertBanner>
            ) : null}
            {notice ? (
              <AlertBanner
                tone="success"
                icon={CheckCircle2}
                title="Updated"
              >
                <p>{notice}</p>
                {issuedToken ? (
                  <p className="mt-wb-xs break-all font-mono text-body-sm">
                    Invite Token (deliver manually in dev): {issuedToken}
                  </p>
                ) : null}
              </AlertBanner>
            ) : null}

            <DashboardPanelGrid className="grid-cols-1 lg:grid-cols-2 items-start">
              <form onSubmit={(e) => void handleCreateCentre(e)}>
                <Card padding="standard" className="flex flex-col gap-wb-md">
                  <h2 className="font-heading text-title-md text-light-on-surface">
                    Add Collection Centre
                  </h2>
                  <label className="flex flex-col gap-wb-xs">
                    <span className="text-label-sm">Centre Name</span>
                    <input
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g., Central Collection Centre"
                      className="rounded-default border border-light-border bg-light-surface px-wb-md py-wb-sm text-body-md"
                    />
                  </label>
                  <label className="flex flex-col gap-wb-xs">
                    <span className="text-label-sm">Street Address</span>
                    <input
                      required
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="e.g., 24 Dadar West"
                      className="rounded-default border border-light-border bg-light-surface px-wb-md py-wb-sm text-body-md"
                    />
                  </label>
                  <label className="flex flex-col gap-wb-xs">
                    <span className="text-label-sm">City</span>
                    <input
                      required
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="e.g., Mumbai"
                      className="rounded-default border border-light-border bg-light-surface px-wb-md py-wb-sm text-body-md"
                    />
                  </label>
                  <Button
                    type="submit"
                    variant="default"
                    size="action"
                    disabled={saving}
                  >
                    {saving ? "Creating..." : "Create Collection Centre"}
                  </Button>
                </Card>
              </form>

              <form onSubmit={(e) => void handleInviteManager(e)}>
                <Card padding="standard" className="flex flex-col gap-wb-md">
                  <h2 className="font-heading text-title-md text-light-on-surface">
                    Invite Centre Manager (24h Scoped)
                  </h2>
                  <label className="flex flex-col gap-wb-xs">
                    <span className="text-label-sm">Assigned Centre</span>
                    <select
                      value={inviteCentreId}
                      onChange={(e) => setInviteCentreId(e.target.value)}
                      disabled={centres.length === 0}
                      className="rounded-default border border-light-border bg-light-surface px-wb-md py-wb-sm text-body-md"
                    >
                      {centres.length === 0 ? (
                        <option value="">Create a centre first</option>
                      ) : (
                        centres.map((c) => (
                          <option key={c.centreId} value={c.centreId}>
                            {c.name} ({c.city})
                          </option>
                        ))
                      )}
                    </select>
                  </label>
                  <label className="flex flex-col gap-wb-xs">
                    <span className="text-label-sm">Manager Email</span>
                    <input
                      required
                      type="email"
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="manager@ngo.org"
                      className="rounded-default border border-light-border bg-light-surface px-wb-md py-wb-sm text-body-md"
                    />
                  </label>
                  <Button
                    type="submit"
                    variant="secondary"
                    size="action"
                    disabled={!inviteCentreId}
                    className="gap-wb-xs"
                  >
                    <UserPlus size={ICON_SIZES.ui} aria-hidden="true" />
                    <span>Issue Scoped Invitation</span>
                  </Button>
                </Card>
              </form>
            </DashboardPanelGrid>

            {centres.length === 0 ? (
              <Card padding="feature">
                <EmptyState
                  icon={Warehouse}
                  title="No collection centres added yet"
                  description="Add your first collection centre above to accept blanket pledges and walk-in handovers."
                />
              </Card>
            ) : (
              <Card padding="none" className="overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="border-b border-light-border bg-light-surface-subtle text-label-sm text-light-on-surface-muted">
                        <th className="px-wb-lg py-wb-md">Centre</th>
                        <th className="px-wb-lg py-wb-md">Address</th>
                        <th className="px-wb-lg py-wb-md">City</th>
                        <th className="px-wb-lg py-wb-md">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-light-border text-body-sm">
                      {centres.map((c) => (
                        <tr key={c.centreId}>
                          <td className="px-wb-lg py-wb-md">
                            <p className="text-label-md text-light-on-surface">
                              {c.name}
                            </p>
                            <p className="text-body-sm text-light-on-surface-muted text-numeric">
                              {c.centreId}
                            </p>
                          </td>
                          <td className="px-wb-lg py-wb-md">{c.address}</td>
                          <td className="px-wb-lg py-wb-md">{c.city}</td>
                          <td className="px-wb-lg py-wb-md">
                            <StatusPill tone="success" label={c.status} />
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

export default function NgoCentresPage() {
  return (
    <React.Suspense fallback={<div className="min-h-screen bg-light-surface-subtle" />}>
      <NgoCentresContent />
    </React.Suspense>
  );
}
