"use client";

import * as React from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ICON_SIZES } from "@/components/shared/icon";
import { cn } from "@/lib/utils";

interface DesktopSidebarProps {
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}

export function DesktopSidebar({
  children,
  footer,
  className
}: DesktopSidebarProps) {
  return (
    <aside
      aria-label="Primary navigation"
      className={cn(
        "hidden min-h-screen flex-col justify-between border-r border-light-border bg-light-surface p-wb-lg lg:flex lg:w-64 lg:shrink-0",
        className
      )}
    >
      <div className="flex flex-col gap-wb-md">{children}</div>
      {footer ? (
        <div className="border-t border-light-border pt-wb-base">{footer}</div>
      ) : null}
    </aside>
  );
}

interface MobileDrawerProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  returnFocusRef?: React.RefObject<HTMLButtonElement | null>;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export function MobileDrawer({
  open,
  onClose,
  title = "Navigation",
  returnFocusRef,
  children,
  footer
}: MobileDrawerProps) {
  const closeButtonRef = React.useRef<HTMLButtonElement>(null);
  const wasOpenRef = React.useRef(false);

  React.useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      closeButtonRef.current?.focus();
    } else if (wasOpenRef.current) {
      wasOpenRef.current = false;
      returnFocusRef?.current?.focus();
    }
  }, [open, returnFocusRef]);

  React.useEffect(() => {
    if (!open) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex lg:hidden">
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 bg-light-on-surface/50 transition-opacity duration-150 ease-out"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col justify-between border-r border-light-border bg-light-surface p-wb-lg shadow-elevated"
      >
        <div className="flex flex-col gap-wb-lg">
          <div className="flex items-center justify-between gap-wb-md">
            <span className="text-title-md text-light-on-surface">{title}</span>
            <Button
              ref={closeButtonRef}
              type="button"
              variant="outline"
              size="icon"
              onClick={onClose}
              aria-label="Close navigation menu"
            >
              <X size={ICON_SIZES.header} strokeWidth={2} aria-hidden="true" />
            </Button>
          </div>
          <div className="flex flex-col gap-wb-sm">{children}</div>
        </div>
        {footer ? (
          <div className="border-t border-light-border pt-wb-base">{footer}</div>
        ) : null}
      </aside>
    </div>
  );
}
