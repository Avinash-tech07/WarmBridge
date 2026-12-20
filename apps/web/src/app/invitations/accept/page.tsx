"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  MailCheck,
  ShieldCheck
} from "lucide-react";
import { AuthCenteredLayout } from "@/components/auth/auth-shell";
import { DonorOnlyRouteGuard } from "@/components/auth/donor-only-gate";
import { useAuthenticatedSession } from "@/components/auth/session-header";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { StatusPill } from "@/components/shared/status-pill";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  FormError,
  FormField,
  FormLabel,
  Input
} from "@/components/ui/input";
import { ApiError, type MembershipSummary } from "@/lib/api-client";
import { acceptInvitation } from "@/lib/onboarding-api";
import { resolveEffectiveAccountCapabilities } from "@/lib/effective-role";
import { cn } from "@/lib/utils";

function AcceptInvitationContent() {
  const session = useAuthenticatedSession();
  const caps = resolveEffectiveAccountCapabilities(session.memberships);
  const searchParams = useSearchParams();
  const initialToken = searchParams.get("token") ?? "";

  const [token, setToken] = React.useState(initialToken);
  const [tokenError, setTokenError] = React.useState<string | null>(null);
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [acceptedMembership, setAcceptedMembership] =
    React.useState<MembershipSummary | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError(null);
    const trimmed = token.trim();
    if (trimmed.length < 16 || trimmed.length > 256) {
      setTokenError("Paste a valid invitation token (at least 16 characters).");
      return;
    }
    setTokenError(null);

    if (session.status !== "authenticated" || !session.accessToken) {
      setSubmitError("Sign in with your verified email before accepting.");
      return;
    }

    setSubmitting(true);
    try {
      const membership = await acceptInvitation(session.accessToken, trimmed);
      setAcceptedMembership(membership);
      await session.reload();
      // Recheck after the membership index catches up.
      window.dispatchEvent(new Event("wb-membership-changed"));
      if(typeof BroadcastChannel!=="undefined"){const channel=new BroadcastChannel("wb-access");channel.postMessage("invalidate");channel.close()}
    } catch (error) {
      if (error instanceof ApiError) {
        setSubmitError(error.message);
      } else {
        setSubmitError("Unable to accept invitation right now.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (
    !acceptedMembership &&
    (session.status !== "authenticated" || caps.hasSpecializedRole)
  ) {
    return (
      <DonorOnlyRouteGuard
        session={session}
        actionTitle="Role Invitation Acceptance Restricted"
        actionDescription="New role onboarding invitations can only be accepted by personal Donor accounts without an active specialized membership."
      >
        {null}
      </DonorOnlyRouteGuard>
    );
  }

  return (
    <AuthCenteredLayout
      topActionHref="/workspaces"
      topActionLabel="Switch Workspace"
      footerText="Secured by Amazon Cognito GetUser Verification • 24h Scoped Invitations"
    >
      <div className="flex items-center justify-between gap-wb-md">
        <div className="flex h-12 w-12 items-center justify-center rounded-md bg-primary-tint text-primary-blue">
          <MailCheck size={ICON_SIZES.feature} aria-hidden="true" />
        </div>
        <StatusPill tone="primary" label="Scoped Invitation" />
      </div>

      <div className="flex flex-col gap-wb-sm">
        <h1 className="text-display-lg-mobile lg:text-display-lg text-light-on-surface">
          Accept Organisation Invitation
        </h1>
        <p className="text-body-md text-light-on-surface-muted">
          Invitations expire after 24 hours, work once only, and must match your
          Cognito verified email ({session.user?.email ?? "signed-in account"}).
        </p>
      </div>

      {session.status === "loading" ? (
        <div className="flex items-center gap-wb-sm text-body-sm text-light-on-surface-muted">
          <Loader2
            size={ICON_SIZES.ui}
            className="animate-spin"
            aria-hidden="true"
          />
          <span>Checking authenticated session...</span>
        </div>
      ) : acceptedMembership ? (
        <div className="flex flex-col gap-wb-md">
          <AlertBanner
            tone="success"
            icon={CheckCircle2}
            title="Invitation accepted"
          >
            Activated <strong>{acceptedMembership.role}</strong> membership for{" "}
            <strong>{acceptedMembership.organisationId}</strong> (Scope:{" "}
            {acceptedMembership.scopeType} {acceptedMembership.scopeId}).
          </AlertBanner>
          <Link
            href="/workspaces"
            className={cn(
              buttonVariants({ variant: "default", size: "default" }),
              "w-full gap-wb-xs"
            )}
          >
            <ShieldCheck size={ICON_SIZES.ui} aria-hidden="true" />
            <span>Open Workspaces</span>
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-wb-base">
          {submitError ? (
            <AlertBanner
              tone="error"
              icon={AlertCircle}
              title="Could not accept invitation"
            >
              {submitError}
            </AlertBanner>
          ) : null}

          <FormField>
            <FormLabel htmlFor="invite-token">Invitation token</FormLabel>
            <Input
              id="invite-token"
              type="text"
              placeholder="Paste the secure invitation token"
              value={token}
              aria-invalid={Boolean(tokenError)}
              onChange={(e) => setToken(e.target.value)}
              required
            />
            {tokenError ? <FormError>{tokenError}</FormError> : null}
          </FormField>

          <Button
            type="submit"
            variant="default"
            size="default"
            disabled={submitting || session.status !== "authenticated"}
            className="w-full"
          >
            {submitting ? (
              <>
                <Loader2
                  size={ICON_SIZES.ui}
                  className="animate-spin"
                  aria-hidden="true"
                />
                <span>Verifying &amp; Activating...</span>
              </>
            ) : (
              <span>Accept Invitation</span>
            )}
          </Button>
        </form>
      )}
    </AuthCenteredLayout>
  );
}

export default function AcceptInvitationPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-light-surface-subtle text-body-md text-light-on-surface-muted">
          Loading invitation form...
        </div>
      }
    >
      <AcceptInvitationContent />
    </React.Suspense>
  );
}
