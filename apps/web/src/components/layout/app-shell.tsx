"use client";

import * as React from "react";
import { PublicPageContainer } from "@/components/layout/containers";
import { AppHeader } from "@/components/layout/header";
import { DesktopSidebar, MobileDrawer } from "@/components/layout/sidebar";

interface AppShellProps {
  children: React.ReactNode;
  headerRight?: React.ReactNode;
}

export function AppShell({ children, headerRight }: AppShellProps) {
  return (
    <div className="flex min-h-screen flex-col bg-light-surface-subtle text-light-on-surface">
      <AppHeader
        sticky
        maxWidthClass="max-w-7xl"
        rightSlot={
          headerRight ?? (
            <span className="text-label-sm uppercase tracking-wider text-light-on-surface-muted">
              Phase 3 Design System
            </span>
          )
        }
      />
      <main className="flex-1 py-wb-xl lg:py-wb-2xl">
        <PublicPageContainer>{children}</PublicPageContainer>
      </main>
    </div>
  );
}

interface DashboardShellProps {
  sidebar: React.ReactNode;
  sidebarFooter?: React.ReactNode;
  headerRight?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Reusable authenticated dashboard layout foundation (256px desktop sidebar,
 * 288px mobile drawer, 80px desktop / 64px mobile header). Role navigation and
 * auth gating will plug into this shell in Phase 4+.
 */
export function DashboardShell({
  sidebar,
  sidebarFooter,
  headerRight,
  children
}: DashboardShellProps) {
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const menuTriggerRef = React.useRef<HTMLButtonElement>(null);

  return (
    <div className="flex min-h-screen bg-light-surface-subtle text-light-on-surface">
      <DesktopSidebar footer={sidebarFooter}>{sidebar}</DesktopSidebar>
      <MobileDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        returnFocusRef={menuTriggerRef}
        footer={sidebarFooter}
      >
        {sidebar}
      </MobileDrawer>
      <div className="flex min-w-0 flex-1 flex-col">
        <AppHeader
          onMenuOpen={() => setDrawerOpen(true)}
          menuTriggerRef={menuTriggerRef}
          rightSlot={headerRight}
        />
        {children}
      </div>
    </div>
  );
}
