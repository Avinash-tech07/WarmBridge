"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Info, Loader2 } from "lucide-react";
import {
  AuthCenteredLayout,
  CognitoConfigNotice
} from "@/components/auth/auth-shell";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  FormError,
  FormField,
  FormLabel,
  Input,
  PasswordInput
} from "@/components/ui/input";
import {
  AuthServiceError,
  defaultCognitoAuthAdapter,
  evaluatePasswordPolicy,
  normalizeEmailInput,
  validateEmail,
  validateVerificationCode
} from "@/lib/cognito-auth";
import { cn } from "@/lib/utils";

type RecoveryStep = "request" | "reset" | "success";

export default function ForgotPasswordPage() {
  const isConfigured = defaultCognitoAuthAdapter.isConfigured();
  const [step, setStep] = React.useState<RecoveryStep>("request");

  const [email, setEmail] = React.useState("");
  const [code, setCode] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");

  const [emailError, setEmailError] = React.useState<string | null>(null);
  const [resetErrors, setResetErrors] = React.useState<{
    email?: string;
    code?: string;
    newPassword?: string;
    confirmPassword?: string;
  }>({});
  const [infoNotice, setInfoNotice] = React.useState<string | null>(null);
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const policy = evaluatePasswordPolicy(newPassword);

  async function handleRequestCode(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError(null);
    setInfoNotice(null);

    const err = validateEmail(email);
    setEmailError(err);
    if (err) return;

    setSubmitting(true);
    try {
      await defaultCognitoAuthAdapter.forgotPassword(
        normalizeEmailInput(email)
      );
      setInfoNotice(
        "If an account exists for that email address, a 6-digit recovery code has been sent."
      );
      setStep("reset");
    } catch (error) {
      if (error instanceof AuthServiceError) {
        setSubmitError(error.message);
      } else {
        setSubmitError("Unable to process password recovery right now.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmReset(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError(null);

    const nextErrors: typeof resetErrors = {};
    const emailErr = validateEmail(email);
    if (emailErr) nextErrors.email = emailErr;

    const codeErr = validateVerificationCode(code);
    if (codeErr) nextErrors.code = codeErr;

    if (!policy.isValid) {
      nextErrors.newPassword =
        "New password must contain at least 8 characters, upper & lowercase letters, a number, and a special character.";
    }

    if (confirmPassword !== newPassword) {
      nextErrors.confirmPassword = "Passwords do not match.";
    }

    setResetErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    try {
      await defaultCognitoAuthAdapter.confirmPassword({
        email: normalizeEmailInput(email),
        code: code.trim(),
        newPassword
      });
      setStep("success");
    } catch (error) {
      if (error instanceof AuthServiceError) {
        setSubmitError(error.message);
      } else {
        setSubmitError("Unable to reset password right now.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthCenteredLayout
      topActionHref="/login"
      topActionLabel="Back to Sign In"
      footerText="Secured by Amazon Cognito • WarmBridge Account Recovery"
    >
      <div className="flex flex-col gap-wb-sm">
        <span className="text-label-sm uppercase tracking-wider text-primary-blue">
          Account Recovery
        </span>
        <h1 className="text-display-lg-mobile lg:text-display-lg text-light-on-surface">
          Reset your password
        </h1>
        <p className="text-body-md text-light-on-surface-muted">
          Request a recovery code to your registered email, then set a new
          password.
        </p>
      </div>

      <div
        className="flex flex-wrap items-center gap-wb-xs rounded-default border border-light-border bg-light-surface-subtle p-wb-xs"
        role="tablist"
        aria-label="Recovery steps"
      >
        {[
          { key: "request" as const, label: "1. Request Code" },
          { key: "reset" as const, label: "2. Set New Password" }
        ].map((tab) => {
          const active = step === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              disabled={step === "success"}
              onClick={() => {
                setSubmitError(null);
                setStep(tab.key);
              }}
              className={cn(
                "rounded-sm px-wb-md py-wb-xs text-label-sm transition-colors duration-150 ease-out",
                active
                  ? "border border-light-border bg-light-surface text-primary-blue"
                  : "text-light-on-surface-muted hover:text-light-on-surface"
              )}
            >
              {tab.label}
            </button>
          );
        })}
        <span
          className={cn(
            "rounded-sm px-wb-md py-wb-xs text-label-sm",
            step === "success"
              ? "border border-light-border bg-light-surface text-primary-blue"
              : "text-light-on-surface-muted"
          )}
        >
          3. Confirmed
        </span>
      </div>

      <CognitoConfigNotice configured={isConfigured} />

      {infoNotice && step === "reset" ? (
        <AlertBanner tone="info" icon={Info}>
          {infoNotice}
        </AlertBanner>
      ) : null}

      {submitError ? (
        <AlertBanner
          tone="error"
          icon={AlertCircle}
          title="Recovery action failed"
        >
          {submitError}
        </AlertBanner>
      ) : null}

      {step === "request" ? (
        <form
          onSubmit={handleRequestCode}
          noValidate
          className="flex flex-col gap-wb-base"
        >
          <FormField>
            <FormLabel htmlFor="recovery-email">Registered email</FormLabel>
            <Input
              id="recovery-email"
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
                <span>Sending Code...</span>
              </>
            ) : (
              <span>Send recovery code</span>
            )}
          </Button>
        </form>
      ) : null}

      {step === "reset" ? (
        <form
          onSubmit={handleConfirmReset}
          noValidate
          className="flex flex-col gap-wb-base"
        >
          <FormField>
            <FormLabel htmlFor="reset-email">Registered email</FormLabel>
            <Input
              id="reset-email"
              type="email"
              autoComplete="email"
              placeholder="name@example.org"
              value={email}
              aria-invalid={Boolean(resetErrors.email)}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            {resetErrors.email ? (
              <FormError>{resetErrors.email}</FormError>
            ) : null}
          </FormField>

          <FormField>
            <FormLabel htmlFor="reset-code">Verification code</FormLabel>
            <Input
              id="reset-code"
              type="text"
              inputMode="numeric"
              maxLength={6}
              placeholder="Enter 6-digit recovery code"
              value={code}
              aria-invalid={Boolean(resetErrors.code)}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              className="text-numeric"
              required
            />
            {resetErrors.code ? (
              <FormError>{resetErrors.code}</FormError>
            ) : null}
          </FormField>

          <FormField>
            <FormLabel htmlFor="new-pw">New password</FormLabel>
            <PasswordInput
              id="new-pw"
              autoComplete="new-password"
              placeholder="At least 8 characters"
              value={newPassword}
              aria-invalid={Boolean(resetErrors.newPassword)}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />
            {resetErrors.newPassword ? (
              <FormError>{resetErrors.newPassword}</FormError>
            ) : null}
          </FormField>

          <FormField>
            <FormLabel htmlFor="confirm-new-pw">Confirm new password</FormLabel>
            <PasswordInput
              id="confirm-new-pw"
              autoComplete="new-password"
              placeholder="Re-enter new password"
              value={confirmPassword}
              aria-invalid={Boolean(resetErrors.confirmPassword)}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
            />
            {resetErrors.confirmPassword ? (
              <FormError>{resetErrors.confirmPassword}</FormError>
            ) : null}
          </FormField>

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
                <span>Updating Password...</span>
              </>
            ) : (
              <span>Reset Password</span>
            )}
          </Button>
        </form>
      ) : null}

      {step === "success" ? (
        <div className="flex flex-col items-center gap-wb-md py-wb-md text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-success-tint text-success">
            <CheckCircle2 size={28} aria-hidden="true" />
          </div>
          <h2 className="text-headline-md text-light-on-surface">
            Password updated
          </h2>
          <p className="text-body-md text-light-on-surface-muted">
            Your WarmBridge password has been reset. You can now sign in with
            your new credentials.
          </p>
          <Link
            href={`/login?email=${encodeURIComponent(
              normalizeEmailInput(email)
            )}`}
            className={cn(
              buttonVariants({ variant: "default", size: "default" }),
              "w-full"
            )}
          >
            Return to Sign In
          </Link>
        </div>
      ) : null}
    </AuthCenteredLayout>
  );
}
