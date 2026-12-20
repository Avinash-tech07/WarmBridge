"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  ShieldAlert,
  UploadCloud
} from "lucide-react";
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
  FormError,
  FormField,
  FormLabel,
  Input
} from "@/components/ui/input";
import { ApiError } from "@/lib/api-client";
import {
  fetchMyOrganisationApplications,
  presignEvidenceUpload,
  resubmitOrganisationApplication,
  submitOrganisationApplication,
  uploadFileToPresignedUrl,
  validateEvidenceFile,
  type AllowedEvidenceMimeType,
  type OrganisationApplication
} from "@/lib/onboarding-api";
import { resolveEffectiveAccountCapabilities } from "@/lib/effective-role";

const REGISTRATION_TYPES = [
  "Registered Trust",
  "Society",
  "Section 8 Non-Profit Company",
  "501(c)(3) / Equivalent Charity"
];

function NgoApplyContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const resubmitOrgId = searchParams.get("resubmit")?.trim() || null;

  const session = useAuthenticatedSession();
  const caps = resolveEffectiveAccountCapabilities(session.memberships);

  const [existingApp, setExistingApp] =
    React.useState<OrganisationApplication | null>(null);
  const [name, setName] = React.useState("");
  const [registrationType, setRegistrationType] = React.useState(
    REGISTRATION_TYPES[0]!
  );
  const [registrationNumber, setRegistrationNumber] = React.useState("");
  const [representative, setRepresentative] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [address, setAddress] = React.useState("");
  const [city, setCity] = React.useState("");
  const [stateRegion, setStateRegion] = React.useState("");
  const [description, setDescription] = React.useState("");

  const [selectedFile, setSelectedFile] = React.useState<File | null>(null);
  const [fileError, setFileError] = React.useState<string | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  React.useEffect(() => {
    if (
      session.status !== "authenticated" ||
      !session.accessToken ||
      caps.hasSpecializedRole
    ) {
      return;
    }
    const token = session.accessToken;
    let active = true;

    void fetchMyOrganisationApplications(token)
      .then((apps) => {
        if (!active || apps.length === 0) return;
        const target = resubmitOrgId
          ? apps.find((a) => a.organisationId === resubmitOrgId)
          : apps[0];
        if (!target) return;
        setExistingApp(target);
        if (resubmitOrgId && target.status === "NEEDS_INFO") {
          setName(target.name);
          setRegistrationType(
            target.registrationType ?? REGISTRATION_TYPES[0]!
          );
          setRegistrationNumber(target.registrationNumber ?? "");
          setRepresentative(target.representative);
          setEmail(target.contact.email);
          setPhone(target.contact.phone);
          setAddress(target.address);
          setCity(target.contact.city ?? "");
          setStateRegion(target.contact.state ?? "");
          setDescription(target.contact.description ?? "");
        }
      })
      .catch(() => {
        // Ignore pre-fill error; submit handles errors explicitly.
      });

    return () => {
      active = false;
    };
  }, [
    session.status,
    session.accessToken,
    resubmitOrgId,
    caps.hasSpecializedRole
  ]);

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    if (!file) {
      setSelectedFile(null);
      setFileError(null);
      return;
    }
    const validationErr = validateEvidenceFile(file);
    if (validationErr) {
      setSelectedFile(null);
      setFileError(validationErr);
      return;
    }
    setFileError(null);
    setSelectedFile(file);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    if (session.status !== "authenticated" || !session.accessToken) {
      setFormError("Authentication is required before submitting.");
      return;
    }

    if (
      !name.trim() ||
      !representative.trim() ||
      !email.trim() ||
      !phone.trim() ||
      !address.trim()
    ) {
      setFormError("Fill all required organisation and contact fields.");
      return;
    }

    const isResubmit = Boolean(
      resubmitOrgId && existingApp?.status === "NEEDS_INFO"
    );
    if (!isResubmit && !selectedFile) {
      setFileError(
        "Upload a supporting document (PDF, JPEG, or PNG, max 5 MB)."
      );
      return;
    }

    setSubmitting(true);
    try {
      let evidenceKeys: string[] | undefined;

      if (selectedFile) {
        const presigned = await presignEvidenceUpload(session.accessToken, {
          contentType: selectedFile.type as AllowedEvidenceMimeType,
          sizeBytes: selectedFile.size
        });
        await uploadFileToPresignedUrl(presigned.uploadUrl, selectedFile);
        evidenceKeys = [presigned.s3Key];
      }

      if (isResubmit && resubmitOrgId) {
        await resubmitOrganisationApplication(
          session.accessToken,
          resubmitOrgId,
          {
            name: name.trim(),
            registrationType,
            registrationNumber: registrationNumber.trim() || undefined,
            representative: representative.trim(),
            contact: {
              email: email.trim(),
              phone: phone.trim(),
              city: city.trim() || undefined,
              state: stateRegion.trim() || undefined,
              description: description.trim() || undefined
            },
            address: address.trim(),
            ...(evidenceKeys ? { evidenceKeys } : {})
          }
        );
      } else {
        await submitOrganisationApplication(session.accessToken, {
          name: name.trim(),
          registrationType,
          registrationNumber: registrationNumber.trim() || undefined,
          representative: representative.trim(),
          contact: {
            email: email.trim(),
            phone: phone.trim(),
            city: city.trim() || undefined,
            state: stateRegion.trim() || undefined,
            description: description.trim() || undefined
          },
          address: address.trim(),
          evidenceKeys: evidenceKeys ?? []
        });
      }

      router.push("/ngo/application");
    } catch (error) {
      if (error instanceof ApiError) {
        setFormError(error.message);
      } else if (error instanceof Error) {
        setFormError(error.message);
      } else {
        setFormError("Unable to submit NGO application right now.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (session.status !== "authenticated" || caps.hasSpecializedRole) {
    return (
      <DonorOnlyRouteGuard
        session={session}
        actionTitle="NGO Registration Restricted"
        actionDescription="Only personal Donor accounts without an active specialized role may submit a first-time NGO registration application."
      >
        {null}
      </DonorOnlyRouteGuard>
    );
  }

  const blockedByExistingApp = Boolean(
    !resubmitOrgId &&
      existingApp &&
      (existingApp.status === "PENDING_REVIEW" ||
        existingApp.status === "NEEDS_INFO" ||
        existingApp.status === "APPROVED" ||
        existingApp.status === "SUSPENDED")
  );

  return (
    <div className="flex min-h-screen flex-col bg-light-surface-subtle text-light-on-surface">
      <WorkspaceTopBar
        userName={session.user?.name}
        userEmail={session.user?.email}
        rightLinkHref="/ngo/application"
        rightLinkLabel="Application Status"
      />

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-wb-lg px-wb-base py-wb-xl lg:px-wb-xl lg:py-wb-2xl">
        <div className="flex flex-col gap-wb-xs">
          <span className="text-label-sm uppercase tracking-wider text-primary-blue">
            Organisation Onboarding
          </span>
          <h1 className="text-display-lg-mobile lg:text-display-lg text-light-on-surface">
            {resubmitOrgId && existingApp?.status === "NEEDS_INFO"
              ? "Update & Resubmit NGO Application"
              : "Register Your NGO"}
          </h1>
          <p className="max-w-2xl text-body-md text-light-on-surface-muted">
            Submit organisation registration evidence for platform Super Admin
            review before NGO Admin operational access is granted.
          </p>
        </div>

        <AlertBanner
          tone="info"
          icon={ShieldAlert}
          title="Super Admin Review Required"
        >
          Submitting this form creates a{" "}
          <code className="font-mono">PENDING_REVIEW</code> application.
          Organisations cannot approve themselves.
        </AlertBanner>

        {blockedByExistingApp && existingApp ? (
          <Card padding="feature" elevation="default" className="flex flex-col gap-wb-md">
            <AlertBanner
              tone="warning"
              icon={AlertCircle}
              title="One NGO Application Per Account"
            >
              <p>
                You already have an application for{" "}
                <strong>{existingApp.name}</strong> ({existingApp.status}). One
                account may register or own only one NGO.
              </p>
            </AlertBanner>
            <div className="flex flex-wrap gap-wb-sm">
              {existingApp.status === "NEEDS_INFO" ? (
                <Link
                  href={`/ngo/apply?resubmit=${encodeURIComponent(existingApp.organisationId)}`}
                  className={buttonVariants({ variant: "default", size: "action" })}
                >
                  Update &amp; Resubmit Existing Application
                </Link>
              ) : null}
              <Link
                href="/ngo/application"
                className={buttonVariants({ variant: "outline", size: "action" })}
              >
                Track Existing NGO Application
              </Link>
            </div>
          </Card>
        ) : (
          <Card padding="feature" elevation="default">
          <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-wb-lg">
            {formError ? (
              <AlertBanner
                tone="error"
                icon={AlertCircle}
                title="Submission error"
              >
                {formError}
              </AlertBanner>
            ) : null}

            <div className="grid grid-cols-1 gap-wb-base md:grid-cols-2">
              <FormField>
                <FormLabel htmlFor="org-name">Organisation name *</FormLabel>
                <Input
                  id="org-name"
                  placeholder="Hope Foundation"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </FormField>

              <FormField>
                <FormLabel htmlFor="org-type">
                  Organisation registration type
                </FormLabel>
                <select
                  id="org-type"
                  value={registrationType}
                  onChange={(e) => setRegistrationType(e.target.value)}
                  className="w-full rounded-default border border-light-border bg-light-surface px-wb-base py-wb-md text-body-md text-light-on-surface outline-none focus-visible:border-bright-blue focus-visible:ring-2 focus-visible:ring-bright-blue/25"
                >
                  {REGISTRATION_TYPES.map((typeOption) => (
                    <option key={typeOption} value={typeOption}>
                      {typeOption}
                    </option>
                  ))}
                </select>
              </FormField>

              <FormField>
                <FormLabel htmlFor="reg-num">
                  Registration number (if available)
                </FormLabel>
                <Input
                  id="reg-num"
                  placeholder="e.g., NGO-2021-88412"
                  value={registrationNumber}
                  onChange={(e) => setRegistrationNumber(e.target.value)}
                />
              </FormField>

              <FormField>
                <FormLabel htmlFor="rep-name">
                  Authorised representative name *
                </FormLabel>
                <Input
                  id="rep-name"
                  placeholder="Arjun Mehta"
                  value={representative}
                  onChange={(e) => setRepresentative(e.target.value)}
                  required
                />
              </FormField>

              <FormField>
                <FormLabel htmlFor="org-email">Official email *</FormLabel>
                <Input
                  id="org-email"
                  type="email"
                  placeholder="contact@hopefoundation.org"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </FormField>

              <FormField>
                <FormLabel htmlFor="org-phone">Contact number *</FormLabel>
                <Input
                  id="org-phone"
                  type="tel"
                  placeholder="+91 98200 12345"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  required
                />
              </FormField>

              <FormField className="md:col-span-2">
                <FormLabel htmlFor="org-addr">Organisation address *</FormLabel>
                <Input
                  id="org-addr"
                  placeholder="140 Relief Lane, Suite 4B"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  required
                />
              </FormField>

              <FormField>
                <FormLabel htmlFor="org-city">City</FormLabel>
                <Input
                  id="org-city"
                  placeholder="Mumbai"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                />
              </FormField>

              <FormField>
                <FormLabel htmlFor="org-state">State</FormLabel>
                <Input
                  id="org-state"
                  placeholder="Maharashtra"
                  value={stateRegion}
                  onChange={(e) => setStateRegion(e.target.value)}
                />
              </FormField>
            </div>

            <FormField>
              <FormLabel htmlFor="org-desc">
                Short organisation description
              </FormLabel>
              <textarea
                id="org-desc"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe your blanket collection hubs and winter-relief coverage..."
                className="w-full rounded-default border border-light-border bg-light-surface px-wb-base py-wb-md text-body-md text-light-on-surface outline-none focus-visible:border-bright-blue focus-visible:ring-2 focus-visible:ring-bright-blue/25"
              />
            </FormField>

            <div className="flex flex-col gap-wb-xs">
              <FormLabel htmlFor="org-evidence">
                Supporting document upload (private S3 storage)
              </FormLabel>
              <label
                htmlFor="org-evidence"
                className="flex cursor-pointer flex-col items-center justify-center gap-wb-sm rounded-lg border-2 border-dashed border-light-border bg-light-surface-subtle p-wb-xl text-center transition-colors hover:border-bright-blue"
              >
                <UploadCloud
                  size={ICON_SIZES.empty}
                  className="text-primary-blue"
                  aria-hidden="true"
                />
                <span className="text-label-md text-light-on-surface">
                  {selectedFile
                    ? `Selected: ${selectedFile.name}`
                    : "Upload registration certificate or authorisation letter"}
                </span>
                <span className="text-body-sm text-light-on-surface-muted">
                  Accepted formats: PDF, JPEG, or PNG • Maximum 5 MB per file
                </span>
                <input
                  id="org-evidence"
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                  onChange={handleFileChange}
                  className="sr-only"
                />
              </label>
              {selectedFile ? (
                <p className="inline-flex items-center gap-wb-xs text-body-sm text-on-success-tint">
                  <CheckCircle2
                    size={ICON_SIZES.badge}
                    className="text-success"
                    aria-hidden="true"
                  />
                  <span>
                    Ready ({Math.ceil(selectedFile.size / 1024)} KB,{" "}
                    {selectedFile.type})
                  </span>
                </p>
              ) : null}
              {fileError ? <FormError>{fileError}</FormError> : null}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-wb-md border-t border-light-border pt-wb-base">
              <Link
                href="/welcome"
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
                    <span>Uploading &amp; Submitting...</span>
                  </>
                ) : resubmitOrgId ? (
                  <span>Resubmit Application</span>
                ) : (
                  <span>Submit Application</span>
                )}
              </Button>
            </div>
          </form>
        </Card>
        )}
      </main>
    </div>
  );
}

export default function NgoApplyPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-light-surface-subtle text-body-md text-light-on-surface-muted">
          Loading NGO registration form...
        </div>
      }
    >
      <NgoApplyContent />
    </React.Suspense>
  );
}
