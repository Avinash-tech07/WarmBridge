"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeftRight,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  History,
  Inbox,
  IndianRupee,
  LayoutDashboard,
  LogOut,
  PackagePlus,
  Truck,
  UserPlus,
  XCircle
} from "lucide-react";
import { WarmBridgeLogoMark } from "@/components/layout/public-header";
import { ICON_SIZES } from "@/components/shared/icon";
import { StatusPill, type StatusTone } from "@/components/shared/status-pill";
import { Button } from "@/components/ui/button";
import {
  DONATION_STATUS_LABELS,
  type DonationStatus
} from "@/lib/donations-api";
import { clearSession } from "@/lib/session";
import { cn } from "@/lib/utils";

const STATUS_TONE_MAP: Record<DonationStatus, StatusTone> = {
  PLEDGED: "amber",
  ACCEPTED: "success",
  PARTIALLY_ACCEPTED: "info",
  REJECTED: "urgent",
  CLOSED: "neutral"
};

export function DonationStatusPill({ status }: { status: DonationStatus }) {
  return (
    <StatusPill
      tone={STATUS_TONE_MAP[status]}
      icon={
        status === "ACCEPTED"
          ? CheckCircle2
          : status === "REJECTED"
            ? XCircle
            : undefined
      }
      label={DONATION_STATUS_LABELS[status]}
    />
  );
}

function SidebarFooterActions() {
  const router = useRouter();
  return (
    <div className="flex flex-col gap-wb-xs">
      <Link
        href="/workspaces"
        className="flex items-center gap-wb-md rounded-btn px-wb-md py-wb-sm text-label-md text-light-on-surface-muted transition-colors duration-150 ease-out hover:bg-light-surface-subtle hover:text-primary-blue"
      >
        <ArrowLeftRight size={ICON_SIZES.ui} aria-hidden="true" />
        <span>Switch Workspace</span>
      </Link>
      <Button
        type="button"
        variant="ghost"
        size="compact"
        onClick={() => {
          void clearSession().then(() => {
            router.push("/login?signedOut=1");
          });
        }}
        className="justify-start gap-wb-md px-wb-md py-wb-sm text-label-md text-raspberry-pink hover:bg-raspberry-tint"
      >
        <LogOut size={ICON_SIZES.ui} aria-hidden="true" />
        <span>Sign Out</span>
      </Button>
    </div>
  );
}

export function DonorSidebar({
  activeRoute
}: {
  activeRoute: "overview" | "pledge" | "donate-money" | "history";
}) {
  const navItems = [
    {
      id: "overview" as const,
      href: "/donor",
      label: "Overview",
      icon: LayoutDashboard
    },
    {
      id: "pledge" as const,
      href: "/donor/pledge",
      label: "Donate Blankets",
      icon: PackagePlus
    },
    {
      id: "donate-money" as const,
      href: "/donor/donate-money",
      label: "Donate Money (Test)",
      icon: IndianRupee
    },
    {
      id: "history" as const,
      href: "/donor/donations",
      label: "My Donations",
      icon: History
    }
  ];

  return {
    sidebar: (
      <div className="flex flex-col gap-wb-xl">
        <Link href="/" className="flex items-center gap-wb-md px-wb-sm">
          <WarmBridgeLogoMark size={34} />
          <span className="font-heading text-title-lg text-primary-blue">
            WarmBridge
          </span>
        </Link>
        <nav aria-label="Donor navigation" className="flex flex-col gap-wb-xs">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeRoute === item.id;
            return (
              <Link
                key={item.id}
                href={item.href}
                className={cn(
                  "flex items-center gap-wb-md rounded-btn px-wb-md py-wb-sm text-label-md transition-colors duration-150 ease-out",
                  active
                    ? "bg-primary-blue text-on-primary-blue"
                    : "text-light-on-surface-muted hover:bg-light-surface-subtle hover:text-primary-blue"
                )}
              >
                <Icon size={ICON_SIZES.ui} aria-hidden="true" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    ),
    footer: <SidebarFooterActions />
  };
}

export function CentreSidebar({
  activeRoute,
  orgId,
  centreId
}: {
  activeRoute:
    | "overview"
    | "incoming"
    | "walk-in"
    | "inspect"
    | "inventory"
    | "pickups";
  orgId?: string;
  centreId?: string;
}) {
  const qs =
    orgId || centreId
      ? `?${new URLSearchParams({
          ...(orgId ? { orgId } : {}),
          ...(centreId ? { centreId } : {})
        }).toString()}`
      : "";

  const navItems = [
    {
      id: "overview" as const,
      href: `/centre${qs}`,
      label: "Centre Overview",
      icon: LayoutDashboard
    },
    {
      id: "incoming" as const,
      href: `/centre/incoming${qs}`,
      label: "Incoming Pledges",
      icon: Inbox
    },
    {
      id: "walk-in" as const,
      href: `/centre/walk-in${qs}`,
      label: "Walk-in Intake",
      icon: UserPlus
    },
    {
      id: "inspect" as const,
      href: `/centre/inspect${qs}`,
      label: "Inspect & Receive",
      icon: ClipboardCheck
    },
    {
      id: "inventory" as const,
      href: `/centre/inventory${qs}`,
      label: "Centre Inventory",
      icon: Boxes
    },
    {
      id: "pickups" as const,
      href: `/centre/pickups${qs}`,
      label: "Pickup & Handover",
      icon: Truck
    }
  ];

  return {
    sidebar: (
      <div className="flex flex-col gap-wb-xl">
        <Link href="/" className="flex items-center gap-wb-md px-wb-sm">
          <WarmBridgeLogoMark size={34} />
          <span className="font-heading text-title-lg text-primary-blue">
            WarmBridge
          </span>
        </Link>
        <nav
          aria-label="Collection centre navigation"
          className="flex flex-col gap-wb-xs"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeRoute === item.id;
            return (
              <Link
                key={item.id}
                href={item.href}
                className={cn(
                  "flex items-center gap-wb-md rounded-btn px-wb-md py-wb-sm text-label-md transition-colors duration-150 ease-out",
                  active
                    ? "bg-primary-blue text-on-primary-blue"
                    : "text-light-on-surface-muted hover:bg-light-surface-subtle hover:text-primary-blue"
                )}
              >
                <Icon size={ICON_SIZES.ui} aria-hidden="true" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    ),
    footer: <SidebarFooterActions />
  };
}
