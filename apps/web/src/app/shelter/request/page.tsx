"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, Info, Loader2, PlusCircle, ShieldAlert } from "lucide-react";
import { useAuthenticatedSession } from "@/components/auth/session-header";
import { ShelterSidebar } from "@/components/allocations/role-sidebars";
import { useShelterMembershipScope } from "@/components/allocations/use-org-scope";
import { DashboardShell } from "@/components/layout/app-shell";
import {
  DashboardContent,
  DashboardPanelGrid
} from "@/components/layout/containers";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FormError, FormField, FormLabel, Input } from "@/components/ui/input";
import {
  createShelterRequest,
  validateShelterRequestInput,
  type ShelterRequestUrgency
} from "@/lib/allocations-api";
import { createClientIdempotencyKey } from "@/lib/donations-api";

function ShelterNewRequestContent() {
  const router = useRouter();
  const session = useAuthenticatedSession();
  const scope = useShelterMembershipScope(session);

  const [qtyRaw, setQtyRaw] = React.useState("5");
  const [urgency, setUrgency] = React.useState<ShelterRequestUrgency>("STANDARD");
  const [note, setNote] = React.useState("");
  const [validationError, setValidationError] = React.useState<string | null>(
    null
  );
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const idempotencyKeyRef = React.useRef<string | null>(null);

  const qs =
    scope.orgId || scope.shelterId
      ? `?${new URLSearchParams({
          ...(scope.orgId ? { orgId: scope.orgId } : {}),
          ...(scope.shelterId ? { shelterId: scope.shelterId } : {})
        }).toString()}`
      : "";

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!session.accessToken || !scope.isShelterManager || !scope.shelterId) {
      return;
    }
    const requestedQty = Number(qtyRaw);
    const err = validateShelterRequestInput({
      shelterId: scope.shelterId,
      category: "blankets",
      requestedQty
    });
    if (err) {
      setValidationError(err);
      return;
    }

    setValidationError(null);
    setSubmitError(null);
    setSubmitting(true);
    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = createClientIdempotencyKey();
    }

    try {
      const created = await createShelterRequest(
        session.accessToken,
        scope.orgId,
        {
          shelterId: scope.shelterId,
          category: "blankets",
          requestedQty,
          urgency,
          note: note.trim() || undefined
        },
        idempotencyKeyRef.current
      );
      router.push(
        `/shelter/requests/${encodeURIComponent(created.requestId)}${qs}`
      );
    } catch (e: unknown) {
      setSubmitError(
        e instanceof Error
          ? e.message
          : "Unable to submit blanket request."
      );
      setSubmitting(false);
    }
  }

  const nav = ShelterSidebar({
    activeRoute: "new",
    orgId: scope.orgId,
    shelterId: scope.shelterId
  });

  return (
    <DashboardShell sidebar={nav.sidebar} sidebarFooter={nav.footer}>
      <DashboardContent>
        <div className="flex flex-col gap-wb-xs">
          <p className="text-label-sm uppercase tracking-wider text-primary-blue">
            Shelter Workspace • Request Essentials
          </p>
          <h1 className="text-headline-lg-mobile lg:text-headline-lg text-light-on-surface">
            Submit Blanket Request
          </h1>
        </div>

        <AlertBanner
          tone="info"
          icon={Info}
          title="Approval & Reservation Workflow"
        >
          Requests are reviewed by your NGO administrator and reserved against
          available collection centre inventory. Submitting a request does not
          reserve stock automatically.
        </AlertBanner>

        {session.status === "loading" ? (
          <Card padding="feature" className="flex items-center gap-wb-md">
            <Loader2
              size={ICON_SIZES.header}
              className="animate-spin text-primary-blue"
              aria-hidden="true"
            />
            <span className="text-body-md text-light-on-surface-muted">
              Verifying shelter permissions...
            </span>
          </Card>
        ) : !scope.isShelterManager || !scope.shelterId ? (
          <AlertBanner
            tone="warning"
            icon={ShieldAlert}
            title="Assigned Shelter Manager Required"
          >
            Only an active <strong>SHELTER_MANAGER</strong> assigned to a
            specific shelter can submit blanket requests.
          </AlertBanner>
        ) : (
          <DashboardPanelGrid className="lg:grid-cols-12 items-start">
            <Card padding="feature" className="lg:col-span-7">
              {submitError ? (
                <AlertBanner
                  tone="error"
                  icon={AlertCircle}
                  title="Submission Failed"
                  className="mb-wb-lg"
                >
                  {submitError}
                </AlertBanner>
              ) : null}

              <form
                onSubmit={(e) => void handleSubmit(e)}
                className="flex flex-col gap-wb-lg"
                noValidate
              >
                <div className="rounded-md border border-light-border bg-light-surface-subtle p-wb-md">
                  <p className="text-label-sm text-light-on-surface-muted">
                    Assigned Shelter Scope
                  </p>
                  <p className="text-label-md text-light-on-surface">
                    {scope.shelterId} • Organisation {scope.orgId}
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-wb-base sm:grid-cols-2">
                  <FormField>
                    <FormLabel htmlFor="sr-category">Category (MVP)</FormLabel>
                    <Input
                      id="sr-category"
                      type="text"
                      value="Blankets (blankets)"
                      readOnly
                      className="bg-light-surface-subtle text-light-on-surface-muted"
                    />
                  </FormField>

                  <FormField>
                    <FormLabel htmlFor="sr-qty">Required Blankets</FormLabel>
                    <Input
                      id="sr-qty"
                      type="number"
                      min={1}
                      max={10000}
                      step={1}
                      value={qtyRaw}
                      onChange={(e) => {
                        setQtyRaw(e.target.value);
                        idempotencyKeyRef.current = null;
                        setValidationError(null);
                      }}
                      className="text-numeric"
                      required
                    />
                  </FormField>
                </div>

                <FormField>
                  <FormLabel htmlFor="sr-urgency">Urgency Level</FormLabel>
                  <select
                    id="sr-urgency"
                    value={urgency}
                    onChange={(e) => {
                      setUrgency(e.target.value as ShelterRequestUrgency);
                      idempotencyKeyRef.current = null;
                    }}
                    className="w-full rounded-default border border-light-border bg-light-surface px-wb-base py-wb-md text-body-md text-light-on-surface"
                  >
                    <option value="STANDARD">Standard — Scheduled Replenishment</option>
                    <option value="HIGH">High — Overnight Demand Increase</option>
                    <option value="URGENT">Urgent — Cold Wave Intake</option>
                  </select>
                </FormField>

                <FormField>
                  <FormLabel htmlFor="sr-note">
                    Intake / Delivery Window Notes (Optional)
                  </FormLabel>
                  <Input
                    id="sr-note"
                    type="text"
                    maxLength={240}
                    value={note}
                    onChange={(e) => {
                      setNote(e.target.value);
                      idempotencyKeyRef.current = null;
                    }}
                    placeholder="e.g., Night intake opens 7:00 PM at main gate"
                  />
                </FormField>

                {validationError ? (
                  <FormError>{validationError}</FormError>
                ) : null}

                <div className="flex flex-wrap justify-end gap-wb-sm border-t border-light-border pt-wb-base">
                  <Link
                    href={`/shelter${qs}`}
                    className={buttonVariants({
                      variant: "outline",
                      size: "default"
                    })}
                  >
                    Cancel
                  </Link>
                  <Button
                    type="submit"
                    disabled={submitting}
                    className="gap-wb-sm"
                  >
                    {submitting ? (
                      <Loader2
                        size={ICON_SIZES.ui}
                        className="animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <PlusCircle size={ICON_SIZES.ui} aria-hidden="true" />
                    )}
                    <span>
                      {submitting ? "Submitting Request..." : "Submit Request"}
                    </span>
                  </Button>
                </div>
              </form>
            </Card>

            <Card
              padding="standard"
              className="flex flex-col gap-wb-md lg:col-span-5"
            >
              <h2 className="border-b border-light-border pb-wb-sm text-title-lg text-light-on-surface">
                Request Summary
              </h2>
              <div className="flex flex-col gap-wb-xs text-body-sm">
                <div className="flex justify-between">
                  <span className="text-light-on-surface-muted">Category</span>
                  <span className="font-semibold">Blankets</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-light-on-surface-muted">Requested</span>
                  <span className="font-semibold text-numeric text-primary-blue">
                    {Number(qtyRaw) || 0} blankets
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-light-on-surface-muted">Urgency</span>
                  <span className="font-semibold">{urgency}</span>
                </div>
              </div>
              <p className="border-t border-light-border pt-wb-sm text-body-sm text-light-on-surface-muted">
                Private shelter details remain hidden from public discovery and
                other organisations.
              </p>
            </Card>
          </DashboardPanelGrid>
        )}
      </DashboardContent>
    </DashboardShell>
  );
}

export default function ShelterNewRequestPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-light-surface-subtle text-body-sm text-light-on-surface-muted">
          Loading request form...
        </div>
      }
    >
      <ShelterNewRequestContent />
    </React.Suspense>
  );
}
