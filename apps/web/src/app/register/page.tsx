"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Loader2, ShieldCheck } from "lucide-react";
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
  AuthServiceError,
  defaultCognitoAuthAdapter,
  evaluatePasswordPolicy,
  normalizeEmailInput,
  validateEmail
} from "@/lib/cognito-auth";
import { cn } from "@/lib/utils";

function RegisterRightPanel() {
  return (
    <Card padding="feature" elevation="default" spacing="relaxed">
      <div className="flex items-center gap-wb-md">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-primary-tint text-primary-blue">
          <ShieldCheck size={ICON_SIZES.feature} aria-hidden="true" />
        </div>
        <div>
          <h2 className="text-title-lg text-light-on-surface">
            Verified Role Governance
          </h2>
          <p className="text-body-sm text-light-on-surface-muted">
            Protecting winter-relief accountability
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-wb-md">
        <div className="flex items-start gap-wb-md rounded-md border border-light-border bg-light-surface-subtle p-wb-base">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary-blue text-label-sm text-on-primary-blue text-numeric">
            1
          </span>
          <div>
            <p className="text-title-md text-light-on-surface">
              Create one personal account
            </p>
            <p className="text-body-sm text-light-on-surface-muted">
              Start immediately as a donor to pledge winter blankets.
            </p>
          </div>
        </div>

        <div className="flex items-start gap-wb-md rounded-md border border-light-border bg-light-surface-subtle p-wb-base">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-warm-amber text-label-sm text-on-warm-amber text-numeric">
            2
          </span>
          <div>
            <p className="text-title-md text-light-on-surface">
              Apply for volunteer or NGO roles
            </p>
            <p className="text-body-sm text-light-on-surface-muted">
              Operational and admin roles are granted only after verification
              and approval. Super Admin accounts cannot self-register.
            </p>
          </div>
        </div>
      </div>
    </Card>
  );
}

export default function RegisterPage() {
  const router = useRouter();
  const isConfigured = defaultCognitoAuthAdapter.isConfigured();

  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [acceptedTerms, setAcceptedTerms] = React.useState(false);
  const [fieldErrors, setFieldErrors] = React.useState<{
    name?: string;
    email?: string;
    password?: string;
    confirmPassword?: string;
    terms?: string;
  }>({});
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const policy = evaluatePasswordPolicy(password);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError(null);

    const nextErrors: typeof fieldErrors = {};
    const trimmedName = name.trim();
    if (trimmedName.length < 2 || trimmedName.length > 120) {
      nextErrors.name = "Enter your full name (2 to 120 characters).";
    }

    const emailErr = validateEmail(email);
    if (emailErr) {
      nextErrors.email = emailErr;
    }

    if (!policy.isValid) {
      nextErrors.password =
        "Password must meet all four complexity requirements below.";
    }

    if (confirmPassword !== password) {
      nextErrors.confirmPassword = "Passwords do not match.";
    }

    if (!acceptedTerms) {
      nextErrors.terms =
        "Acknowledge the single-identity and blankets-only MVP terms to continue.";
    }

    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      return;
    }

    setSubmitting(true);
    try {
      const normalized = normalizeEmailInput(email);
      const result = await defaultCognitoAuthAdapter.signUp({
        name: trimmedName,
        email: normalized,
        password
      });

      if (result.userConfirmed) {
        router.push(
          `/login?verified=1&email=${encodeURIComponent(result.email)}`
        );
      } else {
        router.push(`/verify-email?email=${encodeURIComponent(result.email)}`);
      }
    } catch (error) {
      if (error instanceof AuthServiceError) {
        setSubmitError(error.message);
      } else {
        setSubmitError("Unable to create account right now. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthSplitLayout
      topActionHref="/login"
      topActionLabel="Sign In"
      footerRightLabel="Single Identity System"
      asideContent={<RegisterRightPanel />}
    >
      <div className="flex flex-col gap-wb-sm">
        <span className="text-label-sm uppercase tracking-wider text-primary-blue">
          Personal Account Registration
        </span>
        <h1 className="text-display-lg-mobile lg:text-display-lg text-light-on-surface">
          Create your account
        </h1>
        <p className="text-body-md text-light-on-surface-muted">
          Every participant starts with one personal donor-ready identity.
          Volunteer and NGO roles require separate backend approval after
          sign-up.
        </p>
      </div>

      <CognitoConfigNotice configured={isConfigured} />

      {submitError ? (
        <AlertBanner
          tone="error"
          icon={AlertCircle}
          title="Registration failed"
        >
          {submitError}
        </AlertBanner>
      ) : null}

      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-wb-base">
        <FormField>
          <FormLabel htmlFor="reg-name">Full name</FormLabel>
          <Input
            id="reg-name"
            type="text"
            autoComplete="name"
            placeholder="Maya Patel"
            value={name}
            aria-invalid={Boolean(fieldErrors.name)}
            onChange={(e) => setName(e.target.value)}
            required
          />
          {fieldErrors.name ? <FormError>{fieldErrors.name}</FormError> : null}
        </FormField>

        <FormField>
          <FormLabel htmlFor="reg-email">Email address</FormLabel>
          <Input
            id="reg-email"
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
          <FormLabel htmlFor="reg-password">Password</FormLabel>
          <PasswordInput
            id="reg-password"
            autoComplete="new-password"
            placeholder="Create a strong password"
            value={password}
            aria-invalid={Boolean(fieldErrors.password)}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          {fieldErrors.password ? (
            <FormError>{fieldErrors.password}</FormError>
          ) : null}
        </FormField>

        <FormField>
          <FormLabel htmlFor="reg-confirm">Confirm password</FormLabel>
          <PasswordInput
            id="reg-confirm"
            autoComplete="new-password"
            placeholder="Re-enter your password"
            value={confirmPassword}
            aria-invalid={Boolean(fieldErrors.confirmPassword)}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
          />
          {fieldErrors.confirmPassword ? (
            <FormError>{fieldErrors.confirmPassword}</FormError>
          ) : null}
        </FormField>

        <div className="flex flex-col gap-wb-xs rounded-md border border-light-border bg-light-surface-subtle p-wb-md">
          <p className="text-label-sm text-light-on-surface">
            Password requirements
          </p>
          <div className="grid grid-cols-1 gap-wb-xs sm:grid-cols-2">
            {[
              { ok: policy.minLength, text: "At least 8 characters" },
              {
                ok: policy.hasUppercase && policy.hasLowercase,
                text: "Upper & lowercase"
              },
              { ok: policy.hasNumber, text: "One number" },
              { ok: policy.hasSpecial, text: "Special character" }
            ].map((item) => (
              <span
                key={item.text}
                className={cn(
                  "inline-flex items-center gap-wb-xs text-body-sm",
                  item.ok
                    ? "text-on-success-tint font-medium"
                    : "text-light-on-surface-muted"
                )}
              >
                <CheckCircle2
                  size={ICON_SIZES.badge}
                  className={item.ok ? "text-success" : "text-primary-blue"}
                  aria-hidden="true"
                />
                <span>{item.text}</span>
              </span>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-wb-xs">
          <label className="flex cursor-pointer items-start gap-wb-sm">
            <input
              type="checkbox"
              checked={acceptedTerms}
              onChange={(e) => setAcceptedTerms(e.target.checked)}
              className="mt-1 h-4 w-4 rounded-sm border-light-border-strong text-primary-blue focus:ring-2 focus:ring-bright-blue"
            />
            <span className="text-body-sm text-light-on-surface-muted">
              I confirm this personal account starts with default Donor access
              under WarmBridge&apos;s blankets-only MVP governance rules.
            </span>
          </label>
          {fieldErrors.terms ? (
            <FormError>{fieldErrors.terms}</FormError>
          ) : null}
        </div>

        <Button
          type="submit"
          variant="default"
          size="default"
          disabled={submitting || !isConfigured}
          className="mt-wb-xs w-full"
        >
          {submitting ? (
            <>
              <Loader2
                size={ICON_SIZES.ui}
                className="animate-spin"
                aria-hidden="true"
              />
              <span>Creating Account...</span>
            </>
          ) : (
            <span>Create Account</span>
          )}
        </Button>
      </form>

      <p className="text-center text-body-sm text-light-on-surface-muted">
        Already have an account?{" "}
        <Link
          href="/login"
          className="text-label-md text-primary-blue hover:underline"
        >
          Sign In
        </Link>
      </p>
    </AuthSplitLayout>
  );
}
