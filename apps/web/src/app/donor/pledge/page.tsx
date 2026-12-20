"use client";
import {LocationPrompt,LiveMap,Directions,type Point} from "@/components/live/map";
import {request} from "@/components/live/realtime";
type Nearby=PublicCentreItem&{location:Point;distanceKm:number};

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  Info,
  Loader2,
  MapPin,
  PackagePlus
} from "lucide-react";
import { useAuthenticatedSession } from "@/components/auth/session-header";
import { DonorOnlyRouteGuard } from "@/components/auth/donor-only-gate";
import { DonorSidebar } from "@/components/donations/role-sidebars";
import { DashboardShell } from "@/components/layout/app-shell";
import {
  DashboardContent,
  DashboardPanelGrid
} from "@/components/layout/containers";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { StatusPill } from "@/components/shared/status-pill";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  FormError,
  FormField,
  FormLabel,
  Input
} from "@/components/ui/input";
import {
  createBlanketPledge,
  createClientIdempotencyKey,

  validateBlanketPledgeInput
} from "@/lib/donations-api";
import type { PublicCentreItem } from "@/lib/onboarding-api";
import { resolveEffectiveAccountCapabilities } from "@/lib/effective-role";
import { cn } from "@/lib/utils";

export default function DonorPledgePage() {
  const router = useRouter();
  const session = useAuthenticatedSession();
  const caps = resolveEffectiveAccountCapabilities(session.memberships);

  const [centres, setCentres] = React.useState<Nearby[]>([]);
  const [origin,choose]=React.useState<Point>();
  const [centresLoaded, setCentresLoaded] = React.useState(false);
  const [centresError, setCentresError] = React.useState<string | null>(null);

  const [selectedOrgId, setSelectedOrgId] = React.useState("");
  const [selectedCentreId, setSelectedCentreId] = React.useState("");
  const [pledgedQtyRaw, setPledgedQtyRaw] = React.useState("10");

  const [validationError, setValidationError] = React.useState<string | null>(
    null
  );
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const idempotencyKeyRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    let active = true;
    if(!origin||!session.accessToken||caps.hasSpecializedRole)return;
    void request<{items:Nearby[]}>(session.accessToken,"/centres/nearby",undefined,origin).then(x=>x.items).then(
      (items) => {
        if (!active) return;
        setCentres(items);
        if (items.length > 0) {
          const firstOrg = items[0]!.organisationId;
          setSelectedOrgId((prev) => prev || firstOrg);
          setSelectedCentreId((prev) => prev || items[0]!.centreId);
        }
        setCentresError(null);
        setCentresLoaded(true);
      },
      (err: unknown) => {
        if (!active) return;
        setCentresError(
          err instanceof Error
            ? err.message
            : "Unable to load approved collection centres."
        );
        setCentresLoaded(true);
      }
    );

    return () => {
      active = false;
    };
  }, [origin,session.accessToken,caps.hasSpecializedRole]);

  const organisations = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const centre of centres) {
      if (!map.has(centre.organisationId)) {
        map.set(
          centre.organisationId,
          centre.organisationName || centre.organisationId
        );
      }
    }
    return [...map.entries()].map(([organisationId, name]) => ({
      organisationId,
      name
    }));
  }, [centres]);

  const orgCentres = React.useMemo(
    () => centres.filter((c) => c.organisationId === selectedOrgId),
    [centres, selectedOrgId]
  );

  const selectedCentre = orgCentres.find(
    (c) => c.centreId === selectedCentreId
  );

  function handleOrgChange(nextOrgId: string) {
    setSelectedOrgId(nextOrgId);
    const matching = centres.filter((c) => c.organisationId === nextOrgId);
    setSelectedCentreId(matching[0]?.centreId ?? "");
    idempotencyKeyRef.current = null;
    setValidationError(null);
    setSubmitError(null);
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!session.accessToken) return;

    const pledgedQty = Number(pledgedQtyRaw);
    const clientErr = validateBlanketPledgeInput({
      organisationId: selectedOrgId,
      centreId: selectedCentreId,
      category: "blankets",
      pledgedQty
    });
    if (clientErr) {
      setValidationError(clientErr);
      return;
    }

    setValidationError(null);
    setSubmitError(null);
    setSubmitting(true);

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = createClientIdempotencyKey();
    }

    try {
      const donation = await createBlanketPledge(
        session.accessToken,
        {
          organisationId: selectedOrgId,
          centreId: selectedCentreId,
          category: "blankets",
          origin,pledgedQty
        },
        idempotencyKeyRef.current
      );
      router.push(
        `/donor/confirmation?donationId=${encodeURIComponent(donation.donationId)}`
      );
    } catch (err: unknown) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : "Unable to submit blanket pledge right now."
      );
      setSubmitting(false);
    }
  }

  const nav = DonorSidebar({ activeRoute: "pledge" });

  if (session.status !== "authenticated" || caps.hasSpecializedRole) {
    return (
      <DonorOnlyRouteGuard
        session={session}
        actionTitle="Personal Blanket Pledges Restricted"
        actionDescription="Physical blanket pledge creation is only permitted for personal Donor accounts."
      >
        {null}
      </DonorOnlyRouteGuard>
    );
  }

  return (
    <DashboardShell
      sidebar={nav.sidebar}
      sidebarFooter={nav.footer}
      headerRight={
        <StatusPill tone="primary" label="Physical Blanket Pledge (MVP)" />
      }
    >
      <DashboardContent>
        <LocationPrompt choose={p=>{choose(p);setCentres([]);setCentresLoaded(false);setSelectedCentreId("");setSelectedOrgId("");idempotencyKeyRef.current=null}}/>
        {origin&&centres.length>0&&<section className="space-y-3">
          <h2 className="text-title-lg">Nearby collection centres</h2>
          <LiveMap selected={selectedCentreId} points={[{...origin,id:"me",label:"Selected location",kind:"user"},...centres.map(c=>({...c.location,id:c.centreId,label:c.name,kind:"centre" as const}))]} select={id=>{const c=centres.find(c=>c.centreId===id);if(c){handleOrgChange(c.organisationId);setSelectedCentreId(id)}}}/>
          {centres.map(c=><div key={c.centreId} className={"flex flex-wrap items-center justify-between gap-2 rounded-card border border-light-border p-3 "+(c.centreId===selectedCentreId?"bg-primary-tint":"bg-light-surface")}>
            <button className="flex-1 text-left text-body-sm" onClick={()=>{handleOrgChange(c.organisationId);setSelectedCentreId(c.centreId)}}><strong className="block text-primary-blue">{c.name} · {c.distanceKm.toFixed(2)} km</strong>{c.address}</button>
            <Directions to={c.location} label="Directions"/>
          </div>)}
        </section>}
        {!origin?null:!centresLoaded ? (
          <Card padding="feature" className="flex items-center gap-wb-md">
            <Loader2
              size={ICON_SIZES.header}
              className="animate-spin text-primary-blue"
              aria-hidden="true"
            />
            <span className="text-body-md text-light-on-surface-muted">
              Loading approved NGO collection centres...
            </span>
          </Card>
        ) : (
          <>
            <div className="flex flex-col gap-wb-xs">
              <p className="text-label-sm uppercase tracking-wider text-primary-blue">
                Donor Workspace • Step-by-Step Pledge
              </p>
              <h1 className="text-headline-lg-mobile lg:text-headline-lg text-light-on-surface">
                Pledge Physical Blankets
              </h1>
            </div>

            <AlertBanner
              tone="info"
              icon={Info}
              title="Drop-off Required Before Stock Updates"
            >
              You must deliver pledged blankets in person to the selected
              collection centre. Pledged quantities do not increase usable stock
              until inspected and accepted by a centre manager.
            </AlertBanner>

            {centresError ? (
              <AlertBanner
                tone="error"
                icon={AlertCircle}
                title="Unable to Load Approved Centres"
              >
                <p>{centresError}</p>
                <p className="mt-wb-xs text-body-sm">
                  Live pledge submission requires a configured backend API and
                  approved NGO collection centres.
                </p>
              </AlertBanner>
            ) : null}

            {submitError ? (
              <AlertBanner
                tone="error"
                icon={AlertCircle}
                title="Pledge Submission Failed"
              >
                {submitError}
              </AlertBanner>
            ) : null}

            <DashboardPanelGrid className="lg:grid-cols-12 items-start">
              <Card padding="feature" className="lg:col-span-7">
                {centres.length === 0 ? (
                  <div className="flex flex-col items-start gap-wb-sm">
                    <h2 className="text-title-lg text-light-on-surface">
                      No confirmed collection centres within 10 km
                    </h2>
                    <p className="text-body-sm text-light-on-surface-muted">
                      Try another current location or check back after a nearby centre confirms its address.
                    </p>
                    <Link
                      href="/donor"
                      className={buttonVariants({
                        variant: "outline",
                        size: "action"
                      })}
                    >
                      Return to Donor Dashboard
                    </Link>
                  </div>
                ) : (
                  <form
                    onSubmit={(e) => void handleSubmit(e)}
                    className="flex flex-col gap-wb-lg"
                    noValidate
                  >
                    <FormField>
                      <FormLabel htmlFor="pledge-org">
                        1. Select an approved NGO
                      </FormLabel>
                      <select
                        id="pledge-org"
                        value={selectedOrgId}
                        onChange={(e) => handleOrgChange(e.target.value)}
                        className="w-full rounded-default border border-light-border bg-light-surface px-wb-base py-wb-md text-body-md text-light-on-surface focus-visible:border-bright-blue focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bright-blue"
                      >
                        {organisations.map((org) => (
                          <option
                            key={org.organisationId}
                            value={org.organisationId}
                          >
                            {org.name}
                          </option>
                        ))}
                      </select>
                    </FormField>

                    <FormField>
                      <FormLabel htmlFor="pledge-centre">
                        2. Select an active collection centre
                      </FormLabel>
                      <select
                        id="pledge-centre"
                        value={selectedCentreId}
                        onChange={(e) => {
                          setSelectedCentreId(e.target.value);
                          idempotencyKeyRef.current = null;
                          setValidationError(null);
                        }}
                        className="w-full rounded-default border border-light-border bg-light-surface px-wb-base py-wb-md text-body-md text-light-on-surface focus-visible:border-bright-blue focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bright-blue"
                      >
                        {orgCentres.map((centre) => (
                          <option key={centre.centreId} value={centre.centreId}>
                            {centre.name} — {centre.city} ({centre.address})
                          </option>
                        ))}
                      </select>
                    </FormField>

                    <div className="grid grid-cols-1 gap-wb-base sm:grid-cols-2">
                      <FormField>
                        <FormLabel htmlFor="pledge-category">
                          3. Item Category (MVP)
                        </FormLabel>
                        <Input
                          id="pledge-category"
                          type="text"
                          value="Blankets (blankets)"
                          readOnly
                          className="bg-light-surface-subtle text-light-on-surface-muted"
                        />
                      </FormField>

                      <FormField>
                        <FormLabel htmlFor="pledge-qty">
                          4. Blanket Quantity
                        </FormLabel>
                        <Input
                          id="pledge-qty"
                          type="number"
                          min={1}
                          max={10000}
                          step={1}
                          value={pledgedQtyRaw}
                          onChange={(e) => {
                            setPledgedQtyRaw(e.target.value);
                            idempotencyKeyRef.current = null;
                            setValidationError(null);
                          }}
                          className="text-numeric"
                          required
                        />
                      </FormField>
                    </div>

                    {validationError ? (
                      <FormError>{validationError}</FormError>
                    ) : null}

                    <div className="flex flex-wrap items-center justify-end gap-wb-sm border-t border-light-border pt-wb-base">
                      <Link
                        href="/donor"
                        className={buttonVariants({
                          variant: "outline",
                          size: "default"
                        })}
                      >
                        Cancel
                      </Link>
                      <Button
                        type="submit"
                        disabled={submitting || !session.accessToken}
                        className="gap-wb-sm"
                      >
                        {submitting ? (
                          <Loader2
                            size={ICON_SIZES.ui}
                            className="animate-spin"
                            aria-hidden="true"
                          />
                        ) : (
                          <PackagePlus
                            size={ICON_SIZES.ui}
                            aria-hidden="true"
                          />
                        )}
                        <span>
                          {submitting
                            ? "Submitting Pledge..."
                            : "Confirm Blanket Pledge"}
                        </span>
                      </Button>
                    </div>
                  </form>
                )}
              </Card>

              <Card
                padding="standard"
                className="flex flex-col gap-wb-md lg:col-span-5"
              >
                <div className="border-b border-light-border pb-wb-sm">
                  <span className="text-label-sm uppercase tracking-wider text-primary-blue">
                    Drop-Off Summary
                  </span>
                  <h2 className="text-title-lg text-light-on-surface">
                    Pledge Preview
                  </h2>
                </div>

                {selectedCentre ? (
                  <div className="flex flex-col gap-wb-sm rounded-md border border-light-border bg-light-surface-subtle p-wb-base">
                    <div className="flex items-start gap-wb-sm">
                      <MapPin
                        size={ICON_SIZES.ui}
                        className="mt-0.5 shrink-0 text-primary-blue"
                        aria-hidden="true"
                      />
                      <div className="flex flex-col">
                        <span className="text-label-md text-light-on-surface">
                          {selectedCentre.name}
                        </span>
                        <span className="text-body-sm text-light-on-surface-muted">
                          {selectedCentre.organisationName}
                        </span>
                        <span className="text-body-sm text-light-on-surface-muted">
                          {selectedCentre.address}, {selectedCentre.city}
                        </span>
                      </div>
                    </div>
                  </div>
                ) : null}

                <div className="flex flex-col gap-wb-xs text-body-sm text-light-on-surface-muted">
                  <div className="flex justify-between">
                    <span>Category</span>
                    <span className="font-semibold text-light-on-surface">
                      Winter Blankets
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Pledged Quantity</span>
                    <span className="font-semibold text-numeric text-light-on-surface">
                      {Number(pledgedQtyRaw) || 0} blankets
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Immediate Stock Impact</span>
                    <span className="font-semibold text-numeric text-primary-blue">
                      0 available (until inspected)
                    </span>
                  </div>
                </div>

                <Link
                  href="/donor/donations"
                  className={cn(
                    buttonVariants({ variant: "ghost", size: "action" }),
                    "justify-between text-primary-blue"
                  )}
                >
                  <span>View My Existing Pledges</span>
                  <ArrowRight size={ICON_SIZES.ui} aria-hidden="true" />
                </Link>
              </Card>
            </DashboardPanelGrid>
          </>
        )}
      </DashboardContent>
    </DashboardShell>
  );
}
