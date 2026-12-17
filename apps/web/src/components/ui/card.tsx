import type * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const cardVariants = cva(
  "rounded-lg border border-light-border bg-light-surface text-light-on-surface",
  {
    variants: {
      elevation: {
        default: "shadow-card",
        elevated: "shadow-elevated",
        flat: "shadow-none"
      },
      padding: {
        none: "p-0",
        standard: "p-wb-base lg:p-wb-lg",
        feature: "p-wb-base lg:p-wb-xl",
        compact: "p-wb-base"
      },
      spacing: {
        none: "",
        tight: "flex flex-col gap-wb-md",
        relaxed: "flex flex-col gap-wb-lg"
      }
    },
    defaultVariants: {
      elevation: "default",
      padding: "none",
      spacing: "none"
    }
  }
);

export interface CardProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof cardVariants> {}

export function Card({
  className,
  elevation,
  padding,
  spacing,
  ...props
}: CardProps) {
  return (
    <div
      data-slot="card"
      className={cn(cardVariants({ elevation, padding, spacing, className }))}
      {...props}
    />
  );
}

export function CardHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="card-header"
      className={cn("flex flex-col gap-wb-xs p-wb-base lg:p-wb-lg", className)}
      {...props}
    />
  );
}

export function CardTitle({
  className,
  ...props
}: React.HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h2
      data-slot="card-title"
      className={cn("text-title-lg text-light-on-surface", className)}
      {...props}
    />
  );
}

export function CardDescription({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p
      data-slot="card-description"
      className={cn("text-body-sm text-light-on-surface-muted", className)}
      {...props}
    />
  );
}

export function CardContent({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="card-content"
      className={cn("px-wb-base pb-wb-base lg:px-wb-lg lg:pb-wb-lg", className)}
      {...props}
    />
  );
}
