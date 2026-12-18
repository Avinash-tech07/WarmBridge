import type * as React from "react";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { WarmBridgeLogoMark } from "@/components/layout/public-header";
import { AlertBanner } from "@/components/shared/alert-banner";
import { Card } from "@/components/ui/card";

export function CognitoConfigNotice({ configured }: { configured: boolean }) {
  if (configured) return null;

  return (
    <AlertBanner
      tone="warning"
      icon={AlertTriangle}
      title="Amazon Cognito Not Configured"
    >
      Set real <code className="font-mono">NEXT_PUBLIC_COGNITO_USER_POOL_ID</code>{" "}
      and <code className="font-mono">NEXT_PUBLIC_COGNITO_CLIENT_ID</code>{" "}
      values in <code className="font-mono">apps/web/.env.local</code> before
      live sign-up or sign-in. Placeholder environments fail closed.
    </AlertBanner>
  );
}

export function AuthSplitLayout({
  topActionHref,
  topActionLabel,
  footerRightLabel = "WarmBridge Relief Network",
  asideContent,
  children
}: {
  topActionHref: string;
  topActionLabel: string;
  footerRightLabel?: string;
  asideContent: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="grid min-h-screen grid-cols-1 bg-light-surface text-light-on-surface lg:grid-cols-12">
      <div className="flex flex-col justify-between bg-light-surface px-wb-base py-wb-lg sm:px-wb-xl lg:col-span-6 lg:px-wb-3xl lg:py-wb-xl">
        <header className="flex items-center justify-between gap-wb-md">
          <Link
            href="/"
            className="flex items-center gap-wb-sm rounded-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bright-blue lg:gap-wb-md"
          >
            <WarmBridgeLogoMark size={36} />
            <span className="text-title-md text-primary-blue lg:text-title-lg">
              WarmBridge
            </span>
          </Link>
          <Link
            href={topActionHref}
            className="rounded-default px-wb-xs py-wb-xs text-label-md text-light-on-surface-muted transition-colors duration-150 ease-out hover:text-primary-blue focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bright-blue"
          >
            {topActionLabel}
          </Link>
        </header>

        <main className="mx-auto flex w-full max-w-md flex-col gap-wb-lg py-wb-xl lg:py-wb-2xl">
          {children}
        </main>

        <footer className="flex flex-wrap items-center justify-between gap-wb-sm border-t border-light-border pt-wb-base text-body-sm text-light-on-surface-muted">
          <span>Secured by Amazon Cognito</span>
          <span>{footerRightLabel}</span>
        </footer>
      </div>

      <aside className="hidden flex-col items-center justify-center border-l border-light-border bg-light-surface-subtle p-wb-3xl lg:col-span-6 lg:flex">
        <div className="flex w-full max-w-lg flex-col gap-wb-xl">
          {asideContent}
        </div>
      </aside>
    </div>
  );
}

export function AuthCenteredLayout({
  topActionHref,
  topActionLabel,
  footerText,
  children
}: {
  topActionHref: string;
  topActionLabel: string;
  footerText: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col justify-between bg-light-surface-subtle px-wb-base py-wb-lg text-light-on-surface sm:px-wb-xl lg:py-wb-xl">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between gap-wb-md">
        <Link
          href="/"
          className="flex items-center gap-wb-sm rounded-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bright-blue lg:gap-wb-md"
        >
          <WarmBridgeLogoMark size={36} />
          <span className="text-title-md text-primary-blue lg:text-title-lg">
            WarmBridge
          </span>
        </Link>
        <Link
          href={topActionHref}
          className="rounded-default px-wb-xs py-wb-xs text-label-md text-light-on-surface-muted transition-colors duration-150 ease-out hover:text-primary-blue focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bright-blue"
        >
          {topActionLabel}
        </Link>
      </header>

      <main className="mx-auto my-wb-lg w-full max-w-lg lg:my-wb-xl">
        <Card
          padding="feature"
          elevation="default"
          spacing="relaxed"
          className="bg-light-surface"
        >
          {children}
        </Card>
      </main>

      <footer className="mx-auto w-full max-w-5xl text-center">
        <p className="text-body-sm text-light-on-surface-muted">{footerText}</p>
      </footer>
    </div>
  );
}
