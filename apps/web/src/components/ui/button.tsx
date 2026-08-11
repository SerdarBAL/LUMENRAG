import type { ButtonHTMLAttributes } from "react";

import { cn } from "@/lib/cn";

/**
 * The one button.
 *
 * Defined here rather than as a class string repeated per page, so that the focus ring,
 * the disabled state and the press feedback are consistent everywhere — those are exactly
 * the details that get forgotten when each page styles its own.
 */
type Variant = "primary" | "secondary" | "ghost";
type Size = "sm" | "md";

const VARIANTS: Record<Variant, string> = {
  primary: "bg-accent text-accent-ink hover:brightness-110 active:brightness-95",
  secondary: "border border-border bg-surface text-ink hover:bg-canvas",
  ghost: "text-muted hover:bg-surface hover:text-ink",
};

const SIZES: Record<Size, string> = {
  sm: "h-8 px-3 text-sm",
  md: "h-10 px-4 text-sm",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
}

export function Button({
  variant = "primary",
  size = "md",
  className,
  ...props
}: ButtonProps): React.JSX.Element {
  return (
    <button
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-md font-medium transition",
        "focus-visible:ring-accent focus-visible:ring-2 focus-visible:ring-offset-2",
        "focus-visible:ring-offset-canvas focus-visible:outline-none",
        "disabled:pointer-events-none disabled:opacity-50",
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...props}
    />
  );
}
