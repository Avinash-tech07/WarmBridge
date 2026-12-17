import type * as React from "react";
import { Menu, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ICON_SIZES } from "@/components/shared/icon";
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
        {rightSlot ? (
          <div className="flex items-center gap-wb-md">{rightSlot}</div>
        ) : null}
      </div>
    </header>
  );
}
