"use client";

import * as React from "react";
import Link from "next/link";
import {
  Building2,
  ClipboardCheck,
  LayoutDashboard,
  ScrollText
} from "lucide-react";
import { WarmBridgeLogoMark } from "@/components/layout/public-header";
import { SidebarFooterActions } from "@/components/layout/sidebar-footer-actions";
import { ICON_SIZES } from "@/components/shared/icon";
import { StatusPill, type StatusTone } from "@/components/shared/status-pill";
import {
  PAYMENT_STATUS_LABELS,
  type PaymentStatus
} from "@/lib/platform-api";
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
  activeRoute: "overview" | "applications" | "organisations" | "audit" | "profile";
}) {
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
    footer: <SidebarFooterActions activeProfile={activeRoute === "profile"} />
  };
}
