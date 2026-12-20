"use client";
import {NotificationBell} from "@/components/live/realtime";

import type * as React from "react";
import Link from "next/link";
import { Menu, ShieldCheck } from "lucide-react";
import { useOptionalAuthSession } from "@/components/auth/auth-session-provider";
import { Button } from "@/components/ui/button";
import { ICON_SIZES } from "@/components/shared/icon";
import { UserAvatar } from "@/components/shared/user-avatar";
import { cn } from "@/lib/utils";

interface AppHeaderProps {
  rightSlot?: React.ReactNode;
  onMenuOpen?: () => void;
  menuTriggerRef?: React.RefObject<HTMLButtonElement | null>;
  sticky?: boolean;
  maxWidthClass?: string;
  className?: string;
}

export function AppHeader({
  rightSlot,
  onMenuOpen,
  menuTriggerRef,
  sticky = false,
  maxWidthClass,
  className
}: AppHeaderProps) {
  const sharedAuth = useOptionalAuthSession();
  const authState = sharedAuth?.state;
  const authenticatedUser =
    authState?.status === "authenticated" ? authState.user : null;
  const authenticatedAvatarUrl =
    authState?.status === "authenticated" ? authState.avatarUrl : null;

  return (
    <header
      className={cn(
        "h-16 border-b border-light-border bg-light-surface lg:h-20",
        sticky && "sticky top-0 z-40",
        className
      )}
    >
      <div
        className={cn(
          "mx-auto flex h-full w-full items-center justify-between gap-wb-md px-wb-base lg:px-wb-xl",
          maxWidthClass
        )}
      >
        <div className="flex items-center gap-wb-md">
          {onMenuOpen ? (
            <Button
              ref={menuTriggerRef}
              type="button"
              variant="outline"
              size="icon"
              onClick={onMenuOpen}
              aria-label="Open navigation menu"
              className="lg:hidden"
            >
              <Menu size={ICON_SIZES.header} strokeWidth={2} aria-hidden="true" />
            </Button>
          ) : null}
          <div className="flex items-center gap-wb-sm">
            <span className="inline-flex size-9 items-center justify-center rounded-btn bg-primary-blue text-on-primary-blue">
              <ShieldCheck
                size={ICON_SIZES.header}
                strokeWidth={2}
                aria-hidden="true"
              />
            </span>
            <span className="text-title-lg text-light-on-surface">
              WarmBridge
            </span>
          </div>
        </div>
        <div className="flex items-center gap-wb-md">
          {rightSlot}
          <NotificationBell/>
          {authenticatedUser ? (
            <Link
              href="/profile"
              className="flex items-center gap-wb-sm rounded-btn border border-light-border bg-light-surface px-wb-sm py-wb-xs text-label-sm text-light-on-surface transition-colors duration-150 ease-out hover:border-primary-blue hover:bg-primary-tint/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bright-blue"
            >
              <UserAvatar
                size="sm"
                name={authenticatedUser.name}
                email={authenticatedUser.email}
                avatarUrl={authenticatedAvatarUrl}
              />
              <span className="hidden max-w-[140px] truncate sm:inline">
                {authenticatedUser.name}
              </span>
            </Link>
          ) : null}
        </div>
      </div>
    </header>
  );
}
