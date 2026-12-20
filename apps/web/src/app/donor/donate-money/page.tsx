"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  FlaskConical,
  Loader2,
  Lock,
  ShieldCheck
} from "lucide-react";
import { useAuthenticatedSession } from "@/components/auth/session-header";
import { DonorOnlyRouteGuard } from "@/components/auth/donor-only-gate";
import { DonorSidebar } from "@/components/donations/role-sidebars";
import { DashboardShell } from "@/components/layout/app-shell";
import { DashboardContent } from "@/components/layout/containers";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { StatusPill } from "@/components/shared/status-pill";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ApiError } from "@/lib/api-client";
import { createClientIdempotencyKey, type PublicCentreSummary } from "@/lib/donations-api";
import { publicEnv } from "@/lib/env";
import {
  buildCreatePaymentOrderPayload,
  createPaymentOrder,
  extractApprovedOrganisationOptions,
  fetchFilteredPublicCentres,
  fetchPaymentConfig,
  formatInrFromPaise,
  validatePaymentAmountInr,
  verifyRazorpayPayment,
  type PaymentConfigStatus,
  type PaymentRecord
} from "@/lib/platform-api";
import { resolveEffectiveAccountCapabilities } from "@/lib/effective-role";
import { cn } from "@/lib/utils";

interface RazorpaySuccessPayload {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayCheckoutInstance {
  on: (event: string, cb: () => void) => void;
  open: () => void;
}

interface RazorpayGlobal {
  Razorpay?: new (options: {
    key: string;
    amount: number;
    currency: "INR";
    name: string;
    description: string;
    order_id: string;
    handler: (res: RazorpaySuccessPayload) => void;
    modal?: { ondismiss?: () => void };
    theme?: { color?: string };
  }) => RazorpayCheckoutInstance;
}

function loadRazorpayCheckoutScript(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if ((window as unknown as RazorpayGlobal).Razorpay) {
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

const PRESET_AMOUNTS_INR = [100, 250, 500, 1000] as const;

export default function DonateMoneyPage() {
  const session = useAuthenticatedSession();
  const caps = resolveEffectiveAccountCapabilities(session.memberships);
  const [centres, setCentres] = React.useState<PublicCentreSummary[]>([]);
  const [selectedOrgId, setSelectedOrgId] = React.useState("");
  const [amountRupees, setAmountRupees] = React.useState<number>(500);
  const [paymentConfig, setPaymentConfig] =
    React.useState<PaymentConfigStatus | null>(null);
  const [loaded, setLoaded] = React.useState(false);
  const [checkoutState, setCheckoutState] = React.useState<
    "idle" | "creating" | "pending" | "verifying" | "success" | "cancelled" | "failed"
  >("idle");
  const [resultPayment, setResultPayment] = React.useState<PaymentRecord | null>(
    null
  );
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const checkoutInFlightRef = React.useRef(false);
  const orderAttemptKeyRef = React.useRef<{
    signature: string;
    key: string;
  } | null>(null);

  React.useEffect(() => {
    if (
      session.status !== "authenticated" ||
      !session.accessToken ||
      caps.hasSpecializedRole
    ) {
      return;
    }
    let active = true;
    const token = session.accessToken;

    void Promise.all([
      fetchFilteredPublicCentres({ limit: 100 }),
      fetchPaymentConfig(token)
    ]).then(
      ([centresRes, cfg]) => {
        if (!active) return;
        const orgOptions = extractApprovedOrganisationOptions(centresRes.items);
        setCentres(centresRes.items);
        setSelectedOrgId((prev) =>
          prev && orgOptions.some((org) => org.id === prev)
            ? prev
            : (orgOptions[0]?.id ?? "")
        );
        setPaymentConfig(cfg);
        setLoaded(true);
      },
      (err: unknown) => {
        if (!active) return;
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Unable to load NGO financial donation options."
        );
        setLoaded(true);
      }
    );

    return () => {
      active = false;
    };
  }, [session.status, session.accessToken, caps.hasSpecializedRole]);

  const approvedOrgs = React.useMemo(
    () => extractApprovedOrganisationOptions(centres),
    [centres]
  );

  const selectedOrgValid = approvedOrgs.some((org) => org.id === selectedOrgId);
  const checkoutReady = Boolean(
    paymentConfig?.checkoutConfigured &&
      (paymentConfig.keyId || publicEnv.isRazorpayConfigured)
  );
  const validationErr = validatePaymentAmountInr(amountRupees);
  const nav = DonorSidebar({ activeRoute: "donate-money" });

  async function handleCheckout(e: React.FormEvent) {
    e.preventDefault();
    if (checkoutInFlightRef.current) return;
    if (!session.accessToken) return;
    if (!selectedOrgValid) {
      setErrorMsg("Select a valid approved NGO before starting checkout.");
      return;
    }
    if (validationErr) {
      setErrorMsg(validationErr);
      return;
    }

    let orderPayload: ReturnType<typeof buildCreatePaymentOrderPayload>;
    try {
      orderPayload = buildCreatePaymentOrderPayload({
        organisationId: selectedOrgId,
        amountRupees
      });
    } catch (payloadErr) {
      setErrorMsg(
        payloadErr instanceof Error
          ? payloadErr.message
          : "Select a valid approved NGO and INR amount."
      );
      return;
    }

    checkoutInFlightRef.current = true;
    setErrorMsg(null);
    setResultPayment(null);
    setCheckoutState("creating");

    try {
      const attemptSignature = `${orderPayload.organisationId}:${orderPayload.amount}`;
      if (
        !orderAttemptKeyRef.current ||
        orderAttemptKeyRef.current.signature !== attemptSignature
      ) {
        orderAttemptKeyRef.current = {
          signature: attemptSignature,
          key: createClientIdempotencyKey()
        };
      }

      const created = await createPaymentOrder(
        session.accessToken,
        {
          organisationId: orderPayload.organisationId,
          amountPaise: orderPayload.amount
        },
        orderAttemptKeyRef.current.key
      );

      const checkoutKey =
        created.providerOrder.keyId ||
        paymentConfig?.keyId ||
        publicEnv.razorpayKeyId;

      if (!checkoutKey || !checkoutKey.startsWith("rzp_test_")) {
        checkoutInFlightRef.current = false;
        setCheckoutState("failed");
        setErrorMsg(
          "Razorpay Test Mode publishable key (rzp_test_...) is unavailable."
        );
        return;
      }

      const scriptLoaded = await loadRazorpayCheckoutScript();
      const RazorpayCtor = (window as unknown as RazorpayGlobal).Razorpay;
      if (!scriptLoaded || !RazorpayCtor) {
        checkoutInFlightRef.current = false;
        setCheckoutState("failed");
        setErrorMsg(
          "Unable to load Razorpay Test Checkout modal. Order remains pending without charging."
        );
        return;
      }

      setCheckoutState("pending");
      const rzp = new RazorpayCtor({
        key: checkoutKey,
        amount: created.providerOrder.amount,
        currency: "INR",
        name: "WarmBridge (Test Mode)",
        description: `Financial contribution to ${approvedOrgs.find((o) => o.id === selectedOrgId)?.name ?? selectedOrgId}`,
        order_id: created.providerOrder.id,
        theme: { color: "#006BA6" },
        modal: {
          ondismiss: () => {
            checkoutInFlightRef.current = false;
            setCheckoutState("cancelled");
            setErrorMsg(
              "Razorpay Test Mode checkout was closed before payment verification. No payment was recorded as successful."
            );
          }
        },
        handler: (response) => {
          void (async () => {
            if (!session.accessToken) {
              checkoutInFlightRef.current = false;
              return;
            }
            setCheckoutState("verifying");
            try {
              const verified = await verifyRazorpayPayment(
                session.accessToken,
                {
                  orderId: response.razorpay_order_id,
                  paymentId: response.razorpay_payment_id,
                  signature: response.razorpay_signature
                }
              );
              setResultPayment(verified);
              if (verified.paymentStatus === "SUCCESS") {
                orderAttemptKeyRef.current = null;
                setCheckoutState("success");
              } else if (verified.paymentStatus === "FAILED") {
                orderAttemptKeyRef.current = null;
                setCheckoutState("failed");
                setErrorMsg(
                  verified.failureReason ||
                    "Razorpay Test payment failed verification."
                );
              } else {
                setCheckoutState("pending");
                setErrorMsg(
                  "Payment is authorized and awaiting provider capture confirmation before completing."
                );
              }
            } catch (verifyErr) {
              setCheckoutState("failed");
              setErrorMsg(
                verifyErr instanceof ApiError
                  ? verifyErr.message
                  : "Server verification failed. Payment is not marked successful."
              );
            } finally {
              checkoutInFlightRef.current = false;
            }
          })();
        }
      });

      rzp.on("payment.failed", () => {
        checkoutInFlightRef.current = false;
        orderAttemptKeyRef.current = null;
        setCheckoutState("failed");
        setErrorMsg(
          "Payment failed in Razorpay Test Mode sandbox. No funds were charged."
        );
      });

      rzp.open();
    } catch (err) {
      checkoutInFlightRef.current = false;
      setCheckoutState("failed");
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Unable to initiate Razorpay Test Mode order."
      );
    }
  }

  return (
    <DonorOnlyRouteGuard
      session={session}
      actionTitle="Personal Financial Donations Restricted"
      actionDescription="Razorpay Test Mode contributions are restricted to Donor accounts and cannot be created from specialized role accounts."
    >
      <DashboardShell
      sidebar={nav.sidebar}
      sidebarFooter={nav.footer}
      headerRight={
        <StatusPill tone="amber" icon={FlaskConical} label="Razorpay Test Mode" />
      }
    >
      <DashboardContent>
        <div>
          <span className="text-label-sm uppercase tracking-wider text-primary-blue">
            Financial Contribution (Separate Ledger)
          </span>
          <h1 className="text-headline-lg-mobile lg:text-headline-lg text-light-on-surface">
            Donate Funds (Test Mode)
          </h1>
        </div>

        <AlertBanner
          tone="warning"
          icon={FlaskConical}
          title="Test Mode — No Real Money Transferred"
        >
          Financial donations use Razorpay Test Mode in INR (₹1–₹50,000), remain
          strictly separated from physical blanket stock, and only mark
          successful after server signature & provider capture verification.
        </AlertBanner>

        {session.status === "loading" || !loaded ? (
          <Card padding="feature" className="flex items-center gap-wb-md">
            <Loader2
              size={ICON_SIZES.header}
              className="animate-spin text-primary-blue"
              aria-hidden="true"
            />
            <span className="text-body-md text-light-on-surface-muted">
              Loading approved NGOs and Razorpay Test configuration...
            </span>
          </Card>
        ) : (
          <>
            {!checkoutReady ? (
              <AlertBanner
                tone="error"
                icon={AlertCircle}
                title="Razorpay Test Mode Credentials Not Configured"
              >
                Live Test Mode keys (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`,
                and `NEXT_PUBLIC_RAZORPAY_KEY_ID`) are not configured in this
                environment. WarmBridge does not simulate fake payments when
                gateway credentials are absent.
              </AlertBanner>
            ) : null}

            {checkoutState === "success" && resultPayment ? (
              <AlertBanner
                tone="success"
                icon={CheckCircle2}
                title="Test Payment Verified"
              >
                <p>
                  Recorded{" "}
                  <strong className="text-numeric">
                    {formatInrFromPaise(resultPayment.amount)}
                  </strong>{" "}
                  for{" "}
                  <strong>
                    {resultPayment.organisationName ??
                      resultPayment.organisationId}
                  </strong>{" "}
                  (Order{" "}
                  <span className="font-mono">
                    {resultPayment.providerOrderId}
                  </span>
                  ).
                </p>
                <Link
                  href="/donor/donations"
                  className={buttonVariants({
                    variant: "secondary",
                    size: "compact",
                    className: "mt-wb-sm"
                  })}
                >
                  View Financial Receipts
                </Link>
              </AlertBanner>
            ) : null}

            {errorMsg ? (
              <AlertBanner
                tone={checkoutState === "cancelled" ? "warning" : "error"}
                icon={AlertCircle}
                title={
                  checkoutState === "cancelled"
                    ? "Checkout Cancelled"
                    : "Checkout Notice"
                }
              >
                {errorMsg}
              </AlertBanner>
            ) : null}

            <div className="grid grid-cols-1 items-start gap-wb-xl lg:grid-cols-12">
              <form
                onSubmit={(e) => void handleCheckout(e)}
                className="lg:col-span-7"
              >
                <Card padding="feature" className="flex flex-col gap-wb-lg">
                  <label className="flex flex-col gap-wb-xs">
                    <span className="text-label-md text-light-on-surface">
                      1. Select an Approved NGO
                    </span>
                    <select
                      value={selectedOrgId}
                      onChange={(e) => setSelectedOrgId(e.target.value)}
                      disabled={approvedOrgs.length === 0}
                      className="rounded-default border border-light-border bg-light-surface px-wb-md py-wb-sm text-body-md text-light-on-surface"
                    >
                      {approvedOrgs.length === 0 ? (
                        <option value="">
                          No approved NGOs loaded yet
                        </option>
                      ) : (
                        approvedOrgs.map((org) => (
                          <option key={org.id} value={org.id}>
                            {org.name} ({org.id})
                          </option>
                        ))
                      )}
                    </select>
                    {!selectedOrgValid ? (
                      <span className="text-body-sm text-raspberry-pink">
                        Select an approved NGO with an active collection centre
                        to continue.
                      </span>
                    ) : null}
                  </label>

                  <div className="flex flex-col gap-wb-sm">
                    <span className="text-label-md text-light-on-surface">
                      2. Choose Test Amount (INR)
                    </span>
                    <div className="grid grid-cols-2 gap-wb-sm sm:grid-cols-4">
                      {PRESET_AMOUNTS_INR.map((amt) => (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => setAmountRupees(amt)}
                          className={cn(
                            "rounded-btn border py-wb-md text-label-lg text-numeric transition-colors",
                            amountRupees === amt
                              ? "border-primary-blue bg-primary-tint text-on-primary-tint"
                              : "border-light-border bg-light-surface text-light-on-surface"
                          )}
                        >
                          ₹{amt.toLocaleString("en-IN")}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="flex flex-col gap-wb-xs">
                    <span className="text-label-md text-light-on-surface">
                      3. Or enter custom whole-rupee amount (₹1 to ₹50,000)
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={50000}
                      step={1}
                      value={amountRupees}
                      onChange={(e) =>
                        setAmountRupees(Number.parseInt(e.target.value || "0", 10))
                      }
                      className="rounded-default border border-light-border bg-light-surface px-wb-md py-wb-sm text-body-md text-numeric"
                    />
                    {validationErr ? (
                      <span className="text-body-sm text-raspberry-pink">
                        {validationErr}
                      </span>
                    ) : null}
                    {!selectedOrgValid ? (
                      <span className="text-body-sm text-raspberry-pink">
                        Select an approved NGO with an active collection centre
                        to continue.
                      </span>
                    ) : null}
                  </label>

                  <Button
                    type="submit"
                    variant="default"
                    size="action"
                    disabled={
                      !checkoutReady ||
                      Boolean(validationErr) ||
                      !selectedOrgValid ||
                      checkoutState === "creating" ||
                      checkoutState === "pending" ||
                      checkoutState === "verifying"
                    }
                    className="gap-wb-sm"
                  >
                    <Lock size={ICON_SIZES.ui} aria-hidden="true" />
                    <span>
                      {checkoutState === "creating"
                        ? "Creating Test Order..."
                        : checkoutState === "verifying"
                          ? "Verifying Payment Signature..."
                          : "Proceed to Secure Checkout (Test Mode)"}
                    </span>
                  </Button>
                </Card>
              </form>

              <aside className="flex flex-col gap-wb-lg lg:col-span-5">
                <Card padding="feature" className="flex flex-col gap-wb-md">
                  <h2 className="font-heading text-title-lg text-light-on-surface">
                    Contribution Summary
                  </h2>
                  <div className="flex flex-col gap-wb-sm border-t border-light-border pt-wb-sm text-body-sm">
                    <div className="flex justify-between">
                      <span className="text-light-on-surface-muted">
                        Selected NGO
                      </span>
                      <span className="font-semibold">
                        {approvedOrgs.find((o) => o.id === selectedOrgId)?.name ??
                          "—"}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-light-on-surface-muted">Amount</span>
                      <span className="text-title-lg text-primary-blue text-numeric">
                        ₹
                        {Number.isFinite(amountRupees)
                          ? amountRupees.toLocaleString("en-IN")
                          : 0}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-light-on-surface-muted">
                        Physical Blankets
                      </span>
                      <span className="font-semibold text-light-on-surface">
                        Separate (0 blankets added)
                      </span>
                    </div>
                  </div>
                </Card>

                <Card padding="standard" className="flex flex-col gap-wb-sm">
                  <div className="flex items-center gap-wb-sm">
                    <ShieldCheck
                      size={ICON_SIZES.header}
                      className="text-primary-blue"
                      aria-hidden="true"
                    />
                    <h3 className="text-title-md text-light-on-surface">
                      Hosted Verification Guarantees
                    </h3>
                  </div>
                  <p className="text-body-sm text-light-on-surface-muted">
                    WarmBridge never stores card or UPI details. Receipts are
                    issued only after server HMAC signature validation and
                    Razorpay Test Mode capture confirmation.
                  </p>
                </Card>
              </aside>
            </div>
          </>
        )}
      </DashboardContent>
    </DashboardShell>
    </DonorOnlyRouteGuard>
  );
}
