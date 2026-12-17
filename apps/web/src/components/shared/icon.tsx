import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Approved WarmBridge Lucide icon dimensions (strokeWidth: 2, rounded caps/joins).
 */
export const ICON_SIZES = {
  badge: 14,
  ui: 16,
  header: 20,
  feature: 24,
  empty: 32
} as const;

export type IconSizeKey = keyof typeof ICON_SIZES;

interface WarmBridgeIconProps {
  icon: LucideIcon;
  size?: IconSizeKey;
  className?: string;
  decorative?: boolean;
  label?: string;
}

export function WarmBridgeIcon({
  icon: Icon,
  size = "ui",
  className,
  decorative = true,
  label
}: WarmBridgeIconProps) {
  const px = ICON_SIZES[size];
  return (
    <Icon
      size={px}
      strokeWidth={2}
      className={cn("shrink-0", className)}
      aria-hidden={decorative ? true : undefined}
      aria-label={!decorative ? label : undefined}
    />
  );
}
