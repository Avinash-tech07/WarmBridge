"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Download,
  Info,
  Loader2,
  ShieldCheck
} from "lucide-react";
import { useAuthenticatedSession } from "@/components/auth/session-header";
import { DashboardShell } from "@/components/layout/app-shell";
import { DashboardContent } from "@/components/layout/containers";
import { SuperAdminSidebar } from "@/components/platform/super-admin-sidebar";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { StatusPill } from "@/components/shared/status-pill";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FormField, FormLabel } from "@/components/ui/input";
import { ApiError } from "@/lib/api-client";
import {
  fetchOrganisationDetail,
  getEvidenceDownloadUrl,
  reviewOrganisationApplication,
  type EvidenceFileSummary,
  type OrganisationApplication,
  type OrganisationReviewDecision
} from "@/lib/onboarding-api";

function AdminApplicationDetailContent() {
  const params = useParams<{ orgId: string }>();
  const orgId = params?.orgId ?? "";

  const session = useAuthenticatedSession();
  const isSuperAdmin = (session.memberships ?? []).some(
    (m) => m.role === "SUPER_ADMIN" && m.status === "ACTIVE"
  );

  const [org, setOrg] = React.useState<OrganisationApplication | null>(null);
  const [evidenceFiles, setEvidenceFiles] = React.useState<
    EvidenceFileSummary[]
  >([]);
  const [loaded, setLoaded] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [actionNotice, setActionNotice] = React.useState<string | null>(null);
  const [reason, setReason] = React.useState("");
  const [submittingDecision, setSubmittingDecision] = React.useState(false);

  React.useEffect(() => {
    if (
      session.status !== "authenticated" ||
      !session.accessToken ||
      !isSuperAdmin ||
      !orgId
    ) {
      return;
    }
    let active = true;

    void fetchOrganisationDetail(session.accessToken, orgId).then(
      (data) => {
        if (!active) return;
        setOrg(data.organisation);
        setEvidenceFiles(data.evidenceFiles);
        setError(null);
        setLoaded(true);
      },
      (err: unknown) => {
        if (!active) return;
        setError(
          err instanceof ApiError
            ? err.message
            : "Unable to load organisation details."
        );
        setLoaded(true);
      }
    );

    return () => {
      active = false;
    };
  }, [session.status, session.accessToken, isSuperAdmin, orgId]);

  const loading = session.status === "authenticated" && isSuperAdmin && !loaded;

  async function handleDownload(uploadId: string) {
    if (!session.accessToken) return;
    setError(null);
    try {
      const { downloadUrl } = await getEvidenceDownloadUrl(
        session.accessToken,
        uploadId
      );
      window.open(downloadUrl, "_blank", "noopener,noreferrer");
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to create presigned evidence URL."
      );
    }
  }

  async function handleDecision(decision: OrganisationReviewDecision) {
    if (!session.accessToken || !orgId) return;
    setError(null);
    setActionNotice(null);

    if (
      (decision === "REJECT" ||
        decision === "NEEDS_INFO" ||
        decision === "SUSPEND") &&
      !reason.trim()
    ) {
      setError(`Provide a reviewer reason before issuing ${decision}.`);
      return;
    }

    setSubmittingDecision(true);
    try {
      const res = await reviewOrganisationApplication(session.accessToken, orgId, {
        decision,
        reason: reason.trim() || undefined
      });
      setOrg(res.organisation);
      setReason("");
      setActionNotice(
        decision === "APPROVE"
          ? `Approved ${res.organisation.name} and activated applicant NGO_ADMIN membership.`
          : `Decision recorded: ${res.organisation.status}.`
      );
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Unable to record decision."
      );
    } finally {
      setSubmittingDecision(false);
    }
  }

  const nav = SuperAdminSidebar({ activeRoute: "applications" });

  return (
    <DashboardShell
      sidebar={nav.sidebar}
      sidebarFooter={nav.footer}
      headerRight={
        <StatusPill tone="berry" icon={ShieldCheck} label="Super Admin" />
      }
    >
      <DashboardContent>
        <Link
          href="/admin/applications"
          className="inline-flex items-center gap-wb-xs text-label-md text-primary-blue hover:underline"
        >
          <ArrowLeft size={ICON_SIZES.ui} aria-hidden="true" />
          <span>Back to Review Queue</span>
        </Link>

        <AlertBanner tone="info" icon={Info}>
          Approving an NGO atomically sets its status to{" "}
          <code className="font-mono">APPROVED</code> and activates the
          applicant&apos;s first <code className="font-mono">NGO_ADMIN</code>{" "}
          membership.
        </AlertBanner>

        {error ? (
          <AlertBanner tone="error" icon={AlertCircle}>
            {error}
          </AlertBanner>
        ) : null}
        {actionNotice ? (
          <AlertBanner tone="success" icon={CheckCircle2}>
            {actionNotice}
          </AlertBanner>
        ) : null}

        {loading || session.status === "loading" ? (
          <Card padding="feature">
            <div className="flex items-center gap-wb-md text-body-md text-light-on-surface-muted">
              <Loader2
                size={ICON_SIZES.header}
                className="animate-spin text-primary-blue"
                aria-hidden="true"
              />
              <span>Loading application details...</span>
            </div>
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
        ) : !isSuperAdmin ? (
          <AlertBanner
            tone="error"
            icon={AlertCircle}
            title="Super Admin access required"
          >
            Platform review routes are restricted to bootstrapped{" "}
            <code className="font-mono">SUPER_ADMIN</code> identities.
          </AlertBanner>
        ) : !org ? null : (
          <div className="grid grid-cols-1 items-start gap-wb-lg xl:grid-cols-3">
            <div className="flex flex-col gap-wb-lg xl:col-span-2">
              <Card padding="feature" elevation="default" spacing="relaxed">
                <div className="flex flex-wrap items-start justify-between gap-wb-md border-b border-light-border pb-wb-base">
                  <div>
                    <span className="text-label-sm text-primary-blue text-numeric">
                      {org.organisationId}
                    </span>
                    <h1 className="mt-wb-xs text-headline-md text-light-on-surface">
                      {org.name}
                    </h1>
                  </div>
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
                </div>

                <div className="grid grid-cols-1 gap-wb-base md:grid-cols-2">
                  <div>
                    <p className="text-label-sm text-light-on-surface-muted">
                      Registration Type
                    </p>
                    <p className="text-body-sm text-light-on-surface">
                      {org.registrationType ?? "Unspecified"}
                    </p>
                  </div>
                  <div>
                    <p className="text-label-sm text-light-on-surface-muted">
                      Registration Number
                    </p>
                    <p className="text-label-md text-light-on-surface text-numeric">
                      {org.registrationNumber ?? "Not provided"}
                    </p>
                  </div>
                  <div>
                    <p className="text-label-sm text-light-on-surface-muted">
                      Representative
                    </p>
                    <p className="text-body-sm text-light-on-surface">
                      {org.representative}
                    </p>
                  </div>
                  <div>
                    <p className="text-label-sm text-light-on-surface-muted">
                      Official Contact
                    </p>
                    <p className="text-body-sm text-light-on-surface">
                      {org.contact.email} • {org.contact.phone}
                    </p>
                  </div>
                  <div className="md:col-span-2">
                    <p className="text-label-sm text-light-on-surface-muted">
                      Address
                    </p>
                    <p className="text-body-sm text-light-on-surface">
                      {org.address}
                    </p>
                  </div>
                </div>
              </Card>

              <Card padding="standard" elevation="default" spacing="tight">
                <h2 className="text-title-lg text-light-on-surface">
                  Private Evidence Files ({evidenceFiles.length})
                </h2>
                {evidenceFiles.length === 0 ? (
                  <p className="text-body-sm text-light-on-surface-muted">
                    No evidence metadata found.
                  </p>
                ) : (
                  <ul className="flex flex-col gap-wb-sm">
                    {evidenceFiles.map((file) => (
                      <li
                        key={file.uploadId}
                        className="flex flex-wrap items-center justify-between gap-wb-sm rounded-md border border-light-border bg-light-surface-subtle p-wb-sm"
                      >
                        <div>
                          <p className="text-label-md text-light-on-surface">
                            {file.contentType} (
                            <span className="text-numeric">
                              {Math.ceil(file.sizeBytes / 1024)} KB
                            </span>
                            )
                          </p>
                          <p className="text-body-sm text-light-on-surface-muted text-numeric">
                            {file.uploadId}
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="compact"
                          onClick={() => void handleDownload(file.uploadId)}
                          className="gap-wb-xs"
                        >
                          <Download
                            size={ICON_SIZES.badge}
                            aria-hidden="true"
                          />
                          <span>Download</span>
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>

            <Card padding="standard" elevation="default" spacing="tight">
              <h2 className="text-title-lg text-light-on-surface">
                Super Admin Decision
              </h2>
              <FormField>
                <FormLabel htmlFor="review-reason">
                  Reviewer reason / feedback (required for Reject, Needs Info,
                  Suspend)
                </FormLabel>
                <textarea
                  id="review-reason"
                  rows={4}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Provide clear verification notes..."
                  className="w-full rounded-default border border-light-border bg-light-surface px-wb-base py-wb-md text-body-sm text-light-on-surface"
                />
              </FormField>

              <div className="flex flex-col gap-wb-sm">
                {org.status === "PENDING_REVIEW" ? (
                  <>
                    <Button
                      type="button"
                      variant="default"
                      size="action"
                      disabled={submittingDecision}
                      onClick={() => void handleDecision("APPROVE")}
                    >
                      Approve NGO
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="action"
                      disabled={submittingDecision}
                      onClick={() => void handleDecision("NEEDS_INFO")}
                    >
                      Request More Info
                    </Button>
                    <Button
                      type="button"
                      variant="destructive-outline"
                      size="action"
                      disabled={submittingDecision}
                      onClick={() => void handleDecision("REJECT")}
                    >
                      Reject Application
                    </Button>
                  </>
                ) : null}

                {org.status === "APPROVED" ? (
                  <Button
                    type="button"
                    variant="destructive"
                    size="action"
                    disabled={submittingDecision}
                    onClick={() => void handleDecision("SUSPEND")}
                  >
                    Suspend Organisation
                  </Button>
                ) : null}

                {org.status !== "PENDING_REVIEW" && org.status !== "APPROVED" ? (
                  <AlertBanner tone="info" icon={Info}>
                    Current status is <code className="font-mono">{org.status}</code>.
                    {org.reviewReason
                      ? ` Recorded note: ${org.reviewReason}`
                      : " Decision actions reopen once the applicant resubmits."}
                  </AlertBanner>
                ) : null}
              </div>
            </Card>
          </div>
        )}
      </DashboardContent>
    </DashboardShell>
  );
}

export default function AdminApplicationDetailPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-wb-page text-body-sm text-wb-text-muted">
          Loading application details...
        </div>
      }
    >
      <AdminApplicationDetailContent />
    </React.Suspense>
  );
}
