"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, Loader2, ShieldAlert } from "lucide-react";
import type { AuthenticatedContextState } from "@/components/auth/session-header";
import { WorkspaceTopBar } from "@/components/auth/session-header";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  formatRoleDisplayName,
  resolveEffectiveAccountCapabilities
} from "@/lib/effective-role";

export function SpecializedRoleRestrictedCard({
  session,
  actionTitle,
  actionDescription
}: {
  session: AuthenticatedContextState;
  actionTitle: string;
  actionDescription: string;
}) {
  const caps = resolveEffectiveAccountCapabilities(session.memberships);
  const roleLabel = caps.activeSpecializedRoles
    .map(formatRoleDisplayName)
    .join(", ");
  const ngoMembership = caps.activeSpecializedMemberships.find(
    (m) => m.role === "NGO_ADMIN"
  );

  return (
    <Card padding="feature" className="flex flex-col gap-wb-md">
      <AlertBanner tone="warning" icon={ShieldAlert} title={actionTitle}>
        <p>
          Your account is active as <strong>{roleLabel}</strong>.{" "}
          {actionDescription}
        </p>
        {ngoMembership ? (
          <p className="mt-wb-xs text-body-sm">
            One account may own only one NGO, and that NGO can create and manage
            multiple collection centres and shelters from your NGO Admin
            workspace.
          </p>
        ) : null}
      </AlertBanner>
      <div className="flex flex-wrap gap-wb-sm">
        <Link
          href={caps.defaultWorkspaceHref}
          className={buttonVariants({ variant: "default", size: "action" })}
        >
          <span>Open {formatRoleDisplayName(caps.effectiveAccountRole)} Workspace</span>
          <ArrowRight size={ICON_SIZES.ui} aria-hidden="true" />
        </Link>
        {ngoMembership ? (
          <>
            <Link
              href={`/ngo/centres?orgId=${encodeURIComponent(ngoMembership.organisationId)}`}
              className={buttonVariants({ variant: "outline", size: "action" })}
            >
              Manage Collection Centres
            </Link>
            <Link
              href={`/ngo/shelters?orgId=${encodeURIComponent(ngoMembership.organisationId)}`}
              className={buttonVariants({ variant: "outline", size: "action" })}
            >
              Manage Shelters
            </Link>
          </>
        ) : null}
      </div>
    </Card>
  );
}

/**
 * Full-page wrapper used by DONOR-only standalone routes (/ngo/apply,
 * /volunteer/apply, /invitations/accept) so specialized accounts never flash
 * unauthorized onboarding forms while session loads or after resolution.
 */
export function DonorOnlyRouteGuard({
  session,
  actionTitle,
  actionDescription,
  children
}: {
  session: AuthenticatedContextState & { reload?: () => Promise<void> };
  actionTitle: string;
  actionDescription: string;
  children: React.ReactNode;
}) {
  const caps = resolveEffectiveAccountCapabilities(session.memberships);

  if (session.status === "loading") {
    return (
      <div className="flex min-h-screen flex-col bg-light-surface-subtle text-light-on-surface">
        <WorkspaceTopBar
          userName={session.user?.name}
          userEmail={session.user?.email}
        />
        <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col px-wb-base py-wb-xl lg:px-wb-xl">
          <Card padding="feature" className="flex items-center gap-wb-md">
            <Loader2
              size={ICON_SIZES.header}
              className="animate-spin text-primary-blue"
              aria-hidden="true"
            />
            <span className="text-body-md text-light-on-surface-muted">
              Verifying account role permissions...
            </span>
          </Card>
        </main>
      </div>
    );
  }

  if (session.status === "error") {
    return (
      <div className="flex min-h-screen flex-col bg-light-surface-subtle text-light-on-surface">
        <WorkspaceTopBar
          userName={session.user?.name}
          userEmail={session.user?.email}
        />
        <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-wb-md px-wb-base py-wb-xl lg:px-wb-xl">
          <AlertBanner tone="error" title="Session Sync Error">
            <p>{session.errorMessage}</p>
            {session.reload ? (
              <Button
                type="button"
                variant="outline"
                size="compact"
                onClick={() => void session.reload?.()}
                className="mt-wb-sm"
              >
                Retry
              </Button>
            ) : null}
          </AlertBanner>
        </main>
      </div>
    );
  }

  if (session.status === "authenticated" && caps.hasSpecializedRole) {
    return (
      <div className="flex min-h-screen flex-col bg-light-surface-subtle text-light-on-surface">
        <WorkspaceTopBar
          userName={session.user?.name}
          userEmail={session.user?.email}
          rightLinkHref={caps.defaultWorkspaceHref}
          rightLinkLabel="Open Workspace"
        />
        <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col px-wb-base py-wb-xl lg:px-wb-xl">
          <SpecializedRoleRestrictedCard
            session={session}
            actionTitle={actionTitle}
            actionDescription={actionDescription}
          />
        </main>
      </div>
    );
  }

  return <>{children}</>;
}
