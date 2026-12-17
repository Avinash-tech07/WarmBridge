import type * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-wb-xs rounded-full px-wb-md py-wb-xs text-label-sm",
  {
    variants: {
      variant: {
        primary: "bg-primary-tint text-on-primary-tint",
        info: "bg-bright-blue-tint text-on-bright-blue-tint",
        amber: "bg-amber-tint text-on-amber-tint",
        urgent: "bg-raspberry-tint text-on-raspberry-tint",
        berry: "bg-berry-tint text-on-berry-tint",
        success: "bg-success-tint text-on-success-tint",
        neutral:
          "border border-light-border bg-light-surface-subtle text-light-on-surface-muted"
      }
    },
    defaultVariants: {
      variant: "primary"
    }
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}
