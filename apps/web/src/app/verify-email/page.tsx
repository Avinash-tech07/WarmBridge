"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Info,
  Loader2,
  MailCheck
} from "lucide-react";
import {
  AuthCenteredLayout,
  CognitoConfigNotice
} from "@/components/auth/auth-shell";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { StatusPill } from "@/components/shared/status-pill";
import { Button } from "@/components/ui/button";
import {
  FormError,
  FormField,
  FormLabel,
  Input
} from "@/components/ui/input";
import {
  AuthServiceError,
  defaultCognitoAuthAdapter,
  maskEmailForDisplay,
  normalizeEmailInput,
  validateEmail,
  validateVerificationCode
} from "@/lib/cognito-auth";

function VerifyEmailContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isConfigured = defaultCognitoAuthAdapter.isConfigured();

  const initialEmail = searchParams.get("email") ?? "";
  const [email, setEmail] = React.useState(initialEmail);
  const [editingEmail, setEditingEmail] = React.useState(!initialEmail);
  const [digits, setDigits] = React.useState<string[]>(["", "", "", "", "", ""]);
  const digitRefs = React.useRef<Array<HTMLInputElement | null>>([]);

  const [emailError, setEmailError] = React.useState<string | null>(null);
  const [codeError, setCodeError] = React.useState<string | null>(null);
  const [statusError, setStatusError] = React.useState<{
    code?: string;
    message: string;
  } | null>(null);
  const [resendMessage, setResendMessage] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [resending, setResending] = React.useState(false);

  const combinedCode = digits.join("");

  function updateDigit(index: number, rawValue: string) {
    const cleaned = rawValue.replace(/\D/g, "");
    if (!cleaned) {
      const next = [...digits];
      next[index] = "";
      setDigits(next);
      return;
    }

    // Handle paste of multi-digit code into any box cleanly.
    if (cleaned.length > 1) {
      const next = [...digits];
      for (let offset = 0; offset < 6 && index + offset < 6; offset += 1) {
        next[index + offset] = cleaned[offset] ?? "";
      }
      setDigits(next);
      const focusTarget = Math.min(5, index + cleaned.length - 1);
      digitRefs.current[focusTarget]?.focus();
      return;
    }

    const next = [...digits];
    next[index] = cleaned;
    setDigits(next);
    if (index < 5) {
      digitRefs.current[index + 1]?.focus();
    }
  }

  function handleDigitKeyDown(
    index: number,
    event: React.KeyboardEvent<HTMLInputElement>
  ) {
    if (event.key === "Backspace" && !digits[index] && index > 0) {
      digitRefs.current[index - 1]?.focus();
    } else if (event.key === "ArrowLeft" && index > 0) {
      digitRefs.current[index - 1]?.focus();
    } else if (event.key === "ArrowRight" && index < 5) {
      digitRefs.current[index + 1]?.focus();
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatusError(null);
    setResendMessage(null);

    const nextEmailErr = validateEmail(email);
    const nextCodeErr = validateVerificationCode(combinedCode);
    setEmailError(nextEmailErr);
    setCodeError(nextCodeErr);

    if (nextEmailErr || nextCodeErr) {
      return;
    }

    setSubmitting(true);
    try {
      const normalized = normalizeEmailInput(email);
      await defaultCognitoAuthAdapter.confirmSignUp({
        email: normalized,
        code: combinedCode
      });
      router.push(`/login?verified=1&email=${encodeURIComponent(normalized)}`);
    } catch (error) {
      if (error instanceof AuthServiceError) {
        setStatusError({ code: error.code, message: error.message });
      } else {
        setStatusError({
          message: "Unable to verify confirmation code. Please try again."
        });
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResend() {
    setStatusError(null);
    setResendMessage(null);

    const nextEmailErr = validateEmail(email);
    setEmailError(nextEmailErr);
    if (nextEmailErr) {
      setEditingEmail(true);
      return;
    }

    setResending(true);
    try {
      await defaultCognitoAuthAdapter.resendConfirmationCode(
        normalizeEmailInput(email)
      );
      setResendMessage(
        "A fresh 6-digit confirmation code has been requested for your email."
      );
    } catch (error) {
      if (error instanceof AuthServiceError) {
        setStatusError({ code: error.code, message: error.message });
      } else {
        setStatusError({
          message: "Unable to resend verification code right now."
        });
      }
    } finally {
      setResending(false);
    }
  }

  return (
    <AuthCenteredLayout
      topActionHref="/login"
      topActionLabel="Back to Sign In"
      footerText="Secured by Amazon Cognito • WarmBridge Account Verification"
    >
      <div className="flex items-center justify-between gap-wb-md">
        <div className="flex h-12 w-12 items-center justify-center rounded-md bg-primary-tint text-primary-blue">
          <MailCheck size={ICON_SIZES.feature} aria-hidden="true" />
        </div>
        <StatusPill tone="info" label="Account Email Verification" />
      </div>

      <div className="flex flex-col gap-wb-sm">
        <h1 className="text-display-lg-mobile lg:text-display-lg text-light-on-surface">
          Verify your email
        </h1>
        <p className="text-body-md text-light-on-surface-muted">
          {email && !editingEmail ? (
            <>
              Enter the 6-digit account confirmation code sent to{" "}
              <strong className="font-semibold text-light-on-surface">
                {maskEmailForDisplay(email)}
              </strong>
              .
            </>
          ) : (
            "Enter your registered email address and the 6-digit confirmation code sent by Cognito."
          )}
        </p>
      </div>

      <AlertBanner tone="info" icon={Info}>
        This is for <strong>account email verification</strong> only, not
        shelter delivery one-time-code verification.
      </AlertBanner>

      <CognitoConfigNotice configured={isConfigured} />

      {statusError ? (
        <AlertBanner
          tone={statusError.code === "EXPIRED_CODE" ? "warning" : "error"}
          icon={statusError.code === "EXPIRED_CODE" ? Clock : AlertCircle}
          title={
            statusError.code === "EXPIRED_CODE"
              ? "Verification code expired"
              : "Verification failed"
          }
        >
          {statusError.message}
        </AlertBanner>
      ) : null}

      {resendMessage ? (
        <AlertBanner tone="success" icon={CheckCircle2}>
          {resendMessage}
        </AlertBanner>
      ) : null}

      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-wb-lg">
        {editingEmail ? (
          <FormField>
            <FormLabel htmlFor="verify-email">Registered email address</FormLabel>
            <Input
              id="verify-email"
              type="email"
              autoComplete="email"
              placeholder="name@example.org"
              value={email}
              aria-invalid={Boolean(emailError)}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            {emailError ? <FormError>{emailError}</FormError> : null}
          </FormField>
        ) : null}

        <div className="flex flex-col gap-wb-sm">
          <FormLabel>Six-digit verification code</FormLabel>
          <div className="grid grid-cols-6 gap-wb-sm">
            {digits.map((digit, index) => (
              <input
                key={index}
                ref={(el) => {
                  digitRefs.current[index] = el;
                }}
                type="text"
                inputMode="numeric"
                autoComplete={index === 0 ? "one-time-code" : "off"}
                maxLength={6}
                aria-label={`Verification digit ${index + 1}`}
                aria-invalid={Boolean(codeError)}
                value={digit}
                onChange={(e) => updateDigit(index, e.target.value)}
                onKeyDown={(e) => handleDigitKeyDown(index, e)}
                className="h-12 w-full rounded-default border border-light-border bg-light-surface text-center text-title-lg text-numeric text-light-on-surface outline-none transition-colors duration-150 ease-out focus-visible:border-bright-blue focus-visible:ring-2 focus-visible:ring-bright-blue/25 aria-invalid:border-raspberry-pink"
              />
            ))}
          </div>
          {codeError ? <FormError>{codeError}</FormError> : null}
        </div>

        <Button
          type="submit"
          variant="default"
          size="default"
          disabled={submitting || !isConfigured}
          className="w-full"
        >
          {submitting ? (
            <>
              <Loader2
                size={ICON_SIZES.ui}
                className="animate-spin"
                aria-hidden="true"
              />
              <span>Verifying...</span>
            </>
          ) : (
            <span>Verify Email</span>
          )}
        </Button>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-wb-sm border-t border-light-border pt-wb-sm">
        <Button
          type="button"
          variant="link"
          size="compact-tight"
          disabled={resending || !isConfigured}
          onClick={() => void handleResend()}
        >
          {resending ? "Resending..." : "Resend Code"}
        </Button>

        {editingEmail ? (
          <Link
            href="/register"
            className="text-label-md text-light-on-surface-muted hover:text-primary-blue"
          >
            Back to registration
          </Link>
        ) : (
          <button
            type="button"
            onClick={() => setEditingEmail(true)}
            className="text-label-md text-light-on-surface-muted hover:text-primary-blue"
          >
            Change email
          </button>
        )}
      </div>
    </AuthCenteredLayout>
  );
}

export default function VerifyEmailPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-light-surface-subtle text-body-md text-light-on-surface-muted">
          Loading verification form...
        </div>
      }
    >
      <VerifyEmailContent />
    </React.Suspense>
  );
}
