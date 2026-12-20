"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeftRight, LogOut, UserCircle } from "lucide-react";
import { ICON_SIZES } from "@/components/shared/icon";
import { Button } from "@/components/ui/button";
import { clearSession } from "@/lib/session";
import { cn } from "@/lib/utils";

export function SidebarFooterActions({
  activeProfile = false
}: {
  activeProfile?: boolean;
}) {
  const router = useRouter();
  return (
    <div className="flex flex-col gap-wb-xs">
      <Link
        href="/profile"
        className={cn(
          "flex items-center gap-wb-md rounded-btn px-wb-md py-wb-sm text-label-md transition-colors duration-150 ease-out",
          activeProfile
            ? "bg-primary-blue text-on-primary-blue"
            : "text-light-on-surface-muted hover:bg-light-surface-subtle hover:text-primary-blue"
        )}
      >
        <UserCircle size={ICON_SIZES.ui} aria-hidden="true" />
        <span>My Profile</span>
      </Link>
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
