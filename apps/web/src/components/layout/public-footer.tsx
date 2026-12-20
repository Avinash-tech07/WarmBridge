"use client";

import Link from "next/link";
import { useOptionalAuthSession } from "@/components/auth/auth-session-provider";
import { PublicPageContainer } from "@/components/layout/containers";
import { WarmBridgeLogoMark } from "@/components/layout/public-header";
import {
  formatRoleDisplayName,
  resolveEffectiveAccountCapabilities
} from "@/lib/effective-role";

export function PublicFooter() {
  const sharedAuth = useOptionalAuthSession();
  const status = sharedAuth?.state.status ?? "unauthenticated";
  const caps = resolveEffectiveAccountCapabilities(
    sharedAuth?.state.status === "authenticated"
      ? sharedAuth.state.memberships
      : []
  );
  const showDonorParticipate =
    status !== "loading" &&
    !(status === "authenticated" && caps.hasSpecializedRole);

  return (
    <footer className="bg-deep-berry py-wb-2xl text-on-deep-berry lg:py-wb-3xl">
      <PublicPageContainer className="flex flex-col gap-wb-xl">
        <div className="grid grid-cols-1 gap-wb-2xl border-b border-on-berry-tint pb-wb-2xl md:grid-cols-2 lg:grid-cols-12">
          <div className="flex flex-col gap-wb-md lg:col-span-4">
            <div className="flex items-center gap-wb-md">
              <WarmBridgeLogoMark inverted size={34} />
              <span className="text-title-lg text-on-deep-berry">
                WarmBridge
              </span>
            </div>
            <p className="max-w-sm text-body-sm text-berry-tint">
              A winter-relief coordination and verified blanket delivery
              platform connecting donors, NGOs, collection centres, shelters,
              and volunteers.
            </p>
          </div>

          <div className="flex flex-col gap-wb-md lg:col-span-2">
            <h3 className="text-title-md text-on-deep-berry">Quick Links</h3>
            <ul className="flex flex-col gap-wb-sm">
              <li>
                <a
                  href="#top"
                  className="rounded-sm text-body-sm text-berry-tint transition-colors duration-150 ease-out hover:text-on-deep-berry focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-warm-amber"
                >
                  Home
                </a>
              </li>
              <li>
                <a
                  href="#impact"
                  className="rounded-sm text-body-sm text-berry-tint transition-colors duration-150 ease-out hover:text-on-deep-berry focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-warm-amber"
                >
                  Impact Baseline
                </a>
              </li>
              <li>
                <a
                  href="#how-it-works"
                  className="rounded-sm text-body-sm text-berry-tint transition-colors duration-150 ease-out hover:text-on-deep-berry focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-warm-amber"
                >
                  How It Works
                </a>
              </li>
              <li>
                <a
                  href="#trust"
                  className="rounded-sm text-body-sm text-berry-tint transition-colors duration-150 ease-out hover:text-on-deep-berry focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-warm-amber"
                >
                  Trust &amp; Verification
                </a>
              </li>
            </ul>
          </div>

          <div className="flex flex-col gap-wb-md lg:col-span-3">
            <h3 className="text-title-md text-on-deep-berry">
              {status === "authenticated" && caps.hasSpecializedRole
                ? "Active Workspace"
                : "Participate"}
            </h3>
            {status === "loading" ? (
              <p className="text-body-sm text-berry-tint">
                Checking role navigation...
              </p>
            ) : showDonorParticipate ? (
              <ul className="flex flex-col gap-wb-sm">
                <li>
                  <Link
                    href="/donor/pledge"
                    className="rounded-sm text-body-sm text-berry-tint transition-colors duration-150 ease-out hover:text-on-deep-berry focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-warm-amber"
                  >
                    Donate Blankets
                  </Link>
                </li>
                <li>
                  <Link
                    href="/volunteer/apply"
                    className="rounded-sm text-body-sm text-berry-tint transition-colors duration-150 ease-out hover:text-on-deep-berry focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-warm-amber"
                  >
                    Become a Volunteer
                  </Link>
                </li>
                <li>
                  <Link
                    href="/ngo/apply"
                    className="rounded-sm text-body-sm text-berry-tint transition-colors duration-150 ease-out hover:text-on-deep-berry focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-warm-amber"
                  >
                    Register Your NGO
                  </Link>
                </li>
                <li>
                  <Link
                    href="/donor/donate-money"
                    className="rounded-sm text-body-sm text-berry-tint transition-colors duration-150 ease-out hover:text-on-deep-berry focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-warm-amber"
                  >
                    Donate Money (Test Mode)
                  </Link>
                </li>
              </ul>
            ) : (
              <ul className="flex flex-col gap-wb-sm">
                <li>
                  <Link
                    href={caps.defaultWorkspaceHref}
                    className="rounded-sm text-body-sm text-berry-tint transition-colors duration-150 ease-out hover:text-on-deep-berry focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-warm-amber"
                  >
                    Open {formatRoleDisplayName(caps.effectiveAccountRole)}{" "}
                    Workspace
                  </Link>
                </li>
                <li>
                  <Link
                    href="/centres"
                    className="rounded-sm text-body-sm text-berry-tint transition-colors duration-150 ease-out hover:text-on-deep-berry focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-warm-amber"
                  >
                    Centres Directory
                  </Link>
                </li>
              </ul>
            )}
          </div>

          <div className="flex flex-col gap-wb-md lg:col-span-3">
            <h3 className="text-title-md text-on-deep-berry">
              Account &amp; Scope
            </h3>
            <ul className="flex flex-col gap-wb-sm text-body-sm text-berry-tint">
              {status !== "authenticated" && status !== "loading" ? (
                <>
                  <li>
                    <Link
                      href="/login"
                      className="rounded-sm transition-colors duration-150 ease-out hover:text-on-deep-berry focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-warm-amber"
                    >
                      Sign In
                    </Link>
                  </li>
                  <li>
                    <Link
                      href="/register"
                      className="rounded-sm transition-colors duration-150 ease-out hover:text-on-deep-berry focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-warm-amber"
                    >
                      Create Account
                    </Link>
                  </li>
                </>
              ) : null}
              <li>Primary MVP Category: Blankets</li>
              <li>Private Shelter Details Protected</li>
              <li className="text-warm-amber">
                Hackathon Build — Test Mode Ledger Only
              </li>
            </ul>
          </div>
        </div>

        <div className="flex flex-col items-start justify-between gap-wb-sm sm:flex-row sm:items-center">
          <p className="text-body-sm text-berry-tint">
            WarmBridge — Blankets-only winter-relief platform with a separate
            Razorpay Test Mode financial donation workflow.
          </p>
          <p className="text-body-sm text-berry-tint">
            Winter Relief, Reimagined.
          </p>
        </div>
      </PublicPageContainer>
    </footer>
  );
}
