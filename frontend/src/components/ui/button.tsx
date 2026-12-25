import type { ComponentProps } from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { twMerge } from "tailwind-merge";
const variants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-xl font-medium transition-colors disabled:opacity-50",
  {
    variants: {
      variant: {
        default: "primary px-4 h-11",
        ghost: "ghost p-2",
        outline: "outline-btn px-3 h-10",
      },
    },
    defaultVariants: { variant: "default" },
  },
);
export function Button({
  asChild,
  variant,
  className,
  ...props
}: ComponentProps<"button"> &
  VariantProps<typeof variants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : "button";
  return (
    <Comp
      data-slot="button"
      className={twMerge(variants({ variant }), className)}
      {...props}
    />
  );
}
