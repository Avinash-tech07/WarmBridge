import type * as React from "react";
import { cn } from "@/lib/utils";

export function PublicPageContainer({
  children,
  className
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "mx-auto w-full max-w-7xl px-wb-base lg:px-wb-xl",
        className
      )}
    >
      {children}
    </div>
  );
}

export function PublicSection({
  id,
  children,
  className
}: {
  id?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section id={id} className={cn("py-wb-3xl lg:py-wb-4xl", className)}>
      {children}
    </section>
  );
}

const dashboardMaxWidthMap = {
  wide: "max-w-6xl",
  focused: "max-w-5xl",
  narrow: "max-w-4xl"
} as const;

export function DashboardContent({
  children,
  size = "wide",
  className
}: {
  children: React.ReactNode;
  size?: keyof typeof dashboardMaxWidthMap;
  className?: string;
}) {
  return (
    <main
      className={cn(
        "mx-auto flex w-full flex-1 flex-col gap-wb-md p-wb-base lg:gap-wb-xl lg:p-wb-xl",
        dashboardMaxWidthMap[size],
        className
      )}
    >
      {children}
    </main>
  );
}

export function DashboardPanelGrid({
  children,
  className
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("grid gap-wb-lg", className)}>{children}</div>
  );
}

export function MetricCardGrid({
  children,
  density = "default",
  className
}: {
  children: React.ReactNode;
  density?: "default" | "compact";
  className?: string;
}) {
  return (
    <div
      className={cn(
        "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4",
        density === "compact" ? "gap-wb-sm" : "gap-wb-md",
        className
      )}
    >
      {children}
    </div>
  );
}

export function AuthPageContainer({
  children,
  className
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex min-h-screen w-full flex-col items-center justify-center px-wb-base py-wb-xl sm:px-wb-xl lg:px-wb-3xl",
        className
      )}
    >
      {children}
    </div>
  );
}

export function AuthFormColumn({
  children,
  className
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("mx-auto w-full max-w-sm sm:max-w-md", className)}>
      {children}
    </div>
  );
}
