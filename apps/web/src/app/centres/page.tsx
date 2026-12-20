"use client";
import DonorPledgePage from "../donor/pledge/page";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  BadgeCheck,
  Building2,
  ClipboardCheck,
  KeyRound,
  Loader2,
  MapPin,
  Search,
  ShieldCheck,
  Warehouse
} from "lucide-react";
import { useOptionalAuthSession } from "@/components/auth/auth-session-provider";
import { PublicFooter } from "@/components/layout/public-footer";
import { PublicHeader } from "@/components/layout/public-header";
import { PublicPageContainer } from "@/components/layout/containers";
import { AlertBanner } from "@/components/shared/alert-banner";
import { EmptyState } from "@/components/shared/empty-state";
import { ICON_SIZES } from "@/components/shared/icon";
import { StatusPill } from "@/components/shared/status-pill";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { PublicCentreSummary } from "@/lib/donations-api";
import {
  formatRoleDisplayName,
  resolveEffectiveAccountCapabilities
} from "@/lib/effective-role";
import { publicEnv } from "@/lib/env";
import { fetchFilteredPublicCentres } from "@/lib/platform-api";

export default function PublicCentresDirectoryPage() {
  const sharedAuth = useOptionalAuthSession();
  const authStatus = sharedAuth?.state.status ?? "unauthenticated";
  const caps = resolveEffectiveAccountCapabilities(
    sharedAuth?.state.status === "authenticated"
      ? sharedAuth.state.memberships
      : []
  );
  const showDonorOnboardingCtas =
    authStatus !== "loading" &&
    !(authStatus === "authenticated" && caps.hasSpecializedRole);
  const localDonor=authStatus==="authenticated"&&!caps.hasSpecializedRole;
  const apiConfigured = !localDonor && Boolean(publicEnv.isApiConfigured);
  const [centres, setCentres] = React.useState<PublicCentreSummary[]>([]);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [cityFilter, setCityFilter] = React.useState("");
  const [loading, setLoading] = React.useState(apiConfigured);
  const [error, setError] = React.useState<string | null>(() =>
    apiConfigured
      ? null
      : "Backend not connected yet. Public collection centre listings become live once NEXT_PUBLIC_API_BASE_URL points to the deployed WarmBridge AWS API."
  );

  const loadDirectory = React.useCallback(
    async (q?: string, city?: string) => {
      if (!apiConfigured) {
        setCentres([]);
        setError(
          "Backend not connected yet. Public collection centre listings become live once NEXT_PUBLIC_API_BASE_URL points to the deployed WarmBridge AWS API."
        );
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const res = await fetchFilteredPublicCentres({
          q: q?.trim() || undefined,
          city: city?.trim() || undefined,
          limit: 60
        });
        setCentres(res.items);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Public collection centre directory is currently unavailable."
        );
        setCentres([]);
      } finally {
        setLoading(false);
      }
    },
    [apiConfigured]
  );

  React.useEffect(() => {
    if (!apiConfigured) return;
    let active = true;
    void fetchFilteredPublicCentres({ limit: 60 }).then(
      (res) => {
        if (!active) return;
        setCentres(res.items);
        setError(null);
        setLoading(false);
      },
      (err: unknown) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Public collection centre directory is currently unavailable."
        );
        setCentres([]);
        setLoading(false);
      }
    );
    return () => {
      active = false;
    };
  }, [apiConfigured]);

  if(localDonor)return <DonorPledgePage/>;
  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    void loadDirectory(searchQuery, cityFilter);
  }

  return (
    <div className="flex min-h-screen flex-col bg-light-surface-subtle text-light-on-surface">
      <PublicHeader />

      <main className="flex-1">
        <section className="border-b border-light-border bg-light-surface py-wb-2xl lg:py-wb-3xl">
          <PublicPageContainer className="flex flex-col gap-wb-xl">
            <div className="flex flex-col justify-between gap-wb-lg lg:flex-row lg:items-end">
              <div className="flex max-w-2xl flex-col gap-wb-sm">
                <span className="text-label-sm uppercase tracking-wider text-primary-blue">
                  Verified Relief Network
                </span>
                <h1 className="text-display-lg-mobile lg:text-display-lg text-light-on-surface">
                  Approved Collection Centres
                </h1>
                <p className="text-body-lg text-light-on-surface-muted">
                  Browse verified winter-relief NGOs and active collection
                  centres accepting physical blanket donations.
                </p>
              </div>
              <div className="flex flex-wrap gap-wb-sm">
                {showDonorOnboardingCtas ? (
                  <>
                    <Link
                      href="/donor/pledge"
                      className={buttonVariants({
                        variant: "default",
                        size: "action"
                      })}
                    >
                      Donate Blankets
                    </Link>
                    <Link
                      href="/ngo/apply"
                      className={buttonVariants({
                        variant: "outline",
                        size: "action"
                      })}
                    >
                      <Building2 size={ICON_SIZES.ui} aria-hidden="true" />
                      <span>Register Your NGO</span>
                    </Link>
                  </>
                ) : authStatus === "authenticated" && caps.hasSpecializedRole ? (
                  <Link
                    href={caps.defaultWorkspaceHref}
                    className={buttonVariants({
                      variant: "default",
                      size: "action"
                    })}
                  >
                    <span>
                      Open {formatRoleDisplayName(caps.effectiveAccountRole)}{" "}
                      Workspace
                    </span>
                  </Link>
                ) : null}
              </div>
            </div>

            <form
              onSubmit={handleSearchSubmit}
              className="flex flex-col gap-wb-base rounded-lg border border-light-border bg-light-surface-subtle p-wb-base lg:flex-row lg:items-center lg:p-wb-lg"
            >
              <label className="relative flex-1">
                <Search
                  size={ICON_SIZES.ui}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-light-on-surface-muted"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search by NGO name, collection centre, or city..."
                  className="w-full rounded-default border border-light-border bg-light-surface py-wb-sm pl-10 pr-wb-md text-body-md text-light-on-surface"
                />
              </label>
              <input
                type="text"
                value={cityFilter}
                onChange={(e) => setCityFilter(e.target.value)}
                placeholder="City (e.g., Mumbai)"
                className="rounded-default border border-light-border bg-light-surface px-wb-md py-wb-sm text-body-md text-light-on-surface lg:w-52"
              />
              <Button type="submit" variant="default" size="action">
                Filter Centres
              </Button>
            </form>
          </PublicPageContainer>
        </section>

        <section className="border-b border-light-border bg-light-surface-subtle py-wb-lg">
          <PublicPageContainer className="grid grid-cols-1 gap-wb-lg md:grid-cols-3">
            <div className="flex items-center gap-wb-md">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-primary-tint text-primary-blue">
                <BadgeCheck size={ICON_SIZES.header} aria-hidden="true" />
              </div>
              <div>
                <p className="text-title-md text-light-on-surface">
                  Super Admin Vetted NGOs
                </p>
                <p className="text-body-sm text-light-on-surface-muted">
                  Only APPROVED partner organisations appear here
                </p>
              </div>
            </div>
            <div className="flex items-center gap-wb-md">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-bright-blue-tint text-on-bright-blue-tint">
                <ClipboardCheck size={ICON_SIZES.header} aria-hidden="true" />
              </div>
              <div>
                <p className="text-title-md text-light-on-surface">
                  Inspected Blanket Intake
                </p>
                <p className="text-body-sm text-light-on-surface-muted">
                  Blankets only enter inventory after physical inspection
                </p>
              </div>
            </div>
            <div className="flex items-center gap-wb-md">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-berry-tint text-deep-berry">
                <KeyRound size={ICON_SIZES.header} aria-hidden="true" />
              </div>
              <div>
                <p className="text-title-md text-light-on-surface">
                  Shelter Privacy Protected
                </p>
                <p className="text-body-sm text-light-on-surface-muted">
                  Shelter addresses & internal contacts remain private
                </p>
              </div>
            </div>
          </PublicPageContainer>
        </section>

        <section className="py-wb-2xl lg:py-wb-3xl">
          <PublicPageContainer>
            {loading ? (
              <Card padding="feature" className="flex items-center gap-wb-md">
                <Loader2
                  size={ICON_SIZES.header}
                  className="animate-spin text-primary-blue"
                  aria-hidden="true"
                />
                <span className="text-body-md text-light-on-surface-muted">
                  Loading approved collection centres...
                </span>
              </Card>
            ) : error ? (
              <AlertBanner
                tone="error"
                icon={AlertCircle}
                title="Directory Unavailable"
              >
                <p>{error}</p>
                <Button
                  type="button"
                  variant="outline"
                  size="compact"
                  onClick={() => void loadDirectory(searchQuery, cityFilter)}
                  className="mt-wb-sm"
                >
                  Retry
                </Button>
              </AlertBanner>
            ) : centres.length === 0 ? (
              <Card padding="feature">
                <EmptyState
                  icon={Warehouse}
                  title="No active collection centres published yet"
                  description="Approved NGOs with active collection centres appear here once live database storage is populated."
                  actionLabel={
                    showDonorOnboardingCtas
                      ? "Apply to Onboard an NGO"
                      : undefined
                  }
                  actionHref={showDonorOnboardingCtas ? "/ngo/apply" : undefined}
                />
              </Card>
            ) : (
              <div className="grid grid-cols-1 gap-wb-lg md:grid-cols-2 lg:grid-cols-3">
                {centres.map((centre) => (
                  <Card
                    key={centre.centreId}
                    padding="standard"
                    className="flex flex-col justify-between gap-wb-md"
                  >
                    <div className="flex flex-col gap-wb-sm">
                      <div className="flex items-start justify-between gap-wb-sm">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-primary-tint text-primary-blue">
                          <ShieldCheck
                            size={ICON_SIZES.header}
                            aria-hidden="true"
                          />
                        </div>
                        <StatusPill tone="success" label="Active Centre" />
                      </div>
                      <div>
                        <p className="text-label-sm text-primary-blue">
                          {centre.organisationName || centre.organisationId}
                        </p>
                        <h2 className="mt-wb-xs text-title-lg text-light-on-surface">
                          {centre.name}
                        </h2>
                      </div>
                      <p className="flex items-start gap-wb-xs text-body-sm text-light-on-surface-muted">
                        <MapPin
                          size={ICON_SIZES.badge}
                          className="mt-0.5 shrink-0"
                          aria-hidden="true"
                        />
                        <span>
                          {centre.address}, {centre.city}
                        </span>
                      </p>
                    </div>

                    <div className="flex items-center justify-between border-t border-light-border pt-wb-md">
                      <span className="text-label-sm text-light-on-surface-muted">
                        Blankets Accepted
                      </span>
                      {showDonorOnboardingCtas ? (
                        <Link
                          href="/donor/pledge"
                          className={buttonVariants({
                            variant: "outline",
                            size: "compact"
                          })}
                        >
                          Pledge Blankets
                        </Link>
                      ) : (
                        <StatusPill tone="primary" label="Verified Hub" />
                      )}
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </PublicPageContainer>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}
