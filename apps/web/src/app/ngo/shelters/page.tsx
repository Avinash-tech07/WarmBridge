"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  Home,
  Loader2,
  ShieldAlert,
  UserPlus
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
  createOrganisationShelter,
  issueInvitation,
  listOrganisationShelters,
  type ShelterSummary
} from "@/lib/onboarding-api";

function NgoSheltersContent() {
  const session = useAuthenticatedSession();
  const scope = useNgoAdminScope(session);

  const [shelters, setShelters] = React.useState<ShelterSummary[]>([]);
  const [loaded, setLoaded] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const [name, setName] = React.useState("");
  const [address, setAddress] = React.useState("");
  const [city, setCity] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  const [inviteShelterId, setInviteShelterId] = React.useState("");
  const [inviteEmail, setInviteEmail] = React.useState("");
  const [issuedToken, setIssuedToken] = React.useState<string | null>(null);

  const loadShelters = React.useCallback((token: string, orgId: string) => {
    return listOrganisationShelters(token, orgId).then(
      (items) => {
        setShelters(items);
        if (items[0]?.shelterId) {
          setInviteShelterId((prev) => prev || items[0]!.shelterId);
        }
        setError(null);
        setLoaded(true);
      },
      (err: unknown) => {
        setError(
          err instanceof Error ? err.message : "Unable to load shelters."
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
    void loadShelters(session.accessToken, scope.orgId);
  }, [session.status, session.accessToken, scope.authorized, scope.orgId, loadShelters]);

  const nav = NgoAdminSidebar({ activeRoute: "shelters", orgId: scope.orgId });
  const loading =
    session.status === "authenticated" && scope.authorized && !loaded;

  async function handleCreateShelter(e: React.FormEvent) {
    e.preventDefault();
    if (!session.accessToken || !scope.orgId) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const created = await createOrganisationShelter(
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
      setNotice(`Partner shelter "${created.name}" created (private to org).`);
      await loadShelters(session.accessToken, scope.orgId);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to create shelter."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleInviteManager(e: React.FormEvent) {
    e.preventDefault();
    if (!session.accessToken || !scope.orgId || !inviteShelterId) return;
    setError(null);
    setNotice(null);
    setIssuedToken(null);
    try {
      const res = await issueInvitation(session.accessToken, scope.orgId, {
        email: inviteEmail.trim(),
        role: "SHELTER_MANAGER",
        scopeId: inviteShelterId
      });
      setInviteEmail("");
      setIssuedToken(res.inviteToken);
      setNotice(
        `24-hour SHELTER_MANAGER invitation created for ${res.invitation.email}.`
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
        <StatusPill tone="primary" icon={Home} label={scope.orgId || "NGO Admin"} />
      }
    >
      <DashboardContent>
        <div className="flex flex-wrap items-end justify-between gap-wb-md">
          <div>
            <span className="text-label-sm uppercase tracking-wider text-primary-blue">
              Private Relief Destinations • {scope.orgId || "—"}
            </span>
            <h1 className="text-headline-lg-mobile lg:text-headline-lg text-light-on-surface">
              Partner Shelters
            </h1>
          </div>
          <Link
            href={
              scope.orgId
                ? `/ngo/requests?orgId=${encodeURIComponent(scope.orgId)}`
                : "/ngo/requests"
            }
            className={buttonVariants({ variant: "outline", size: "compact" })}
          >
            Review Shelter Requests
          </Link>
        </div>

        <AlertBanner tone="info" icon={ShieldAlert} title="Shelter Privacy Policy">
          Shelter addresses and manager assignments are visible only to authorized
          organisation members and are never exposed on public endpoints.
        </AlertBanner>

        {session.status === "loading" || loading ? (
          <Card padding="feature" className="flex items-center gap-wb-md">
            <Loader2
              size={ICON_SIZES.header}
              className="animate-spin text-primary-blue"
              aria-hidden="true"
            />
            <span className="text-body-md text-light-on-surface-muted">
              Loading partner shelters...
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
            <p>Only approved NGO Administrators can manage partner shelters.</p>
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
              <AlertBanner tone="success" icon={CheckCircle2} title="Updated">
                <p>{notice}</p>
                {issuedToken ? (
                  <p className="mt-wb-xs break-all font-mono text-body-sm">
                    Invite Token (deliver manually in dev): {issuedToken}
                  </p>
                ) : null}
              </AlertBanner>
            ) : null}

            <DashboardPanelGrid className="grid-cols-1 lg:grid-cols-2 items-start">
              <form onSubmit={(e) => void handleCreateShelter(e)}>
                <Card padding="standard" className="flex flex-col gap-wb-md">
                  <h2 className="font-heading text-title-md text-light-on-surface">
                    Register Partner Shelter
                  </h2>
                  <label className="flex flex-col gap-wb-xs">
                    <span className="text-label-sm">Shelter Name</span>
                    <input
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g., Eastside Warming Hall"
                      className="rounded-default border border-light-border bg-light-surface px-wb-md py-wb-sm text-body-md"
                    />
                  </label>
                  <label className="flex flex-col gap-wb-xs">
                    <span className="text-label-sm">Address</span>
                    <input
                      required
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="e.g., 44 Station Approach"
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
                    {saving ? "Saving..." : "Register Shelter"}
                  </Button>
                </Card>
              </form>

              <form onSubmit={(e) => void handleInviteManager(e)}>
                <Card padding="standard" className="flex flex-col gap-wb-md">
                  <h2 className="font-heading text-title-md text-light-on-surface">
                    Invite Shelter Manager (24h Scoped)
                  </h2>
                  <label className="flex flex-col gap-wb-xs">
                    <span className="text-label-sm">Assigned Shelter</span>
                    <select
                      value={inviteShelterId}
                      onChange={(e) => setInviteShelterId(e.target.value)}
                      disabled={shelters.length === 0}
                      className="rounded-default border border-light-border bg-light-surface px-wb-md py-wb-sm text-body-md"
                    >
                      {shelters.length === 0 ? (
                        <option value="">Register a shelter first</option>
                      ) : (
                        shelters.map((s) => (
                          <option key={s.shelterId} value={s.shelterId}>
                            {s.name} ({s.city})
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
                      placeholder="shelter@ngo.org"
                      className="rounded-default border border-light-border bg-light-surface px-wb-md py-wb-sm text-body-md"
                    />
                  </label>
                  <Button
                    type="submit"
                    variant="secondary"
                    size="action"
                    disabled={!inviteShelterId}
                    className="gap-wb-xs"
                  >
                    <UserPlus size={ICON_SIZES.ui} aria-hidden="true" />
                    <span>Issue Scoped Invitation</span>
                  </Button>
                </Card>
              </form>
            </DashboardPanelGrid>

            {shelters.length === 0 ? (
              <Card padding="feature">
                <EmptyState
                  icon={Home}
                  title="No shelters registered yet"
                  description="Register a partner shelter and invite a Shelter Manager so they can request blankets and verify OTP deliveries."
                />
              </Card>
            ) : (
              <Card padding="none" className="overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="border-b border-light-border bg-light-surface-subtle text-label-sm text-light-on-surface-muted">
                        <th className="px-wb-lg py-wb-md">Shelter</th>
                        <th className="px-wb-lg py-wb-md">Address</th>
                        <th className="px-wb-lg py-wb-md">City</th>
                        <th className="px-wb-lg py-wb-md">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-light-border text-body-sm">
                      {shelters.map((s) => (
                        <tr key={s.shelterId}>
                          <td className="px-wb-lg py-wb-md">
                            <p className="text-label-md text-light-on-surface">
                              {s.name}
                            </p>
                            <p className="text-body-sm text-light-on-surface-muted text-numeric">
                              {s.shelterId}
                            </p>
                          </td>
                          <td className="px-wb-lg py-wb-md">{s.address}</td>
                          <td className="px-wb-lg py-wb-md">{s.city}</td>
                          <td className="px-wb-lg py-wb-md">
                            <StatusPill tone="success" label={s.status} />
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

export default function NgoSheltersPage() {
  return (
    <React.Suspense fallback={<div className="min-h-screen bg-light-surface-subtle" />}>
      <NgoSheltersContent />
    </React.Suspense>
  );
}
