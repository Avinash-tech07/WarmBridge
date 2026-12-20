"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, Info, PackagePlus, ShieldCheck, Truck } from "lucide-react";
import { useOptionalAuthSession } from "@/components/auth/auth-session-provider";
import { roleActionCards } from "@/components/landing/landing-data";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { StatusPill } from "@/components/shared/status-pill";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  formatRoleDisplayName,
  resolveEffectiveAccountCapabilities
} from "@/lib/effective-role";
import { cn } from "@/lib/utils";

export function PublicHeroActions() {
  const sharedAuth = useOptionalAuthSession();
  const status = sharedAuth?.state.status ?? "unauthenticated";
  const caps = resolveEffectiveAccountCapabilities(
    sharedAuth?.state.status === "authenticated"
      ? sharedAuth.state.memberships
      : []
  );

  if (status === "loading") {
    return (
      <div className="flex flex-col gap-wb-md">
        <div
          aria-hidden="true"
          className="h-12 w-full max-w-md animate-pulse rounded-btn bg-light-border/60"
        />
        <p className="text-body-sm text-light-on-surface-muted">
          Checking session permissions...
        </p>
      </div>
    );
  }

  if (status === "authenticated" && caps.hasSpecializedRole) {
    const roleLabel = formatRoleDisplayName(caps.effectiveAccountRole);
    return (
      <>
        <div className="flex flex-col gap-wb-md sm:flex-row sm:flex-wrap sm:items-center">
          <Link
            href={caps.defaultWorkspaceHref}
            className={cn(
              buttonVariants({ variant: "default", size: "hero" }),
              "w-full gap-wb-sm sm:w-auto"
            )}
          >
            <ShieldCheck size={ICON_SIZES.header} aria-hidden="true" />
            <span>Open {roleLabel} Workspace</span>
          </Link>
          <Link
            href="/centres"
            className={cn(
              buttonVariants({ variant: "outline", size: "hero" }),
              "w-full gap-wb-sm sm:w-auto"
            )}
          >
            <span>Browse Centres Directory</span>
            <ArrowRight size={ICON_SIZES.header} aria-hidden="true" />
          </Link>
        </div>
        <p className="text-body-sm text-light-on-surface-muted">
          Signed in with active role <strong>{roleLabel}</strong>. Personal
          donor pledges and new role applications are restricted for specialized
          accounts.
        </p>
      </>
    );
  }

  return (
    <>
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
        {status === "authenticated" ? (
          <Link
            href="/donor"
            className="font-medium text-primary-blue underline underline-offset-2"
          >
            Open your Donor Dashboard
          </Link>
        ) : (
          <>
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
          </>
        )}
        . NGO onboarding, volunteer applications, and physical blanket pledges
        are built and require a configured live backend.
      </p>
    </>
  );
}

export function PublicRoleParticipationSection() {
  const sharedAuth = useOptionalAuthSession();
  const status = sharedAuth?.state.status ?? "unauthenticated";
  const caps = resolveEffectiveAccountCapabilities(
    sharedAuth?.state.status === "authenticated"
      ? sharedAuth.state.memberships
      : []
  );

  if (status === "loading") {
    return (
      <div className="grid grid-cols-1 gap-wb-base md:grid-cols-2 lg:grid-cols-4 lg:gap-wb-lg">
        {[1, 2, 3, 4].map((slot) => (
          <Card
            key={slot}
            padding="standard"
            elevation="default"
            className="h-56 animate-pulse bg-light-surface-subtle"
          />
        ))}
      </div>
    );
  }

  if (status === "authenticated" && caps.hasSpecializedRole) {
    const roleLabel = caps.activeSpecializedRoles
      .map(formatRoleDisplayName)
      .join(", ");
    return (
      <Card
        padding="feature"
        elevation="default"
        className="flex flex-col justify-between gap-wb-md md:flex-row md:items-center"
      >
        <div className="flex flex-col gap-wb-xs">
          <StatusPill tone="info" icon={ShieldCheck} label={`Active Role: ${roleLabel}`} />
          <h3 className="mt-wb-xs text-headline-md text-light-on-surface">
            Specialized Account Workspace Active
          </h3>
          <p className="max-w-2xl text-body-md text-light-on-surface-muted">
            Personal donor pledges, Razorpay Test Mode donations, volunteer
            re-applications, and additional NGO registrations are disabled while
            your account operates as <strong>{roleLabel}</strong>.
          </p>
        </div>
        <Link
          href={caps.defaultWorkspaceHref}
          className={cn(
            buttonVariants({ variant: "default", size: "action" }),
            "shrink-0 gap-wb-sm"
          )}
        >
          <span>Open {formatRoleDisplayName(caps.effectiveAccountRole)} Workspace</span>
          <ArrowRight size={ICON_SIZES.ui} aria-hidden="true" />
        </Link>
      </Card>
    );
  }

  return (
    <>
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
        are implemented and tested offline. Live authenticated actions and
        checkout require AWS Cognito, API Gateway, DynamoDB, and test payment
        configuration.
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
                  <ArrowRight size={ICON_SIZES.ui} aria-hidden="true" />
                </Link>
              </div>
            </Card>
          );
        })}
      </div>
    </>
  );
}
