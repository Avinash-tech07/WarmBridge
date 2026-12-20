"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

function computeInitials(name?: string | null, email?: string | null): string {
  const cleaned = name?.trim();
  if (cleaned) {
    const parts = cleaned.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
    }
    return cleaned.slice(0, 2).toUpperCase();
  }
  const local = email?.trim().split("@")[0];
  return local ? local.slice(0, 2).toUpperCase() : "WB";
}

export function UserAvatar({
  name,
  email,
  avatarUrl,
  size = "md",
  className
}: {
  name?: string | null;
  email?: string | null;
  avatarUrl?: string | null;
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
}) {
  const [failedSrc, setFailedSrc] = React.useState<string | null>(null);
  const showImage = Boolean(avatarUrl) && avatarUrl !== failedSrc;
  const initials = computeInitials(name, email);

  const sizeClass =
    size === "sm"
      ? "h-8 w-8 text-label-sm"
      : size === "md"
        ? "h-10 w-10 text-label-md"
        : size === "lg"
          ? "h-16 w-16 text-title-lg"
          : "h-20 w-20 text-headline-md";

  return (
    <div
      className={cn(
        "relative flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary-blue font-heading text-on-primary-blue",
        sizeClass,
        className
      )}
    >
      {showImage ? (
        // Short-lived private S3 presigned GET URLs cannot use Next.js remote domain optimization.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={avatarUrl!}
          alt={`${name?.trim() || "User"} profile avatar`}
          onError={() => setFailedSrc(avatarUrl ?? null)}
          className="h-full w-full object-cover"
        />
      ) : (
        <span aria-hidden="true">{initials}</span>
      )}
    </div>
  );
}
