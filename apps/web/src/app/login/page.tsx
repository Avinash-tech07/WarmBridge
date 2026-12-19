"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import {
  AuthSplitLayout,
  CognitoConfigNotice
} from "@/components/auth/auth-shell";
import { AlertBanner } from "@/components/shared/alert-banner";
import { ICON_SIZES } from "@/components/shared/icon";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  FormError,
  FormField,
  FormLabel,
  Input,
  PasswordInput
} from "@/components/ui/input";
import {
  defaultCognitoAuthAdapter,
  normalizeEmailInput,
  validateEmail
} from "@/lib/cognito-auth";
import {
  clearSession,
  resolveDefaultPostLoginRoute,
  signInAndEstablishSession
} from "@/lib/session";
import { useOptionalAuthSession } from "@/components/auth/auth-session-provider";

function LoginRightPanel() {
  return (
    <>
      <Card padding="standard" elevation="default">
        <svg
          viewBox="0 0 460 320"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="h-auto w-full"
          role="img"
          aria-label="Illustration of WarmBridge blanket relief arch and stacked blankets"
        >
          <rect width="460" height="320" rx="12" fill="#F8FAFC" />
          <circle cx="385" cy="68" r="56" fill="#FFEEDA" />
          <circle cx="385" cy="68" r="30" fill="#FFBC42" />
          <path
            d="M56 232C110 142 180 112 230 112C280 112 350 142 404 232"
            stroke="#006BA6"
            strokeWidth="6"
            strokeLinecap="round"
          />
          <path
            d="M126 232V168M230 232V112M334 232V168M46 232H414"
            stroke="#0496FF"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          <rect x="170" y="244" width="120" height="14" rx="7" fill="#006BA6" />
          <rect x="182" y="226" width="96" height="14" rx="7" fill="#FFBC42" />
          <rect x="194" y="208" width="72" height="14" rx="7" fill="#0496FF" />
        </svg>
      </Card>

      <div className="flex flex-col gap-wb-sm">
        <h2 className="text-headline-md text-light-on-surface">
          One account across every role you earn.
        </h2>
        <p className="text-body-md text-light-on-surface-muted">
          Start as a personal donor, then switch seamlessly into approved
          volunteer, NGO, collection hub, or shelter workspaces.
        </p>
      </div>
    </>
  );
}

function LoginFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const sharedAuth = useOptionalAuthSession();
  const isConfigured = defaultCognitoAuthAdapter.isConfigured();

  const initialEmail = searchParams.get("email") ?? "";
  const nextParam = searchParams.get("next");
  const isVerifiedNotice = searchParams.get("verified") === "1";
  const isExpiredNotice = searchParams.get("expired") === "1";
  const isSignedOutNotice = searchParams.get("signedOut") === "1";

  const [email, setEmail] = React.useState(initialEmail);
  const [password, setPassword] = React.useState("");
  const [fieldErrors, setFieldErrors] = React.useState<{
    email?: string;
    password?: string;
  }>({});
  const [submitError, setSubmitError] = React.useState<{
    code?: string;
    message: string;
  } | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  React.useEffect(() => {
    if (!isConfigured) return;

    if (isSignedOutNotice || isExpiredNotice) {
      void clearSession();
      return;
    }

    if (sharedAuth?.state.status === "authenticated" && !submitting) {
      router.replace(
        resolveDefaultPostLoginRoute(sharedAuth.state.memberships, nextParam)
      );
    }
  }, [
    isConfigured,
    isExpiredNotice,
    isSignedOutNotice,
    nextParam,
    router,
    sharedAuth?.state,
    submitting
  ]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError(null);

    const nextErrors: { email?: string; password?: string } = {};
    const emailErr = validateEmail(email);
    if (emailErr) nextErrors.email = emailErr;
    if (!password) nextErrors.password = "Enter your password.";

    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      return;
    }

    setSubmitting(true);
    try {
      const result = await signInAndEstablishSession({
        email: normalizeEmailInput(email),
        password
      });

      if (result.status === "authenticated") {
        const destination = resolveDefaultPostLoginRoute(
          result.memberships,
          nextParam
        );
        router.replace(destination);
        return;
      }

      if (result.status === "expired") {
        setSubmitError({
          code: "EXPIRED",
          message: result.message
        });
        return;
      }

      if (result.status === "error") {
        setSubmitError({
          code: result.code,
          message: result.message
        });
        return;
      }

      setSubmitError({
        message: "Sign-in did not produce an active session."
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthSplitLayout
      topActionHref="/"
      topActionLabel="Back to Home"
      asideContent={<LoginRightPanel />}
    >
      <div className="flex flex-col gap-wb-sm">
        <span className="text-label-sm uppercase tracking-wider text-primary-blue">
          Single Identity Access
        </span>
        <h1 className="text-display-lg-mobile lg:text-display-lg text-light-on-surface">
          Welcome back
        </h1>
        <p className="text-body-md text-light-on-surface-muted">
          Sign in with your personal WarmBridge account to coordinate blanket
          donations or access approved organisation workspaces.
        </p>
      </div>

      <CognitoConfigNotice configured={isConfigured} />

      {isVerifiedNotice ? (
        <AlertBanner
          tone="success"
          icon={CheckCircle2}
          title="Email verified"
        >
          Your account email is confirmed. Sign in below to sync your WarmBridge
          profile.
        </AlertBanner>
      ) : null}

      {isExpiredNotice ? (
        <AlertBanner
          tone="warning"
          icon={AlertCircle}
          title="Session expired"
        >
          Your authenticated session expired or became invalid. Sign in again to
          continue.
        </AlertBanner>
      ) : null}

      {isSignedOutNotice ? (
        <AlertBanner tone="info" icon={CheckCircle2} title="Signed out">
          Your WarmBridge session has been cleared from this browser.
        </AlertBanner>
      ) : null}

      {submitError ? (
        <AlertBanner
          tone="error"
          icon={AlertCircle}
          title="Unable to sign in"
        >
          <p>{submitError.message}</p>
          {submitError.code === "USER_NOT_CONFIRMED" ? (
            <Link
              href={`/verify-email?email=${encodeURIComponent(
                normalizeEmailInput(email)
              )}`}
              className="mt-wb-xs inline-block text-label-md text-primary-blue underline underline-offset-2"
            >
              Verify your email code
            </Link>
          ) : null}
        </AlertBanner>
      ) : null}

      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-wb-base">
        <FormField>
          <FormLabel htmlFor="login-email">Email address</FormLabel>
          <Input
            id="login-email"
            type="email"
            autoComplete="email"
            placeholder="name@example.org"
            value={email}
            aria-invalid={Boolean(fieldErrors.email)}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          {fieldErrors.email ? (
            <FormError>{fieldErrors.email}</FormError>
          ) : null}
        </FormField>

        <FormField>
          <div className="flex items-center justify-between gap-wb-sm">
            <FormLabel htmlFor="login-password">Password</FormLabel>
            <Link
              href="/forgot-password"
              className="text-label-sm text-primary-blue hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bright-blue"
            >
              Forgot password?
            </Link>
          </div>
          <PasswordInput
            id="login-password"
            autoComplete="current-password"
            placeholder="Enter your password"
            value={password}
            aria-invalid={Boolean(fieldErrors.password)}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          {fieldErrors.password ? (
            <FormError>{fieldErrors.password}</FormError>
          ) : null}
        </FormField>

        <Button
          type="submit"
          variant="default"
          size="default"
          disabled={submitting || !isConfigured}
          className="mt-wb-sm w-full"
        >
          {submitting ? (
            <>
              <Loader2
                size={ICON_SIZES.ui}
                className="animate-spin"
                aria-hidden="true"
              />
              <span>Signing In...</span>
            </>
          ) : (
            <span>Sign In</span>
          )}
        </Button>
      </form>

      <p className="text-center text-body-sm text-light-on-surface-muted">
        New to WarmBridge?{" "}
        <Link
          href="/register"
          className="text-label-md text-primary-blue hover:underline"
        >
          Create an account
        </Link>
      </p>
    </AuthSplitLayout>
  );
}

export default function LoginPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-light-surface text-body-md text-light-on-surface-muted">
          Loading sign-in form...
        </div>
      }
    >
      <LoginFormContent />
    </React.Suspense>
  );
}
