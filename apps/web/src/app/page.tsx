import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  HeartHandshake,
  Info,
  Layers,
  PackagePlus,
  ShieldCheck,
  Truck
} from "lucide-react";
import { ApiConnectivityStatus } from "@/components/landing/api-connectivity-status";
import { HeroLogisticsSvg } from "@/components/landing/hero-logistics-svg";
import {
  impactMetrics,
  roleActionCards,
  trustPillars,
  workflowSteps
} from "@/components/landing/landing-data";
import {
  PublicPageContainer,
  PublicSection
} from "@/components/layout/containers";
import { PublicFooter } from "@/components/layout/public-footer";
import { PublicHeader } from "@/components/layout/public-header";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { StatusPill } from "@/components/shared/status-pill";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

const CHAIN_STAGES = [
  {
    id: "pledged",
    label: "Blankets Pledged",
    status: "Step 1 • Donor Batch Created",
    dotClass: "bg-primary-blue",
    pillTone: "primary" as const
  },
  {
    id: "inspected",
    label: "Collection Centre Verified",
    status: "Step 2 • Physical Count Logged",
    dotClass: "bg-warm-amber",
    pillTone: "amber" as const
  },
  {
    id: "transit",
    label: "Volunteer Assigned",
    status: "Step 3 • Pickup Confirmed",
    dotClass: "bg-bright-blue",
    pillTone: "info" as const
  },
  {
    id: "delivered",
    label: "OTP Shelter Handover",
    status: "Step 4 • 6-Digit One-Time Audit",
    dotClass: "bg-success",
    pillTone: "success" as const
  }
];

export default function LandingPage() {
  return (
    <div
      id="top"
      className="flex min-h-screen flex-col bg-light-surface-subtle text-light-on-surface"
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-wb-sm focus:left-wb-sm focus:z-50 focus:rounded-btn focus:bg-primary-blue focus:px-wb-base focus:py-wb-sm focus:text-label-md focus:text-on-primary-blue"
      >
        Skip to main content
      </a>

      <PublicHeader />

      <main id="main-content" className="flex-1">
        {/* 1. Hero Section */}
        <PublicSection className="border-b border-light-border bg-light-surface-subtle">
          <PublicPageContainer>
            <div className="grid grid-cols-1 items-center gap-wb-xl lg:grid-cols-12 lg:gap-wb-2xl">
              <div className="flex flex-col gap-wb-lg lg:col-span-6">
                <div className="flex flex-wrap items-center gap-wb-sm">
                  <StatusPill
                    tone="primary"
                    icon={Layers}
                    label="MVP Scope: Blankets Only"
                  />
                  <StatusPill
                    tone="success"
                    icon={ShieldCheck}
                    label="OTP-Verified Delivery"
                  />
                </div>

                <div className="flex flex-col gap-wb-base">
                  <h1 className="text-display-xl-mobile lg:text-display-xl text-light-on-surface">
                    From Pledged Blankets to Verified Shelter Delivery.
                  </h1>
                  <p className="max-w-xl text-body-md lg:text-body-lg text-light-on-surface-muted">
                    WarmBridge connects donors, verified NGOs, collection
                    centres, volunteer carriers, and shelters through an
                    audit-ready blanket logistics workflow — with one-time
                    6-digit OTP handover and zero private shelter exposure.
                  </p>
                </div>

                <div className="flex flex-col gap-wb-md sm:flex-row sm:flex-wrap sm:items-center">
                  <Link
                    href="/donor/pledge"
                    className={cn(
                      buttonVariants({ variant: "default", size: "hero" }),
                      "w-full gap-wb-sm sm:w-auto"
                    )}
                  >
                    <PackagePlus size={ICON_SIZES.header} aria-hidden="true" />
                    <span>Donate Blankets</span>
                  </Link>
                  <Link
                    href="/volunteer/apply"
                    className={cn(
                      buttonVariants({ variant: "secondary", size: "hero" }),
                      "w-full gap-wb-sm sm:w-auto"
                    )}
                  >
                    <Truck size={ICON_SIZES.header} aria-hidden="true" />
                    <span>Volunteer Delivery</span>
                  </Link>
                </div>

                <p className="text-body-sm text-light-on-surface-muted">
                  Ready to participate?{" "}
                  <Link
                    href="/register"
                    className="font-medium text-primary-blue underline underline-offset-2"
                  >
                    Create an account
                  </Link>{" "}
                  or{" "}
                  <Link
                    href="/login"
                    className="font-medium text-primary-blue underline underline-offset-2"
                  >
                    sign in
                  </Link>
                  . NGO onboarding, volunteer applications, and physical blanket
                  pledges are built and require a configured live backend.
                </p>
              </div>

              <div className="lg:col-span-6">
                <HeroLogisticsSvg />
              </div>
            </div>
          </PublicPageContainer>
        </PublicSection>

        {/* 2. Platform Impact Overview (Honest Baseline Counters) */}
        <PublicSection
          id="impact"
          className="border-b border-light-border bg-light-surface"
        >
          <PublicPageContainer>
            <div className="flex flex-col gap-wb-xl">
              <div className="flex flex-col gap-wb-md md:flex-row md:items-end md:justify-between">
                <div className="flex max-w-2xl flex-col gap-wb-sm">
                  <p className="text-label-sm uppercase tracking-wider text-primary-blue">
                    Platform Impact Overview
                  </p>
                  <h2 className="text-headline-lg-mobile lg:text-headline-lg text-light-on-surface">
                    Aggregate Transparency, Zero Fabricated Metrics
                  </h2>
                  <p className="text-body-md text-light-on-surface-muted">
                    Counters start at zero until live backend reporting is
                    connected. Every blanket pledge and verified shelter receipt
                    will increment from auditable database records only.
                  </p>
                </div>

                <StatusPill
                  tone="amber"
                  icon={Info}
                  label="Live Counters Pending Backend"
                />
              </div>

              <ApiConnectivityStatus />

              <div className="grid grid-cols-1 gap-wb-md sm:grid-cols-2 lg:grid-cols-4 lg:gap-wb-lg">
                {impactMetrics.map((metric) => {
                  const Icon = metric.icon;
                  return (
                    <Card
                      key={metric.label}
                      padding="compact"
                      elevation="default"
                      spacing="tight"
                      className="justify-between"
                    >
                      <div className="flex items-center justify-between gap-wb-sm">
                        <div
                          className={cn(
                            "flex h-10 w-10 shrink-0 items-center justify-center rounded-md",
                            metric.iconBg,
                            metric.iconColor
                          )}
                        >
                          <Icon size={ICON_SIZES.header} aria-hidden="true" />
                        </div>
                        <StatusPill tone="neutral" label="Pre-Launch" />
                      </div>

                      <div className="flex flex-col gap-wb-xs">
                        <span className="text-headline-lg text-numeric text-light-on-surface">
                          {metric.value}
                        </span>
                        <h3 className="text-title-md text-light-on-surface">
                          {metric.label}
                        </h3>
                        <p className="text-body-sm text-light-on-surface-muted">
                          {metric.description}
                        </p>
                      </div>
                    </Card>
                  );
                })}
              </div>
            </div>
          </PublicPageContainer>
        </PublicSection>

        {/* 3. How WarmBridge Works (6-Step Blanket Workflow) */}
        <PublicSection
          id="how-it-works"
          className="border-b border-light-border bg-light-surface-subtle"
        >
          <PublicPageContainer>
            <div className="flex flex-col gap-wb-xl">
              <div className="flex max-w-2xl flex-col gap-wb-sm">
                <p className="text-label-sm uppercase tracking-wider text-primary-blue">
                  End-to-End Blanket Logistics
                </p>
                <h2 className="text-headline-lg-mobile lg:text-headline-lg text-light-on-surface">
                  How WarmBridge Works
                </h2>
                <p className="text-body-md text-light-on-surface-muted">
                  Six state-tracked stages take physical blankets from initial
                  donor pledge to verified shelter sign-off without losing stock
                  accountability.
                </p>
              </div>

              <ol className="grid grid-cols-1 gap-wb-base md:grid-cols-2 lg:grid-cols-3 lg:gap-wb-lg">
                {workflowSteps.map((step) => {
                  const Icon = step.icon;
                  return (
                    <li key={step.step} className="flex">
                      <Card
                        padding="standard"
                        elevation="default"
                        spacing="tight"
                        className="w-full justify-between"
                      >
                        <div className="flex items-center justify-between gap-wb-sm">
                          <span
                            className={cn(
                              "inline-flex h-8 w-8 items-center justify-center rounded-full text-label-md text-numeric",
                              step.badgeClass
                            )}
                          >
                            {step.step}
                          </span>
                          <Icon
                            size={ICON_SIZES.feature}
                            className="text-light-on-surface-muted"
                            aria-hidden="true"
                          />
                        </div>

                        <div className="flex flex-col gap-wb-xs">
                          <h3 className="text-title-lg text-light-on-surface">
                            {step.title}
                          </h3>
                          <p className="text-body-sm text-light-on-surface-muted">
                            {step.description}
                          </p>
                        </div>
                      </Card>
                    </li>
                  );
                })}
              </ol>
            </div>
          </PublicPageContainer>
        </PublicSection>

        {/* 4. Get Involved Role Action Cards */}
        <PublicSection
          id="get-involved"
          className="border-b border-light-border bg-light-surface"
        >
          <PublicPageContainer>
            <div className="flex flex-col gap-wb-xl">
              <div className="flex max-w-2xl flex-col gap-wb-sm">
                <p className="text-label-sm uppercase tracking-wider text-primary-blue">
                  Get Involved
                </p>
                <h2 className="text-headline-lg-mobile lg:text-headline-lg text-light-on-surface">
                  Choose How You Participate
                </h2>
                <p className="text-body-md text-light-on-surface-muted">
                  Application workflows are implemented locally under strict
                  server-enforced RBAC isolation — covering onboarding, blanket
                  pledges and inspection, shelter allocations, volunteer pickup
                  with 6-digit OTP delivery, and Razorpay Test Mode donations.
                  Real authenticated operations require live AWS configuration.
                </p>
              </div>

              <AlertBanner
                tone="info"
                icon={Info}
                title="Workflows Implemented Locally — Live Operations Require Configured AWS Backend"
              >
                <Link
                  href="/register"
                  className="font-semibold underline underline-offset-2"
                >
                  Account registration
                </Link>
                ,{" "}
                <Link
                  href="/donor/pledge"
                  className="font-semibold underline underline-offset-2"
                >
                  blanket pledges
                </Link>
                ,{" "}
                <Link
                  href="/ngo/apply"
                  className="font-semibold underline underline-offset-2"
                >
                  NGO applications
                </Link>
                , and{" "}
                <Link
                  href="/donor/donate-money"
                  className="font-semibold underline underline-offset-2"
                >
                  Razorpay Test Mode donations
                </Link>{" "}
                are implemented and tested offline. Live authenticated actions
                and checkout require AWS Cognito, API Gateway, DynamoDB, and
                test payment configuration.
              </AlertBanner>

              <div className="grid grid-cols-1 gap-wb-base md:grid-cols-2 lg:grid-cols-4 lg:gap-wb-lg">
                {roleActionCards.map((card) => {
                  const Icon = card.icon;
                  return (
                    <Card
                      key={card.id}
                      id={card.id}
                      padding="standard"
                      elevation="default"
                      spacing="relaxed"
                      className="scroll-mt-24 justify-between"
                    >
                      <div className="flex flex-col gap-wb-base">
                        <div className="flex items-center justify-between gap-wb-sm">
                          <div
                            className={cn(
                              "flex h-11 w-11 items-center justify-center rounded-md",
                              card.iconBoxClass
                            )}
                          >
                            <Icon size={ICON_SIZES.feature} aria-hidden="true" />
                          </div>
                          <StatusPill tone="primary" label="Active Flow" />
                        </div>

                        <div className="flex flex-col gap-wb-sm">
                          <h3 className="text-title-lg text-light-on-surface">
                            {card.title}
                          </h3>
                          <p className="text-body-sm text-light-on-surface-muted">
                            {card.description}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-col gap-wb-sm border-t border-light-border pt-wb-base">
                        <span className="text-label-sm text-light-on-surface-muted">
                          {card.readinessNote}
                        </span>
                        <Link
                          href={card.ctaHref}
                          className={cn(
                            buttonVariants({
                              variant: card.ctaVariant,
                              size: "action"
                            }),
                            "w-full justify-between"
                          )}
                        >
                          <span>{card.ctaLabel}</span>
                          <ArrowRight
                            size={ICON_SIZES.ui}
                            aria-hidden="true"
                          />
                        </Link>
                      </div>
                    </Card>
                  );
                })}
              </div>
            </div>
          </PublicPageContainer>
        </PublicSection>

        {/* 5. Trust & Transparency + Chain-of-Custody Blueprint */}
        <PublicSection
          id="trust"
          className="border-b border-light-border bg-light-surface-subtle"
        >
          <PublicPageContainer>
            <div className="grid grid-cols-1 items-start gap-wb-xl lg:grid-cols-12 lg:gap-wb-2xl">
              <div className="flex flex-col gap-wb-lg lg:col-span-6">
                <div className="flex flex-col gap-wb-sm">
                  <p className="text-label-sm uppercase tracking-wider text-primary-blue">
                    Trust &amp; Transparency
                  </p>
                  <h2 className="text-headline-lg-mobile lg:text-headline-lg text-light-on-surface">
                    Built for Verifiable Custody &amp; Resident Privacy
                  </h2>
                  <p className="text-body-md text-light-on-surface-muted">
                    WarmBridge enforces security and accountability boundaries at
                    the architecture level before any live inventory moves.
                  </p>
                </div>

                <ul className="flex flex-col gap-wb-md">
                  {trustPillars.map((pillar) => {
                    const Icon = pillar.icon;
                    return (
                      <li
                        key={pillar.title}
                        className="flex items-start gap-wb-md rounded-md border border-light-border bg-light-surface p-wb-base shadow-card"
                      >
                        <div
                          className={cn(
                            "flex h-10 w-10 shrink-0 items-center justify-center rounded-md",
                            pillar.iconBoxClass
                          )}
                        >
                          <Icon size={ICON_SIZES.header} aria-hidden="true" />
                        </div>
                        <div className="flex flex-col gap-wb-xs">
                          <h3 className="text-title-md text-light-on-surface">
                            {pillar.title}
                          </h3>
                          <p className="text-body-sm text-light-on-surface-muted">
                            {pillar.description}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>

              <div className="lg:col-span-6">
                <Card
                  padding="feature"
                  elevation="elevated"
                  spacing="relaxed"
                >
                  <div className="flex flex-wrap items-center justify-between gap-wb-sm border-b border-light-border pb-wb-base">
                    <div className="flex flex-col gap-wb-xs">
                      <span className="text-label-sm uppercase tracking-wider text-primary-blue">
                        Illustrative Workflow Blueprint
                      </span>
                      <h3 className="text-headline-md text-light-on-surface">
                        Blanket Chain of Custody
                      </h3>
                    </div>
                    <StatusPill
                      tone="primary"
                      icon={ShieldCheck}
                      label="Audit Model"
                    />
                  </div>

                  <p className="text-body-sm text-light-on-surface-muted">
                    Sample state progression for a single NGO-scoped blanket
                    delivery task. No real shelter names, personal details, or
                    active inventory counts are shown publicly.
                  </p>

                  <ol className="flex flex-col gap-wb-md">
                    {CHAIN_STAGES.map((stage) => (
                      <li
                        key={stage.id}
                        className="flex flex-wrap items-center justify-between gap-wb-sm rounded-md border border-light-border bg-light-surface-subtle px-wb-base py-wb-md"
                      >
                        <div className="flex items-center gap-wb-md">
                          <span
                            className={cn(
                              "h-3 w-3 shrink-0 rounded-full",
                              stage.dotClass
                            )}
                            aria-hidden="true"
                          />
                          <div className="flex flex-col">
                            <span className="text-title-md text-light-on-surface">
                              {stage.label}
                            </span>
                            <span className="text-body-sm text-light-on-surface-muted">
                              {stage.status}
                            </span>
                          </div>
                        </div>
                        <StatusPill
                          tone={stage.pillTone}
                          icon={CheckCircle2}
                          label="Enforced"
                        />
                      </li>
                    ))}
                  </ol>

                  <div className="rounded-md border border-light-border bg-amber-tint/50 p-wb-base text-body-sm text-on-amber-tint">
                    <strong className="font-semibold">Ledger Rule:</strong>{" "}
                    Physical blanket stock transitions and Razorpay Test Mode
                    financial entries are recorded separately with strict
                    organisation attribution.
                  </div>
                </Card>
              </div>
            </div>
          </PublicPageContainer>
        </PublicSection>

        {/* 6. Final Call to Action Banner */}
        <PublicSection className="border-b border-primary-blue bg-primary-blue text-on-primary-blue">
          <PublicPageContainer>
            <div className="mx-auto flex max-w-3xl flex-col items-center gap-wb-lg text-center">
              <StatusPill
                tone="info"
                icon={HeartHandshake}
                label="Ready for Winter Relief Coordination"
              />
              <h2 className="text-headline-lg-mobile lg:text-display-lg text-on-primary-blue">
                Help Move Verified Blankets Where They Are Needed Most
              </h2>
              <p className="text-body-md lg:text-body-lg text-on-primary-blue/90">
                Explore how donors, verified NGOs, collection hubs, volunteer
                drivers, and shelter managers coordinate every blanket handover.
              </p>
              <div className="flex w-full flex-col justify-center gap-wb-md sm:w-auto sm:flex-row">
                <a
                  href="#get-involved"
                  className={cn(
                    buttonVariants({ variant: "secondary", size: "hero" }),
                    "w-full gap-wb-sm sm:w-auto"
                  )}
                >
                  <span>Explore Participation Roles</span>
                  <ArrowRight size={ICON_SIZES.header} aria-hidden="true" />
                </a>
                <a
                  href="#how-it-works"
                  className={cn(
                    buttonVariants({ variant: "outline", size: "hero" }),
                    "w-full border-on-primary-blue/30 bg-light-surface text-light-on-surface hover:bg-light-surface-subtle sm:w-auto"
                  )}
                >
                  <span>Review Workflow Steps</span>
                </a>
              </div>
            </div>
          </PublicPageContainer>
        </PublicSection>
      </main>

      <PublicFooter />
    </div>
  );
}
