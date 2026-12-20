"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Loader2, ShieldAlert } from "lucide-react";
import {
  useAuthenticatedSession,
  WorkspaceTopBar
} from "@/components/auth/session-header";
import { DonorOnlyRouteGuard } from "@/components/auth/donor-only-gate";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  FormField,
  FormLabel,
  Input
} from "@/components/ui/input";
import { ApiError } from "@/lib/api-client";
import {
  fetchMyVolunteerApplications,
  fetchPublicCentres,
  submitVolunteerApplication,
  type VolunteerApplicationSummary
} from "@/lib/onboarding-api";
import { resolveEffectiveAccountCapabilities } from "@/lib/effective-role";

interface ApprovedNgoOption {
  organisationId: string;
  organisationName: string;
}

const AVAILABILITY_OPTIONS = [
  "Evenings & Weekends (6 PM - 11 PM)",
  "Weekdays (9 AM - 5 PM)",
  "Flexible / On-Call"
];

const TRANSPORT_OPTIONS = [
  "Compact SUV / Hatchback (up to 40 blankets)",
  "Two-Wheeler (up to 10 blankets)",
  "Cargo Van (up to 100 blankets)"
];

export default function VolunteerApplyPage() {
  const session = useAuthenticatedSession();
  const caps = resolveEffectiveAccountCapabilities(session.memberships);
  const [existingVolunteerApp, setExistingVolunteerApp] =
    React.useState<VolunteerApplicationSummary | null>(null);
  const [ngos, setNgos] = React.useState<ApprovedNgoOption[]>([]);
  const [selectedOrgId, setSelectedOrgId] = React.useState("");
  const [manualOrgId, setManualOrgId] = React.useState("");
  const [availability, setAvailability] = React.useState(
    AVAILABILITY_OPTIONS[0]!
  );
  const [transport, setTransport] = React.useState(TRANSPORT_OPTIONS[0]!);
  const [loadingNgos, setLoadingNgos] = React.useState(true);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [submitted, setSubmitted] =
    React.useState<VolunteerApplicationSummary | null>(null);

  React.useEffect(() => {
    if (
      session.status !== "authenticated" ||
      !session.accessToken ||
      caps.hasSpecializedRole
    ) {
      return;
    }
    let active = true;
    void fetchMyVolunteerApplications(session.accessToken)
      .then((apps) => {
        if (!active) return;
        const blocking = apps.find(
          (a) => a.status === "PENDING" || a.status === "APPROVED"
        );
        setExistingVolunteerApp(blocking ?? null);
      })
      .catch(() => {
        // Ignore; submit route enforces on server.
      });
    return () => {
      active = false;
    };
  }, [session.status, session.accessToken, caps.hasSpecializedRole]);

  React.useEffect(() => {
    let active = true;
    void fetchPublicCentres()
      .then((centres) => {
        if (!active) return;
        const map = new Map<string, ApprovedNgoOption>();
        for (const c of centres) {
          if (!map.has(c.organisationId)) {
            map.set(c.organisationId, {
              organisationId: c.organisationId,
              organisationName: c.organisationName || c.organisationId
            });
          }
        }
        const unique = [...map.values()];
        setNgos(unique);
        if (unique[0]) {
          setSelectedOrgId(unique[0].organisationId);
        }
      })
      .catch(() => {
        // Keep manual NGO ID entry available if directory is empty or unavailable.
      })
      .finally(() => {
        if (active) setLoadingNgos(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const effectiveOrgId = (manualOrgId.trim() || selectedOrgId).trim();

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitted(null);

    if (session.status !== "authenticated" || !session.accessToken) {
      setError("Authentication required.");
      return;
    }

    if (!effectiveOrgId) {
      setError("Select or enter an approved NGO organisation ID.");
      return;
    }

    setSubmitting(true);
    try {
      const app = await submitVolunteerApplication(session.accessToken, {
        organisationId: effectiveOrgId,
        availability,
        transport
      });
      setSubmitted(app);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Unable to submit volunteer application right now.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (session.status !== "authenticated" || caps.hasSpecializedRole) {
    return (
      <DonorOnlyRouteGuard
        session={session}
        actionTitle="Volunteer Application Restricted"
        actionDescription="Volunteer onboarding applications are restricted to Donor accounts without an active specialized role."
      >
        {null}
      </DonorOnlyRouteGuard>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-light-surface-subtle text-light-on-surface">
      <WorkspaceTopBar
        userName={session.user?.name}
        userEmail={session.user?.email}
        rightLinkHref="/volunteer/status"
        rightLinkLabel="Check Application Status"
      />

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-wb-lg px-wb-base py-wb-xl lg:px-wb-xl lg:py-wb-2xl">
        <div>
          <span className="text-label-sm uppercase tracking-wider text-primary-blue">
            Volunteer Onboarding
          </span>
          <h1 className="mt-wb-xs text-display-lg-mobile lg:text-display-lg text-light-on-surface">
            Apply to Volunteer with an NGO
          </h1>
          <p className="mt-wb-xs text-body-md text-light-on-surface-muted">
            Use your verified WarmBridge personal account to request delivery
            volunteer access with an approved partner NGO.
          </p>
        </div>

        <AlertBanner tone="warning" icon={ShieldAlert}>
          Volunteer applications require NGO Admin approval. Shelter addresses
          and pickup task claims remain locked until your membership becomes
          ACTIVE.
        </AlertBanner>

        <div className="grid grid-cols-1 items-start gap-wb-lg lg:grid-cols-3">
          <Card padding="feature" elevation="default" className="lg:col-span-2">
            {existingVolunteerApp ? (
              <div className="flex flex-col gap-wb-md">
                <AlertBanner
                  tone="warning"
                  icon={AlertCircle}
                  title="Active or Pending Volunteer Application Found"
                >
                  You already have a volunteer application ({existingVolunteerApp.status}) for{" "}
                  <strong>{existingVolunteerApp.organisationId}</strong>.
                </AlertBanner>
                <div>
                  <Link
                    href="/volunteer/status"
                    className={buttonVariants({ variant: "outline", size: "action" })}
                  >
                    Track Volunteer Application Status
                  </Link>
                </div>
              </div>
            ) : (
            <form
              onSubmit={handleSubmit}
              noValidate
              className="flex flex-col gap-wb-base"
            >
              {error ? (
                <AlertBanner
                  tone="error"
                  icon={AlertCircle}
                  title="Application failed"
                >
                  {error}
                </AlertBanner>
              ) : null}

              {submitted ? (
                <AlertBanner
                  tone="success"
                  icon={CheckCircle2}
                  title="Volunteer Application Submitted"
                >
                  <p>
                    Application{" "}
                    <code className="font-mono">{submitted.applicationId}</code>{" "}
                    submitted to <strong>{submitted.organisationId}</strong> (
                    {submitted.status}).
                  </p>
                  <Link
                    href="/volunteer/status"
                    className="mt-wb-xs inline-block text-label-md text-on-success-tint underline"
                  >
                    Track Application Status
                  </Link>
                </AlertBanner>
              ) : null}

              <FormField>
                <FormLabel htmlFor="vol-ngo-select">
                  Select an Approved NGO
                </FormLabel>
                {loadingNgos ? (
                  <p className="text-body-sm text-light-on-surface-muted">
                    Loading public approved NGO directory...
                  </p>
                ) : ngos.length > 0 ? (
                  <select
                    id="vol-ngo-select"
                    value={selectedOrgId}
                    onChange={(e) => setSelectedOrgId(e.target.value)}
                    className="w-full rounded-default border border-light-border bg-light-surface px-wb-base py-wb-md text-body-md text-light-on-surface outline-none focus-visible:border-bright-blue focus-visible:ring-2 focus-visible:ring-bright-blue/25"
                  >
                    {ngos.map((ngo) => (
                      <option
                        key={ngo.organisationId}
                        value={ngo.organisationId}
                      >
                        {ngo.organisationName} ({ngo.organisationId})
                      </option>
                    ))}
                  </select>
                ) : (
                  <p className="text-body-sm text-light-on-surface-muted">
                    No public active collection centres published yet. Enter an
                    approved Organisation ID below.
                  </p>
                )}
              </FormField>

              <FormField>
                <FormLabel htmlFor="vol-org-id">
                  Or enter approved NGO ID directly
                </FormLabel>
                <Input
                  id="vol-org-id"
                  placeholder="org_..."
                  value={manualOrgId}
                  onChange={(e) => setManualOrgId(e.target.value)}
                />
              </FormField>

              <FormField>
                <FormLabel htmlFor="vol-availability">Availability *</FormLabel>
                <select
                  id="vol-availability"
                  value={availability}
                  onChange={(e) => setAvailability(e.target.value)}
                  className="w-full rounded-default border border-light-border bg-light-surface px-wb-base py-wb-md text-body-md text-light-on-surface outline-none focus-visible:border-bright-blue focus-visible:ring-2 focus-visible:ring-bright-blue/25"
                >
                  {AVAILABILITY_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </FormField>

              <FormField>
                <FormLabel htmlFor="vol-transport">
                  Blanket Transport Capability
                </FormLabel>
                <select
                  id="vol-transport"
                  value={transport}
                  onChange={(e) => setTransport(e.target.value)}
                  className="w-full rounded-default border border-light-border bg-light-surface px-wb-base py-wb-md text-body-md text-light-on-surface outline-none focus-visible:border-bright-blue focus-visible:ring-2 focus-visible:ring-bright-blue/25"
                >
                  {TRANSPORT_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </FormField>

              <div className="flex flex-wrap justify-end gap-wb-md border-t border-light-border pt-wb-base">
                <Link
                  href="/workspaces"
                  className={buttonVariants({
                    variant: "outline",
                    size: "action"
                  })}
                >
                  Cancel
                </Link>
                <Button
                  type="submit"
                  variant="default"
                  size="default"
                  disabled={submitting || session.status !== "authenticated"}
                >
                  {submitting ? (
                    <>
                      <Loader2
                        size={ICON_SIZES.ui}
                        className="animate-spin"
                        aria-hidden="true"
                      />
                      <span>Submitting...</span>
                    </>
                  ) : (
                    <span>Submit Application</span>
                  )}
                </Button>
              </div>
            </form>
            )}
          </Card>

          <Card padding="standard" elevation="default" spacing="tight">
            <h2 className="border-b border-light-border pb-wb-sm text-title-md text-light-on-surface">
              Application Summary
            </h2>
            <div className="flex flex-col gap-wb-sm text-body-sm">
              <div>
                <p className="text-light-on-surface-muted">Applicant</p>
                <p className="text-label-md text-light-on-surface">
                  {session.user?.name ?? "Loading..."}
                </p>
              </div>
              <div>
                <p className="text-light-on-surface-muted">Target NGO ID</p>
                <p className="text-label-md text-light-on-surface">
                  {effectiveOrgId || "None selected"}
                </p>
              </div>
              <div>
                <p className="text-light-on-surface-muted">Transport</p>
                <p className="text-label-md text-light-on-surface">
                  {transport}
                </p>
              </div>
            </div>
            <p className="border-t border-light-border pt-wb-sm text-body-sm text-light-on-surface-muted">
              Approval is controlled by the partner NGO Administrator.
            </p>
          </Card>
        </div>
      </main>
    </div>
  );
}
