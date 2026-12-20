"use client";
import {NotificationBell} from "@/components/live/realtime";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeftRight,
  LayoutDashboard,
  LogOut,
  Menu,
  X
} from "lucide-react";
import { useOptionalAuthSession } from "@/components/auth/auth-session-provider";
import { PublicPageContainer } from "@/components/layout/containers";
import { ICON_SIZES } from "@/components/shared/icon";
import { UserAvatar } from "@/components/shared/user-avatar";
import { Button, buttonVariants } from "@/components/ui/button";
import { clearSession, resolveDefaultPostLoginRoute } from "@/lib/session";
import { resolveEffectiveAccountCapabilities } from "@/lib/effective-role";
import { cn } from "@/lib/utils";

const navItems = [
  { href: "/#top", label: "Home" },
  { href: "/centres", label: "Centres Discovery" },
  { href: "/#how-it-works", label: "How It Works" },
  { href: "/#trust", label: "Trust" },
  { href: "/team", label: "Team" }
] as const;

export function WarmBridgeLogoMark({
  inverted = false,
  size = 38
}: {
  inverted?: boolean;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 38 38"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <rect
        width="38"
        height="38"
        rx="10"
        fill={inverted ? "#FFFFFF" : "#E8F2FF"}
      />
      <path
        d="M19 8C15.6863 8 13 10.6863 13 14C13 15.1 13.3 16.1 13.8 17H24.2C24.7 16.1 25 15.1 25 14C25 10.6863 22.3137 8 19 8Z"
        fill="#FFBC42"
      />
      <path
        d="M7 26C9.5 20.5 13.9 18 19 18C24.1 18 28.5 20.5 31 26"
        stroke="#006BA6"
        strokeWidth="2.75"
        strokeLinecap="round"
      />
      <path
        d="M11 26V29M19 18V29M27 26V29M7 26H31"
        stroke="#0496FF"
        strokeWidth="2.25"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function PublicHeader() {
  const router = useRouter();
  const sharedAuth = useOptionalAuthSession();
  const [menuOpen, setMenuOpen] = React.useState(false);
  const toggleBtnRef = React.useRef<HTMLButtonElement>(null);

  const sessionStatus = sharedAuth?.state.status ?? "unauthenticated";
  const isAuthenticated = sessionStatus === "authenticated";
  const isLoadingSession = sessionStatus === "loading";
  const caps = resolveEffectiveAccountCapabilities(
    sharedAuth?.state.status === "authenticated"
      ? sharedAuth.state.memberships
      : []
  );
  const showWorkspacesLink =
    isAuthenticated && (!caps.hasSpecializedRole || caps.isMultiSpecializedRole);
  const dashboardHref =
    sharedAuth?.state.status === "authenticated"
      ? resolveDefaultPostLoginRoute(sharedAuth.state.memberships)
      : "/welcome";

  async function handleHeaderSignOut() {
    setMenuOpen(false);
    await clearSession();
    router.push("/login?signedOut=1");
  }

  React.useEffect(() => {
    if (!menuOpen) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMenuOpen(false);
        toggleBtnRef.current?.focus();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [menuOpen]);

  return (
    <header className="sticky top-0 z-40 h-16 border-b border-light-border bg-light-surface lg:h-20">
      <PublicPageContainer className="flex h-full items-center justify-between gap-wb-sm lg:gap-wb-lg">
        <Link
          href="/"
          className="flex items-center gap-wb-sm rounded-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bright-blue lg:gap-wb-md"
        >
          <WarmBridgeLogoMark size={36} />
          <span className="text-title-md text-primary-blue lg:text-title-lg">
            WarmBridge
          </span>
        </Link>

        <nav
          aria-label="Primary navigation"
          className="hidden items-center gap-wb-md xl:flex"
        >
          {navItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="rounded-default px-wb-xs py-wb-xs text-label-lg text-light-on-surface-muted transition-colors duration-150 ease-out hover:text-primary-blue focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bright-blue"
            >
              {item.label}
            </Link>
          ))}
        </nav>
          <NotificationBell/>

        <div className="hidden items-center gap-wb-md xl:flex">
          {isLoadingSession ? (
            <span
              aria-hidden="true"
              className="h-9 w-28 animate-pulse rounded-btn bg-light-border/60"
            />
          ) : isAuthenticated ? (
            <>
              {showWorkspacesLink ? (
                <Link
                  href="/workspaces"
                  className={cn(
                    buttonVariants({ variant: "ghost", size: "action" }),
                    "gap-wb-xs text-label-lg text-primary-blue hover:bg-primary-tint"
                  )}
                >
                  <ArrowLeftRight size={ICON_SIZES.badge} aria-hidden="true" />
                  <span>Workspaces</span>
                </Link>
              ) : null}
              <Link
                href="/profile"
                className={cn(
                  buttonVariants({ variant: "outline", size: "compact" }),
                  "gap-wb-xs"
                )}
              >
                <UserAvatar
                  size="sm"
                  className="h-6 w-6 text-[10px]"
                  name={
                    sharedAuth?.state.status === "authenticated"
                      ? sharedAuth.state.user.name
                      : undefined
                  }
                  email={
                    sharedAuth?.state.status === "authenticated"
                      ? sharedAuth.state.user.email
                      : undefined
                  }
                  avatarUrl={
                    sharedAuth?.state.status === "authenticated"
                      ? sharedAuth.state.avatarUrl
                      : null
                  }
                />
                <span>My Profile</span>
              </Link>
              <Link
                href={dashboardHref}
                className={cn(
                  buttonVariants({ variant: "default", size: "default" }),
                  "gap-wb-xs"
                )}
              >
                <LayoutDashboard size={ICON_SIZES.badge} aria-hidden="true" />
                <span>Dashboard</span>
              </Link>
              <Button
                type="button"
                variant="outline"
                size="compact"
                onClick={() => void handleHeaderSignOut()}
                className="gap-wb-xs text-raspberry-pink"
              >
                <LogOut size={ICON_SIZES.badge} aria-hidden="true" />
                <span>Sign Out</span>
              </Button>
            </>
          ) : (
            <>
              <Link
                href="/login"
                className={cn(
                  buttonVariants({ variant: "ghost", size: "action" }),
                  "text-label-lg text-primary-blue hover:bg-primary-tint"
                )}
              >
                Sign In
              </Link>
              <Link
                href="/register"
                className={buttonVariants({ variant: "default", size: "default" })}
              >
                Create Account
              </Link>
            </>
          )}
        </div>

        <div className="flex items-center gap-wb-sm xl:hidden">
          {isLoadingSession ? null : isAuthenticated ? (
            <Link
              href={dashboardHref}
              className={buttonVariants({ variant: "default", size: "action-sm" })}
            >
              Dashboard
            </Link>
          ) : (
            <Link
              href="/login"
              className={buttonVariants({ variant: "default", size: "action-sm" })}
            >
              Sign In
            </Link>
          )}
          <Button
            ref={toggleBtnRef}
            type="button"
            variant="outline"
            size="icon"
            aria-expanded={menuOpen}
            aria-controls="mobile-public-nav"
            aria-label={
              menuOpen ? "Close navigation menu" : "Open navigation menu"
            }
            onClick={() => setMenuOpen((prev) => !prev)}
          >
            {menuOpen ? (
              <X size={ICON_SIZES.header} strokeWidth={2} aria-hidden="true" />
            ) : (
              <Menu
                size={ICON_SIZES.header}
                strokeWidth={2}
                aria-hidden="true"
              />
            )}
          </Button>
        </div>
      </PublicPageContainer>

      {menuOpen ? (
        <nav
          id="mobile-public-nav"
          aria-label="Mobile navigation"
          className="absolute inset-x-0 top-full z-40 flex flex-col gap-wb-md border-b border-light-border bg-light-surface px-wb-base py-wb-base shadow-card xl:hidden"
        >
          {navItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMenuOpen(false)}
              className="rounded-default py-wb-xs text-label-lg text-light-on-surface-muted transition-colors duration-150 ease-out hover:text-primary-blue focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bright-blue"
            >
              {item.label}
            </Link>
          ))}
          {isLoadingSession ? null : isAuthenticated ? (
            <>
              <Link
                href="/profile"
                onClick={() => setMenuOpen(false)}
                className={cn(
                  buttonVariants({ variant: "outline", size: "default" }),
                  "w-full gap-wb-sm"
                )}
              >
                <span>My Profile</span>
              </Link>
              <Link
                href={dashboardHref}
                onClick={() => setMenuOpen(false)}
                className={cn(
                  buttonVariants({ variant: "default", size: "default" }),
                  "w-full"
                )}
              >
                Open Dashboard
              </Link>
              {showWorkspacesLink ? (
                <Link
                  href="/workspaces"
                  onClick={() => setMenuOpen(false)}
                  className={cn(
                    buttonVariants({ variant: "outline", size: "default" }),
                    "w-full text-primary-blue"
                  )}
                >
                  Switch Workspace
                </Link>
              ) : null}
              <Button
                type="button"
                variant="destructive-outline"
                size="default"
                onClick={() => void handleHeaderSignOut()}
                className="w-full"
              >
                Sign Out
              </Button>
            </>
          ) : (
            <>
              <Link
                href="/login"
                onClick={() => setMenuOpen(false)}
                className={cn(
                  buttonVariants({ variant: "outline", size: "default" }),
                  "w-full text-primary-blue"
                )}
              >
                Sign In
              </Link>
              <Link
                href="/register"
                onClick={() => setMenuOpen(false)}
                className={cn(
                  buttonVariants({ variant: "default", size: "default" }),
                  "w-full"
                )}
              >
                Create Account
              </Link>
            </>
          )}
        </nav>
      ) : null}
    </header>
  );
}
