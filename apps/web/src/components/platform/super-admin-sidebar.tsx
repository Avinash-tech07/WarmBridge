"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeftRight,
  Building2,
  ClipboardCheck,
  LayoutDashboard,
  LogOut,
  ScrollText
} from "lucide-react";
import { WarmBridgeLogoMark } from "@/components/layout/public-header";
import { ICON_SIZES } from "@/components/shared/icon";
import { StatusPill, type StatusTone } from "@/components/shared/status-pill";
import { Button } from "@/components/ui/button";
import {
  PAYMENT_STATUS_LABELS,
  type PaymentStatus
} from "@/lib/platform-api";
import { clearSession } from "@/lib/session";
import { cn } from "@/lib/utils";

const PAYMENT_TONES: Record<PaymentStatus, StatusTone> = {
  CREATED: "neutral",
  PENDING: "amber",
  SUCCESS: "success",
  FAILED: "urgent",
  REFUNDED: "info"
};

export function PaymentStatusPill({ status }: { status: PaymentStatus }) {
  return (
    <StatusPill
      tone={PAYMENT_TONES[status]}
      label={PAYMENT_STATUS_LABELS[status]}
    />
  );
}

export function SuperAdminSidebar({
  activeRoute
}: {
  activeRoute: "overview" | "applications" | "organisations" | "audit";
}) {
  const router = useRouter();
  const navItems = [
    {
      id: "overview" as const,
      href: "/admin",
      label: "Platform Overview",
      icon: LayoutDashboard
    },
    {
      id: "applications" as const,
      href: "/admin/applications",
      label: "NGO Applications",
      icon: ClipboardCheck
    },
    {
      id: "organisations" as const,
      href: "/admin/organisations",
      label: "Organisations",
      icon: Building2
    },
    {
      id: "audit" as const,
      href: "/admin/audit",
      label: "Audit Logs",
      icon: ScrollText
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
          aria-label="Super Admin navigation"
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
    footer: (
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
    )
  };
}
