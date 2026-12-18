"use client";

import * as React from "react";
import { Eye, EyeOff, Search } from "lucide-react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const inputVariants = cva(
  "w-full rounded-default border border-light-border bg-light-surface text-light-on-surface placeholder:text-light-on-surface-muted/70 transition-colors duration-150 ease-out outline-none focus-visible:border-bright-blue focus-visible:ring-2 focus-visible:ring-bright-blue/25 disabled:cursor-not-allowed disabled:bg-light-surface-subtle disabled:opacity-60 aria-invalid:border-raspberry-pink aria-invalid:focus-visible:ring-raspberry-pink/25",
  {
    variants: {
      variant: {
        default: "px-wb-base py-wb-md text-body-md",
        password: "pl-wb-base pr-12 py-wb-md text-body-md",
        search: "pl-9 pr-wb-md py-wb-sm text-body-sm"
      }
    },
    defaultVariants: {
      variant: "default"
    }
  }
);

export interface InputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "size">,
    VariantProps<typeof inputVariants> {}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, variant = "default", type = "text", ...props }, ref) => {
    return (
      <input
        ref={ref}
        type={type}
        data-slot="input"
        className={cn(inputVariants({ variant, className }))}
        {...props}
      />
    );
  }
);
Input.displayName = "Input";

export const PasswordInput = React.forwardRef<
  HTMLInputElement,
  Omit<InputProps, "type" | "variant">
>(({ className, ...props }, ref) => {
  const [visible, setVisible] = React.useState(false);

  return (
    <div className="relative w-full">
      <Input
        ref={ref}
        type={visible ? "text" : "password"}
        variant="password"
        className={className}
        {...props}
      />
      <button
        type="button"
        onClick={() => setVisible((prev) => !prev)}
        aria-label={visible ? "Hide password" : "Show password"}
        className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex size-10 items-center justify-center rounded-default text-light-on-surface-muted transition-colors duration-150 ease-out hover:text-light-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bright-blue"
      >
        {visible ? (
          <EyeOff className="size-4" strokeWidth={2} aria-hidden="true" />
        ) : (
          <Eye className="size-4" strokeWidth={2} aria-hidden="true" />
        )}
      </button>
    </div>
  );
});
PasswordInput.displayName = "PasswordInput";

export const SearchInput = React.forwardRef<
  HTMLInputElement,
  Omit<InputProps, "type" | "variant">
>(({ className, ...props }, ref) => {
  return (
    <div className="relative w-full">
      <Search
        className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-light-on-surface-muted"
        strokeWidth={2}
        aria-hidden="true"
      />
      <Input
        ref={ref}
        type="search"
        variant="search"
        className={className}
        {...props}
      />
    </div>
  );
});
SearchInput.displayName = "SearchInput";

export function FormField({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("flex flex-col gap-wb-xs", className)} {...props} />
  );
}

export function FormLabel({
  className,
  ...props
}: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return (
    <label
      className={cn("block text-label-md text-light-on-surface", className)}
      {...props}
    />
  );
}

export function FieldError({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) {
  if (!children) return null;
  return (
    <p
      role="alert"
      className={cn("text-body-sm text-raspberry-pink", className)}
      {...props}
    >
      {children}
    </p>
  );
}

export const FormError = FieldError;
