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
  Home,
  IndianRupee,
  LayoutDashboard,
  LogOut,
  PackageSearch,
  PlusCircle,
  Truck,
  Users,
  Warehouse,
  XCircle
} from "lucide-react";
import { WarmBridgeLogoMark } from "@/components/layout/public-header";
import { ICON_SIZES } from "@/components/shared/icon";
import { StatusPill, type StatusTone } from "@/components/shared/status-pill";
import { Button } from "@/components/ui/button";
import {
  ALLOCATION_STATUS_LABELS,
  PICKUP_TASK_STATUS_LABELS,
  SHELTER_REQUEST_STATUS_LABELS,
  type AllocationStatus,
  type PickupTaskStatus,
  type ShelterRequestStatus
} from "@/lib/allocations-api";
import { clearSession } from "@/lib/session";
import { cn } from "@/lib/utils";

const REQUEST_TONES: Record<ShelterRequestStatus, StatusTone> = {
  SUBMITTED: "amber",
  APPROVED: "primary",
  PARTIALLY_APPROVED: "info",
  REJECTED: "urgent",
  FULFILLED: "success",
  CANCELLED: "neutral"
};

const ALLOCATION_TONES: Record<AllocationStatus, StatusTone> = {
  RESERVED: "amber",
  PICKUP_IN_PROGRESS: "info",
  DELIVERED: "success",
  CANCELLED: "neutral"
};

const TASK_TONES: Record<PickupTaskStatus, StatusTone> = {
  AVAILABLE: "primary",
  CLAIMED: "amber",
  IN_TRANSIT: "info",
  DELIVERED: "success",
  CANCELLED: "neutral"
};

export function ShelterRequestStatusPill({
  status
}: {
  status: ShelterRequestStatus;
}) {
  return (
    <StatusPill
      tone={REQUEST_TONES[status]}
      icon={
        status === "FULFILLED" || status === "APPROVED"
          ? CheckCircle2
          : status === "REJECTED"
            ? XCircle
            : undefined
      }
      label={SHELTER_REQUEST_STATUS_LABELS[status]}
    />
  );
}

export function AllocationStatusPill({
  status
}: {
  status: AllocationStatus;
}) {
  return (
    <StatusPill tone={ALLOCATION_TONES[status]} label={ALLOCATION_STATUS_LABELS[status]} />
  );
}

export function PickupTaskStatusPill({
  status
}: {
  status: PickupTaskStatus;
}) {
  return (
    <StatusPill tone={TASK_TONES[status]} label={PICKUP_TASK_STATUS_LABELS[status]} />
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

export function ShelterSidebar({
  activeRoute,
  orgId,
  shelterId
}: {
  activeRoute: "overview" | "new" | "requests" | "deliveries" | "history";
  orgId?: string;
  shelterId?: string;
}) {
  const qs =
    orgId || shelterId
      ? `?${new URLSearchParams({
          ...(orgId ? { orgId } : {}),
          ...(shelterId ? { shelterId } : {})
        }).toString()}`
      : "";

  const navItems = [
    {
      id: "overview" as const,
      href: `/shelter${qs}`,
      label: "Shelter Overview",
      icon: Home
    },
    {
      id: "new" as const,
      href: `/shelter/request${qs}`,
      label: "New Request",
      icon: PlusCircle
    },
    {
      id: "requests" as const,
      href: `/shelter/requests${qs}`,
      label: "My Requests",
      icon: ClipboardCheck
    },
    {
      id: "deliveries" as const,
      href: `/shelter/deliveries${qs}`,
      label: "Incoming Deliveries",
      icon: Truck
    },
    {
      id: "history" as const,
      href: `/shelter/history${qs}`,
      label: "Delivery History",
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
        <nav
          aria-label="Shelter navigation"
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

export function NgoAdminSidebar({
  activeRoute,
  orgId
}: {
  activeRoute:
    | "overview"
    | "centres"
    | "shelters"
    | "team"
    | "inventory"
    | "requests"
    | "allocations"
    | "ledger";
  orgId?: string;
}) {
  const qs = orgId
    ? `?${new URLSearchParams({ orgId }).toString()}`
    : "";

  const navItems = [
    {
      id: "overview" as const,
      href: `/ngo/overview${qs}`,
      label: "NGO Overview",
      icon: LayoutDashboard
    },
    {
      id: "centres" as const,
      href: `/ngo/centres${qs}`,
      label: "Collection Centres",
      icon: Warehouse
    },
    {
      id: "shelters" as const,
      href: `/ngo/shelters${qs}`,
      label: "Shelters",
      icon: Home
    },
    {
      id: "team" as const,
      href: `/ngo/volunteers${qs}`,
      label: "Volunteers & Invites",
      icon: Users
    },
    {
      id: "inventory" as const,
      href: `/ngo/inventory${qs}`,
      label: "Blanket Inventory",
      icon: Boxes
    },
    {
      id: "requests" as const,
      href: `/ngo/requests${qs}`,
      label: "Shelter Requests",
      icon: ClipboardCheck
    },
    {
      id: "allocations" as const,
      href: `/ngo/allocations${qs}`,
      label: "Allocations & Tasks",
      icon: Truck
    },
    {
      id: "ledger" as const,
      href: `/ngo/ledger${qs}`,
      label: "Financial Ledger",
      icon: IndianRupee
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
          aria-label="NGO Admin navigation"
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

export function VolunteerSidebar({
  activeRoute,
  orgId
}: {
  activeRoute: "overview" | "pickups" | "active" | "history";
  orgId?: string;
}) {
  const qs = orgId
    ? `?${new URLSearchParams({ orgId }).toString()}`
    : "";

  const navItems = [
    {
      id: "overview" as const,
      href: `/volunteer${qs}`,
      label: "Overview",
      icon: LayoutDashboard
    },
    {
      id: "pickups" as const,
      href: `/volunteer/pickups${qs}`,
      label: "Available Pickups",
      icon: PackageSearch
    },
    {
      id: "active" as const,
      href: `/volunteer${qs}#active-tasks`,
      label: "Active Tasks",
      icon: Truck
    },
    {
      id: "history" as const,
      href: `/volunteer/history${qs}`,
      label: "Delivery History",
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
        <nav
          aria-label="Volunteer navigation"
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
