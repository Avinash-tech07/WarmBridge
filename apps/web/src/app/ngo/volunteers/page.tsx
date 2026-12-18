"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeftRight,
  Building2,
  CheckCircle2,
  Copy,
  Loader2,
  LogOut,
  ShieldAlert,
  UserPlus,
  Users,
  Warehouse,
  Home
} from "lucide-react";
import { useAuthenticatedSession } from "@/components/auth/session-header";
import { DashboardContent } from "@/components/layout/containers";
import { DashboardShell } from "@/components/layout/app-shell";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { StatusPill } from "@/components/shared/status-pill";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  FormField,
  FormLabel,
  Input
} from "@/components/ui/input";
import { ApiError, type MembershipSummary } from "@/lib/api-client";
import {
  createOrganisationCentre,
  createOrganisationShelter,
  issueInvitation,
  listOrganisationCentres,
  listOrganisationInvitations,
  listOrganisationMemberships,
  listOrganisationShelters,
  listOrgVolunteerApplications,
  reviewVolunteerApplication,
  updateOrganisationMembershipStatus,
  type CentreSummary,
  type InvitableRole,
  type InvitationSummary,
  type ShelterSummary,
  type VolunteerApplicationSummary
} from "@/lib/onboarding-api";
import { clearSession } from "@/lib/session";

function NgoAdminContent() {
  const router = useRouter();
  const session = useAuthenticatedSession();
  const searchParams = useSearchParams();
  const queryOrgId = searchParams.get("orgId")?.trim() || null;

  const ngoAdminMemberships = (session.memberships ?? []).filter(
    (m) => m.role === "NGO_ADMIN" && m.status === "ACTIVE"
  );
  const selectedOrgId =
    (queryOrgId &&
    ngoAdminMemberships.some((m) => m.organisationId === queryOrgId)
      ? queryOrgId
      : ngoAdminMemberships[0]?.organisationId) ?? null;

  const [volApps, setVolApps] = React.useState<VolunteerApplicationSummary[]>(
    []
  );
  const [memberships, setMemberships] = React.useState<MembershipSummary[]>([]);
  const [invitations, setInvitations] = React.useState<InvitationSummary[]>([]);
  const [centres, setCentres] = React.useState<CentreSummary[]>([]);
  const [shelters, setShelters] = React.useState<ShelterSummary[]>([]);
  const [loadingOrgData, setLoadingOrgData] = React.useState(false);
  const [orgError, setOrgError] = React.useState<string | null>(null);
  const [actionNotice, setActionNotice] = React.useState<string | null>(null);

  // Invitation form state
  const [inviteEmail, setInviteEmail] = React.useState("");
  const [inviteRole, setInviteRole] =
    React.useState<InvitableRole>("VOLUNTEER");
  const [inviteScopeId, setInviteScopeId] = React.useState("ORGANISATION");
  const [issuedToken, setIssuedToken] = React.useState<string | null>(null);
  const [issuingInvite, setIssuingInvite] = React.useState(false);

  // Centre / Shelter setup form state
  const [setupKind, setSetupKind] = React.useState<"CENTRE" | "SHELTER">(
    "CENTRE"
  );
  const [locName, setLocName] = React.useState("");
  const [locAddress, setLocAddress] = React.useState("");
  const [locCity, setLocCity] = React.useState("");
  const [savingLoc, setSavingLoc] = React.useState(false);

  const loadOrgWorkspace = React.useCallback(
    async (token: string, orgId: string) => {
      setLoadingOrgData(true);
      setOrgError(null);
      try {
        const [v, m, i, c, s] = await Promise.all([
          listOrgVolunteerApplications(token, orgId),
          listOrganisationMemberships(token, orgId),
          listOrganisationInvitations(token, orgId),
          listOrganisationCentres(token, orgId),
          listOrganisationShelters(token, orgId)
        ]);
        setVolApps(v);
        setMemberships(m);
        setInvitations(i);
        setCentres(c);
        setShelters(s);
      } catch (err) {
        setOrgError(
          err instanceof ApiError
            ? err.message
            : "Unable to load NGO workspace data."
        );
      } finally {
        setLoadingOrgData(false);
      }
    },
    []
  );

  React.useEffect(() => {
    if (
      session.status !== "authenticated" ||
      !session.accessToken ||
      !selectedOrgId
    ) {
      return;
    }
    let active = true;

    void Promise.all([
      listOrgVolunteerApplications(session.accessToken, selectedOrgId),
      listOrganisationMemberships(session.accessToken, selectedOrgId),
      listOrganisationInvitations(session.accessToken, selectedOrgId),
      listOrganisationCentres(session.accessToken, selectedOrgId),
      listOrganisationShelters(session.accessToken, selectedOrgId)
    ]).then(
      ([v, m, i, c, s]) => {
        if (!active) return;
        setVolApps(v);
        setMemberships(m);
        setInvitations(i);
        setCentres(c);
        setShelters(s);
        setOrgError(null);
        setLoadingOrgData(false);
      },
      (err: unknown) => {
        if (!active) return;
        setOrgError(
          err instanceof ApiError
            ? err.message
            : "Unable to load NGO workspace data."
        );
        setLoadingOrgData(false);
      }
    );

    return () => {
      active = false;
    };
  }, [session.status, session.accessToken, selectedOrgId]);

  const effectiveInviteScopeId =
    inviteRole === "NGO_ADMIN" || inviteRole === "VOLUNTEER"
      ? "ORGANISATION"
      : inviteScopeId ||
        (inviteRole === "CENTRE_MANAGER"
          ? centres[0]?.centreId ?? ""
          : shelters[0]?.shelterId ?? "");

  async function handleIssueInvite(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session.accessToken || !selectedOrgId) return;
    setOrgError(null);
    setActionNotice(null);
    setIssuedToken(null);
    setIssuingInvite(true);

    try {
      const res = await issueInvitation(session.accessToken, selectedOrgId, {
        email: inviteEmail.trim(),
        role: inviteRole,
        scopeId: effectiveInviteScopeId
      });
      setIssuedToken(res.inviteToken);
      setInviteEmail("");
      setActionNotice(
        `24-hour invitation created for ${res.invitation.email} (${res.invitation.role}). Delivery status: ${res.invitation.deliveryStatus}.`
      );
      await loadOrgWorkspace(session.accessToken, selectedOrgId);
    } catch (err) {
      setOrgError(
        err instanceof ApiError ? err.message : "Failed to create invitation."
      );
    } finally {
      setIssuingInvite(false);
    }
  }

  async function handleCreateLocation(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session.accessToken || !selectedOrgId) return;
    setOrgError(null);
    setActionNotice(null);
    setSavingLoc(true);

    try {
      if (setupKind === "CENTRE") {
        await createOrganisationCentre(session.accessToken, selectedOrgId, {
          name: locName.trim(),
          address: locAddress.trim(),
          city: locCity.trim()
        });
        setActionNotice("Collection centre created.");
      } else {
        await createOrganisationShelter(session.accessToken, selectedOrgId, {
          name: locName.trim(),
          address: locAddress.trim(),
          city: locCity.trim()
        });
        setActionNotice("Shelter created (kept private to NGO members).");
      }
      setLocName("");
      setLocAddress("");
      setLocCity("");
      await loadOrgWorkspace(session.accessToken, selectedOrgId);
    } catch (err) {
      setOrgError(
        err instanceof ApiError ? err.message : "Unable to save location."
      );
    } finally {
      setSavingLoc(false);
    }
  }

  async function handleVolunteerDecision(
    applicationId: string,
    decision: "APPROVE" | "REJECT"
  ) {
    if (!session.accessToken || !selectedOrgId) return;
    setOrgError(null);
    setActionNotice(null);
    try {
      await reviewVolunteerApplication(
        session.accessToken,
        selectedOrgId,
        applicationId,
        { decision }
      );
      setActionNotice(`Volunteer application ${decision.toLowerCase()}d.`);
      await loadOrgWorkspace(session.accessToken, selectedOrgId);
    } catch (err) {
      setOrgError(
        err instanceof ApiError ? err.message : "Volunteer review failed."
      );
    }
  }

  async function handleMembershipStatus(
    membershipId: string,
    nextStatus: "ACTIVE" | "SUSPENDED" | "REVOKED"
  ) {
    if (!session.accessToken || !selectedOrgId) return;
    setOrgError(null);
    setActionNotice(null);
    try {
      await updateOrganisationMembershipStatus(
        session.accessToken,
        selectedOrgId,
        membershipId,
        { status: nextStatus }
      );
      setActionNotice(`Membership updated to ${nextStatus}.`);
      await loadOrgWorkspace(session.accessToken, selectedOrgId);
    } catch (err) {
      setOrgError(
        err instanceof ApiError ? err.message : "Membership update failed."
      );
    }
  }

  const sidebar = (
    <nav aria-label="NGO Admin navigation" className="flex flex-col gap-wb-xs">
      <Link
        href="/ngo/volunteers"
        className="flex items-center gap-wb-sm rounded-btn bg-primary-blue px-wb-md py-wb-sm text-label-md text-on-primary-blue"
      >
        <Users size={ICON_SIZES.ui} aria-hidden="true" />
        <span>Onboarding, Invites &amp; Roster</span>
      </Link>
      <Link
        href="/workspaces"
        className="flex items-center gap-wb-sm rounded-btn px-wb-md py-wb-sm text-label-md text-light-on-surface-muted hover:bg-light-surface-subtle"
      >
        <ArrowLeftRight size={ICON_SIZES.ui} aria-hidden="true" />
        <span>Switch Workspace</span>
      </Link>
    </nav>
  );

  const sidebarFooter = (
    <button
      type="button"
      onClick={() => {
        void clearSession().then(() => {
          router.push("/login?signedOut=1");
        });
      }}
      className="flex w-full items-center gap-wb-sm rounded-btn px-wb-md py-wb-sm text-left text-label-md text-raspberry-pink hover:bg-raspberry-tint"
    >
      <LogOut size={ICON_SIZES.ui} aria-hidden="true" />
      <span>Sign Out</span>
    </button>
  );

  return (
    <DashboardShell
      sidebar={sidebar}
      sidebarFooter={sidebarFooter}
      headerRight={
        <div className="flex items-center gap-wb-sm">
          <StatusPill tone="primary" icon={Building2} label="NGO Admin" />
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
        <div className="flex flex-col gap-wb-xs">
          <span className="text-label-sm uppercase tracking-wider text-primary-blue">
            Organisation Onboarding &amp; Access Control
          </span>
          <h1 className="text-display-lg-mobile lg:text-display-lg text-light-on-surface">
            NGO Roster, Invitations &amp; Facilities
          </h1>
        </div>

        {session.status === "loading" ? (
          <Card padding="feature">
            <div className="flex items-center gap-wb-md text-body-md text-light-on-surface-muted">
              <Loader2
                size={ICON_SIZES.header}
                className="animate-spin text-primary-blue"
                aria-hidden="true"
              />
              <span>Loading NGO workspace...</span>
            </div>
          </Card>
        ) : !selectedOrgId ? (
          <AlertBanner
            tone="warning"
            icon={ShieldAlert}
            title="No Active NGO Admin Membership"
          >
            <p>
              You do not currently hold an active{" "}
              <code className="font-mono">NGO_ADMIN</code> membership. Only
              Super Admin approval of an NGO application grants NGO Admin
              access.
            </p>
            <Link
              href="/workspaces"
              className="mt-wb-xs inline-block text-label-md text-primary-blue underline"
            >
              Return to Workspaces
            </Link>
          </AlertBanner>
        ) : (
          <>
            {orgError ? (
              <AlertBanner tone="error" icon={AlertCircle} title="Action error">
                {orgError}
              </AlertBanner>
            ) : null}
            {actionNotice ? (
              <AlertBanner tone="success" icon={CheckCircle2}>
                {actionNotice}
              </AlertBanner>
            ) : null}

            {/* Issued one-time invitation token card */}
            {issuedToken ? (
              <Card
                padding="standard"
                elevation="elevated"
                spacing="tight"
                className="border-bright-blue"
              >
                <div className="flex flex-wrap items-center justify-between gap-wb-sm">
                  <span className="text-title-md text-light-on-surface">
                    One-Time Invitation Token (24h TTL — copy manually)
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="compact"
                    onClick={() => {
                      void navigator.clipboard?.writeText(issuedToken);
                    }}
                    className="gap-wb-xs"
                  >
                    <Copy size={ICON_SIZES.badge} aria-hidden="true" />
                    <span>Copy Token</span>
                  </Button>
                </div>
                <p className="break-all rounded-default border border-light-border bg-light-surface-subtle p-wb-sm font-mono text-body-sm text-light-on-surface">
                  {issuedToken}
                </p>
                <p className="text-body-sm text-light-on-surface-muted">
                  Share securely with the invited user to redeem at{" "}
                  <code className="font-mono">/invitations/accept</code>. This
                  token is hashed on the server and cannot be viewed again.
                </p>
              </Card>
            ) : null}

            <div className="grid grid-cols-1 gap-wb-lg xl:grid-cols-2">
              {/* Issue 24h Scoped Invitation */}
              <Card padding="standard" elevation="default" spacing="tight">
                <div className="flex items-center gap-wb-sm">
                  <UserPlus
                    size={ICON_SIZES.header}
                    className="text-primary-blue"
                    aria-hidden="true"
                  />
                  <h2 className="text-title-lg text-light-on-surface">
                    Issue 24-Hour Scoped Invitation
                  </h2>
                </div>
                <form
                  onSubmit={handleIssueInvite}
                  className="flex flex-col gap-wb-base"
                >
                  <FormField>
                    <FormLabel htmlFor="inv-email">Invitee email</FormLabel>
                    <Input
                      id="inv-email"
                      type="email"
                      required
                      placeholder="manager@example.org"
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                    />
                  </FormField>

                  <FormField>
                    <FormLabel htmlFor="inv-role">Role</FormLabel>
                    <select
                      id="inv-role"
                      value={inviteRole}
                      onChange={(e) =>
                        setInviteRole(e.target.value as InvitableRole)
                      }
                      className="w-full rounded-default border border-light-border bg-light-surface px-wb-base py-wb-md text-body-md text-light-on-surface"
                    >
                      <option value="VOLUNTEER">Volunteer</option>
                      <option value="CENTRE_MANAGER">
                        Collection Centre Manager
                      </option>
                      <option value="SHELTER_MANAGER">Shelter Manager</option>
                      <option value="NGO_ADMIN">Co-Admin (NGO Admin)</option>
                    </select>
                  </FormField>

                  {inviteRole === "CENTRE_MANAGER" ||
                  inviteRole === "SHELTER_MANAGER" ? (
                    <FormField>
                      <FormLabel htmlFor="inv-scope">
                        {inviteRole === "CENTRE_MANAGER"
                          ? "Target Collection Centre"
                          : "Target Shelter"}
                      </FormLabel>
                      <select
                        id="inv-scope"
                        value={effectiveInviteScopeId}
                        onChange={(e) => setInviteScopeId(e.target.value)}
                        className="w-full rounded-default border border-light-border bg-light-surface px-wb-base py-wb-md text-body-md text-light-on-surface"
                      >
                        {(inviteRole === "CENTRE_MANAGER"
                          ? centres.map((c) => ({
                              id: c.centreId,
                              label: `${c.name} (${c.city})`
                            }))
                          : shelters.map((s) => ({
                              id: s.shelterId,
                              label: `${s.name} (${s.city})`
                            }))
                        ).map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </FormField>
                  ) : null}

                  <Button
                    type="submit"
                    variant="default"
                    size="action"
                    disabled={issuingInvite || !effectiveInviteScopeId}
                  >
                    {issuingInvite ? "Issuing..." : "Generate 24h Invite"}
                  </Button>
                </form>
              </Card>

              {/* Setup Collection Centre / Shelter */}
              <Card padding="standard" elevation="default" spacing="tight">
                <div className="flex items-center gap-wb-sm">
                  {setupKind === "CENTRE" ? (
                    <Warehouse
                      size={ICON_SIZES.header}
                      className="text-primary-blue"
                      aria-hidden="true"
                    />
                  ) : (
                    <Home
                      size={ICON_SIZES.header}
                      className="text-deep-berry"
                      aria-hidden="true"
                    />
                  )}
                  <h2 className="text-title-lg text-light-on-surface">
                    Register Collection Centre or Shelter
                  </h2>
                </div>
                <form
                  onSubmit={handleCreateLocation}
                  className="flex flex-col gap-wb-base"
                >
                  <FormField>
                    <FormLabel htmlFor="loc-kind">Facility type</FormLabel>
                    <select
                      id="loc-kind"
                      value={setupKind}
                      onChange={(e) =>
                        setSetupKind(e.target.value as "CENTRE" | "SHELTER")
                      }
                      className="w-full rounded-default border border-light-border bg-light-surface px-wb-base py-wb-md text-body-md text-light-on-surface"
                    >
                      <option value="CENTRE">Collection Centre</option>
                      <option value="SHELTER">
                        Shelter (Private Operational Record)
                      </option>
                    </select>
                  </FormField>
                  <FormField>
                    <FormLabel htmlFor="loc-name">Name</FormLabel>
                    <Input
                      id="loc-name"
                      required
                      value={locName}
                      onChange={(e) => setLocName(e.target.value)}
                      placeholder="Central Blanket Hub"
                    />
                  </FormField>
                  <div className="grid grid-cols-1 gap-wb-sm sm:grid-cols-2">
                    <FormField>
                      <FormLabel htmlFor="loc-addr">Address</FormLabel>
                      <Input
                        id="loc-addr"
                        required
                        value={locAddress}
                        onChange={(e) => setLocAddress(e.target.value)}
                        placeholder="12 Relief Marg"
                      />
                    </FormField>
                    <FormField>
                      <FormLabel htmlFor="loc-city">City</FormLabel>
                      <Input
                        id="loc-city"
                        required
                        value={locCity}
                        onChange={(e) => setLocCity(e.target.value)}
                        placeholder="Mumbai"
                      />
                    </FormField>
                  </div>
                  <Button
                    type="submit"
                    variant="outline"
                    size="action"
                    disabled={savingLoc}
                  >
                    {savingLoc
                      ? "Saving..."
                      : `Add ${setupKind === "CENTRE" ? "Centre" : "Shelter"}`}
                  </Button>
                </form>
              </Card>
            </div>

            {/* Volunteer Applications */}
            <Card padding="standard" elevation="default" spacing="tight">
              <h2 className="text-title-lg text-light-on-surface">
                Volunteer Applications ({volApps.length})
              </h2>
              {loadingOrgData ? (
                <p className="text-body-sm text-light-on-surface-muted">
                  Loading...
                </p>
              ) : volApps.length === 0 ? (
                <p className="text-body-sm text-light-on-surface-muted">
                  No volunteer applications submitted to this NGO yet.
                </p>
              ) : (
                <ul className="flex flex-col gap-wb-sm">
                  {volApps.map((app) => (
                    <li
                      key={app.applicationId}
                      className="flex flex-wrap items-center justify-between gap-wb-md rounded-md border border-light-border bg-light-surface-subtle p-wb-base"
                    >
                      <div>
                        <p className="text-title-md text-light-on-surface">
                          User: {app.userId}
                        </p>
                        <p className="text-body-sm text-light-on-surface-muted">
                          {app.availability} • {app.transport ?? "Standard"}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-wb-sm">
                        <StatusPill
                          tone={
                            app.status === "APPROVED"
                              ? "success"
                              : app.status === "REJECTED"
                                ? "urgent"
                                : "amber"
                          }
                          label={app.status}
                        />
                        {app.status === "PENDING" ? (
                          <>
                            <Button
                              type="button"
                              variant="default"
                              size="compact"
                              onClick={() =>
                                void handleVolunteerDecision(
                                  app.applicationId,
                                  "APPROVE"
                                )
                              }
                            >
                              Approve
                            </Button>
                            <Button
                              type="button"
                              variant="destructive-outline"
                              size="compact"
                              onClick={() =>
                                void handleVolunteerDecision(
                                  app.applicationId,
                                  "REJECT"
                                )
                              }
                            >
                              Reject
                            </Button>
                          </>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            {/* Organisation Memberships + Invitations */}
            <div className="grid grid-cols-1 gap-wb-lg xl:grid-cols-2">
              <Card padding="standard" elevation="default" spacing="tight">
                <h2 className="text-title-lg text-light-on-surface">
                  Memberships ({memberships.length})
                </h2>
                <ul className="flex flex-col gap-wb-sm">
                  {memberships.map((m) => (
                    <li
                      key={m.membershipId}
                      className="flex flex-wrap items-center justify-between gap-wb-sm rounded-md border border-light-border bg-light-surface-subtle p-wb-sm"
                    >
                      <div>
                        <p className="text-label-md text-light-on-surface">
                          {m.role} ({m.scopeId})
                        </p>
                        <p className="text-body-sm text-light-on-surface-muted">
                          User: {m.userId}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-wb-xs">
                        <StatusPill
                          tone={
                            m.status === "ACTIVE"
                              ? "success"
                              : m.status === "REVOKED" ||
                                  m.status === "SUSPENDED"
                                ? "urgent"
                                : "amber"
                          }
                          label={m.status}
                        />
                        {m.status === "ACTIVE" ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="compact"
                            onClick={() =>
                              void handleMembershipStatus(
                                m.membershipId,
                                "SUSPENDED"
                              )
                            }
                          >
                            Suspend
                          </Button>
                        ) : m.status === "SUSPENDED" ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="compact"
                            onClick={() =>
                              void handleMembershipStatus(
                                m.membershipId,
                                "ACTIVE"
                              )
                            }
                          >
                            Reactivate
                          </Button>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              </Card>

              <Card padding="standard" elevation="default" spacing="tight">
                <h2 className="text-title-lg text-light-on-surface">
                  Issued Invitations ({invitations.length})
                </h2>
                {invitations.length === 0 ? (
                  <p className="text-body-sm text-light-on-surface-muted">
                    No invitations created yet.
                  </p>
                ) : (
                  <ul className="flex flex-col gap-wb-sm">
                    {invitations.map((inv) => (
                      <li
                        key={inv.inviteId}
                        className="flex flex-wrap items-center justify-between gap-wb-sm rounded-md border border-light-border bg-light-surface-subtle p-wb-sm"
                      >
                        <div>
                          <p className="text-label-md text-light-on-surface">
                            {inv.email} • {inv.role}
                          </p>
                          <p className="text-body-sm text-light-on-surface-muted">
                            Expires{" "}
                            <span className="text-numeric">
                              {new Date(inv.expiresAt).toLocaleString()}
                            </span>
                          </p>
                        </div>
                        <StatusPill
                          tone={
                            inv.status === "ACCEPTED"
                              ? "success"
                              : inv.status === "REVOKED"
                                ? "urgent"
                                : "amber"
                          }
                          label={inv.status}
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>
          </>
        )}
      </DashboardContent>
    </DashboardShell>
  );
}

export default function NgoVolunteersPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-light-surface-subtle text-body-md text-light-on-surface-muted">
          Loading NGO Admin workspace...
        </div>
      }
    >
      <NgoAdminContent />
    </React.Suspense>
  );
}
