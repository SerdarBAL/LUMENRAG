import type { InputHTMLAttributes } from "react";

import { cn } from "@/lib/cn";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  /** Renders the field in its error state and is announced to screen readers. */
  invalid?: boolean;
}

export function Input({ className, invalid, ...props }: InputProps): React.JSX.Element {
  return (
    <input
      // aria-invalid rather than colour alone: the red border is invisible to a screen
      // reader and to anyone who cannot distinguish it.
      aria-invalid={invalid || undefined}
      className={cn(
        "h-10 w-full rounded-md border bg-surface px-3 text-sm text-ink transition",
        "placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-offset-2",
        "focus:ring-offset-canvas",
        invalid ? "border-danger focus:ring-danger" : "border-border focus:ring-accent",
        className,
      )}
      {...props}
    />
  );
}
