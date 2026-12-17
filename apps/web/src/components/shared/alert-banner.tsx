import type * as React from "react";
import type { LucideIcon } from "lucide-react";
import { cva, type VariantProps } from "class-variance-authority";
import { ICON_SIZES } from "@/components/shared/icon";
import { cn } from "@/lib/utils";

const alertVariants = cva(
  "flex items-start gap-wb-md rounded-md border p-wb-base text-body-sm",
  {
    variants: {
      tone: {
        info: "border-primary-blue/20 bg-primary-tint text-on-primary-tint",
        warning: "border-warm-amber/40 bg-amber-tint text-on-amber-tint",
        error:
          "border-raspberry-pink/25 bg-raspberry-tint text-on-raspberry-tint",
        success: "border-success/25 bg-success-tint text-on-success-tint",
        berry: "border-deep-berry/25 bg-berry-tint text-on-berry-tint"
      }
    },
    defaultVariants: {
      tone: "info"
    }
  }
);

export interface AlertBannerProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof alertVariants> {
  icon?: LucideIcon;
  title?: string;
}

export function AlertBanner({
  tone = "info",
  icon: Icon,
  title,
  children,
  className,
  ...props
}: AlertBannerProps) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn(alertVariants({ tone, className }))}
      {...props}
    >
      {Icon ? (
        <Icon
          size={ICON_SIZES.ui}
          strokeWidth={2}
          className="mt-0.5 shrink-0"
          aria-hidden="true"
        />
      ) : null}
      <div className="min-w-0 flex-1 space-y-wb-xs">
        {title ? <p className="text-label-md">{title}</p> : null}
        <div className="text-body-sm">{children}</div>
      </div>
    </div>
  );
}
