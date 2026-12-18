import * as React from "react";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { ICON_SIZES } from "@/components/shared/icon";
import { buttonVariants } from "@/components/ui/button";

export function EmptyState({
  icon: Icon,
  title,
  description,
  actionLabel,
  actionHref
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  actionLabel?: string;
  actionHref?: string;
}) {
  return (
    <div className="flex flex-col items-center gap-wb-sm py-wb-lg text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-light-surface-subtle text-light-on-surface-muted">
        <Icon size={ICON_SIZES.header} aria-hidden="true" />
      </div>
      <h3 className="font-heading text-title-md text-light-on-surface">
        {title}
      </h3>
      <p className="max-w-md text-body-sm text-light-on-surface-muted">
        {description}
      </p>
      {actionLabel && actionHref ? (
        <div className="pt-wb-xs">
          <Link
            href={actionHref}
            className={buttonVariants({ variant: "default", size: "action" })}
          >
            {actionLabel}
          </Link>
        </div>
      ) : null}
    </div>
  );
}
