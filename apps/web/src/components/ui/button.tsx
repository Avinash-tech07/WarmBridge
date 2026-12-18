import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

/**
 * WarmBridge Button variants and padding-derived sizes matching Google Stitch references.
 * Never enforces a universal fixed height across button variants.
 */
const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-wb-sm whitespace-nowrap border border-transparent transition-[transform,opacity,background-color,border-color,color] duration-150 ease-out outline-none select-none focus-visible:border-bright-blue focus-visible:ring-2 focus-visible:ring-bright-blue/30 active:translate-y-px disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "bg-primary-blue text-on-primary-blue hover:bg-primary-blue/90",
        secondary:
          "bg-warm-amber text-on-warm-amber hover:bg-warm-amber/90",
        outline:
          "border-light-border bg-light-surface text-light-on-surface hover:bg-light-surface-subtle hover:border-light-border-strong",
        ghost:
          "bg-transparent text-light-on-surface hover:bg-light-surface-subtle",
        destructive:
          "bg-raspberry-pink text-on-raspberry-pink hover:bg-raspberry-pink/90",
        "destructive-outline":
          "border-raspberry-pink bg-light-surface text-raspberry-pink hover:bg-raspberry-tint",
        berry:
          "bg-deep-berry text-on-deep-berry hover:bg-deep-berry/90",
        bright:
          "bg-bright-blue text-on-bright-blue hover:bg-bright-blue/90",
        link: "border-transparent bg-transparent text-primary-blue underline-offset-4 hover:underline"
      },
      size: {
        default: "rounded-btn px-wb-lg py-wb-md text-label-lg",
        hero: "rounded-btn px-wb-xl py-wb-base text-label-lg",
        action: "rounded-btn px-wb-lg py-wb-sm text-label-md",
        "action-sm": "rounded-btn px-wb-md py-wb-sm text-label-md",
        compact: "rounded-btn px-wb-md py-wb-xs text-label-sm",
        "compact-tight": "rounded-btn px-wb-sm py-wb-xs text-label-sm",
        icon: "size-11 rounded-default"
      }
    },
    defaultVariants: {
      variant: "default",
      size: "default"
    }
  }
);

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
