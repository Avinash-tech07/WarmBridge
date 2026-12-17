import type { LucideIcon } from "lucide-react";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { ICON_SIZES } from "@/components/shared/icon";

export type StatusTone = NonNullable<BadgeProps["variant"]>;

interface StatusPillProps {
  label: string;
  tone?: StatusTone;
  icon?: LucideIcon;
  className?: string;
}

export function StatusPill({
  label,
  tone = "primary",
  icon: Icon,
  className
}: StatusPillProps) {
  return (
    <Badge variant={tone} className={className}>
      {Icon ? (
        <Icon size={ICON_SIZES.badge} strokeWidth={2} aria-hidden="true" />
      ) : null}
      <span>{label}</span>
    </Badge>
  );
}
