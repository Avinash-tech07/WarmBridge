import type { LucideIcon } from "lucide-react";
import { Card } from "@/components/ui/card";
import { ICON_SIZES } from "@/components/shared/icon";
import { cn } from "@/lib/utils";

type MetricTone = "primary" | "info" | "amber" | "urgent" | "berry" | "success";

const toneStyles: Record<MetricTone, string> = {
  primary: "bg-primary-tint text-primary-blue",
  info: "bg-bright-blue-tint text-on-bright-blue-tint",
  amber: "bg-amber-tint text-on-amber-tint",
  urgent: "bg-raspberry-tint text-raspberry-pink",
  berry: "bg-berry-tint text-deep-berry",
  success: "bg-success-tint text-success"
};

interface MetricCardProps {
  label: string;
  value: string | number;
  hint?: string;
  icon?: LucideIcon;
  tone?: MetricTone;
  className?: string;
}

export function MetricCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = "primary",
  className
}: MetricCardProps) {
  return (
    <Card padding="compact" className={cn("flex flex-col gap-wb-sm", className)}>
      <div className="flex items-start justify-between gap-wb-md">
        <span className="text-label-md text-light-on-surface-muted">
          {label}
        </span>
        {Icon ? (
          <span
            className={cn(
              "inline-flex size-8 shrink-0 items-center justify-center rounded-md",
              toneStyles[tone]
            )}
          >
            <Icon size={ICON_SIZES.ui} strokeWidth={2} aria-hidden="true" />
          </span>
        ) : null}
      </div>
      <p className="text-headline-md text-light-on-surface text-numeric">
        {value}
      </p>
      {hint ? (
        <p className="text-body-sm text-light-on-surface-muted">{hint}</p>
      ) : null}
    </Card>
  );
}
