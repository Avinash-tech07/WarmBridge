"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeftRight,
  ClipboardCheck,
  Loader2,
  LogOut,
  ShieldCheck
} from "lucide-react";
import { useAuthenticatedSession } from "@/components/auth/session-header";
import { DashboardShell } from "@/components/layout/app-shell";
import { DashboardContent } from "@/components/layout/containers";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { StatusPill } from "@/components/shared/status-pill";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SearchInput } from "@/components/ui/input";
import { ApiError } from "@/lib/api-client";
import {
  fetchAdminOrganisations,
  type OrganisationApplication,
  type OrganisationStatus
} from "@/lib/onboarding-api";
import { clearSession } from "@/lib/session";
import { cn } from "@/lib/utils";

const STATUS_TABS: Array<{ key: "ALL" | OrganisationStatus; label: string }> = [
  { key: "ALL", label: "All Applications" },
  { key: "PENDING_REVIEW", label: "Pending Review" },
  { key: "NEEDS_INFO", label: "Needs Info" },
  { key: "APPROVED", label: "Approved" },
  { key: "REJECTED", label: "Rejected" },
  { key: "SUSPENDED", label: "Suspended" }
];

export default function AdminApplicationsQueuePage() {
  const router = useRouter();
  const session = useAuthenticatedSession();
  const isSuperAdmin = (session.memberships ?? []).some(
    (m) => m.role === "SUPER_ADMIN" && m.status === "ACTIVE"
  );

  const [statusTab, setStatusTab] = React.useState<"ALL" | OrganisationStatus>(
    "ALL"
  );
  const [search, setSearch] = React.useState("");
  const [orgs, setOrgs] = React.useState<OrganisationApplication[]>([]);
  const [loading, setLoading] = React.useState(false);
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

    void fetchAdminOrganisations(
      session.accessToken,
      statusTab === "ALL" ? undefined : statusTab
    ).then(
      (items) => {
        if (!active) return;
        setOrgs(items);
        setError(null);
        setLoading(false);
      },
      (err: unknown) => {
        if (!active) return;
        setError(
          err instanceof ApiError
            ? err.message
            : "Unable to load NGO applications."
        );
        setLoading(false);
      }
    );

    return () => {
      active = false;
    };
  }, [session.status, session.accessToken, isSuperAdmin, statusTab]);

  const filtered = orgs.filter((o) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      o.name.toLowerCase().includes(q) ||
      o.organisationId.toLowerCase().includes(q) ||
      o.representative.toLowerCase().includes(q)
    );
  });

  const sidebar = (
    <nav
      aria-label="Super Admin navigation"
      className="flex flex-col gap-wb-xs"
    >
      <Link
        href="/admin/applications"
        className="flex items-center gap-wb-sm rounded-btn bg-primary-blue px-wb-md py-wb-sm text-label-md text-on-primary-blue"
      >
        <ClipboardCheck size={ICON_SIZES.ui} aria-hidden="true" />
        <span>NGO Applications</span>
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
        <StatusPill tone="berry" icon={ShieldCheck} label="Super Admin" />
      }
    >
      <DashboardContent>
        <div>
          <p className="text-label-sm text-deep-berry">
            Platform Administration &gt; NGO Applications
          </p>
          <h1 className="text-display-lg-mobile lg:text-display-lg text-light-on-surface">
            NGO Application Review Queue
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
              <span>Checking Super Admin authorization...</span>
            </div>
          </Card>
        ) : !isSuperAdmin ? (
          <AlertBanner
            tone="error"
            icon={AlertCircle}
            title="Super Admin access required"
          >
            Platform review routes are restricted to bootstrapped{" "}
            <code className="font-mono">SUPER_ADMIN</code> identities.
          </AlertBanner>
        ) : (
          <>
            <div className="flex flex-wrap gap-wb-xs" role="tablist">
              {STATUS_TABS.map((tab) => {
                const active = statusTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setLoading(true);
                      setStatusTab(tab.key);
                    }}
                    className={cn(
                      "rounded-btn px-wb-md py-wb-xs text-label-sm transition-colors",
                      active
                        ? "bg-primary-blue text-on-primary-blue"
                        : "border border-light-border bg-light-surface text-light-on-surface-muted hover:text-light-on-surface"
                    )}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <Card padding="compact" elevation="default">
              <SearchInput
                placeholder="Search by organisation name, ID, or representative..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search NGO applications"
              />
            </Card>

            {error ? (
              <AlertBanner tone="error" icon={AlertCircle}>
                {error}
              </AlertBanner>
            ) : loading ? (
              <Card padding="standard">
                <p className="text-body-sm text-light-on-surface-muted">
                  Loading NGO review queue...
                </p>
              </Card>
            ) : filtered.length === 0 ? (
              <Card padding="standard">
                <p className="text-body-sm text-light-on-surface-muted">
                  No NGO applications match the current filter.
                </p>
              </Card>
            ) : (
              <Card padding="none" elevation="default" className="overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="border-b border-light-border bg-light-surface-subtle text-label-sm text-light-on-surface-muted">
                        <th className="px-wb-base py-wb-md">Organisation</th>
                        <th className="px-wb-base py-wb-md">Representative</th>
                        <th className="px-wb-base py-wb-md">Submitted</th>
                        <th className="px-wb-base py-wb-md">Status</th>
                        <th className="px-wb-base py-wb-md text-right">
                          Action
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-light-border text-body-sm">
                      {filtered.map((org) => (
                        <tr key={org.organisationId}>
                          <td className="px-wb-base py-wb-md">
                            <p className="text-label-md text-light-on-surface">
                              {org.name}
                            </p>
                            <p className="text-body-sm text-light-on-surface-muted text-numeric">
                              {org.organisationId}
                            </p>
                          </td>
                          <td className="px-wb-base py-wb-md text-light-on-surface">
                            {org.representative}
                          </td>
                          <td className="px-wb-base py-wb-md text-light-on-surface-muted text-numeric">
                            {new Date(org.createdAt).toLocaleDateString()}
                          </td>
                          <td className="px-wb-base py-wb-md">
                            <StatusPill
                              tone={
                                org.status === "APPROVED"
                                  ? "success"
                                  : org.status === "NEEDS_INFO"
                                    ? "info"
                                    : org.status === "REJECTED" ||
                                        org.status === "SUSPENDED"
                                      ? "urgent"
                                      : "amber"
                              }
                              label={org.status}
                            />
                          </td>
                          <td className="px-wb-base py-wb-md text-right">
                            <Link
                              href={`/admin/applications/${encodeURIComponent(
                                org.organisationId
                              )}`}
                              className={buttonVariants({
                                variant: "outline",
                                size: "compact"
                              })}
                            >
                              Inspect
                            </Link>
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
