"use client";

import React from "react";
import { Loader2 } from "lucide-react";

export type ButtonVariant = "primary" | "secondary" | "danger" | "ghost";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  leftIcon?: React.ReactNode;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    "bg-[#e86c3a] hover:bg-[#d85c2b] text-white font-semibold border border-[#e86c3a] shadow-sm focus-visible:ring-[#e86c3a]",
  secondary:
    "bg-[var(--bg-card)] text-[var(--text-main)] hover:bg-black/[0.03] dark:hover:bg-white/[0.04] border border-[var(--border-color)] shadow-[0_1px_2px_rgba(0,0,0,0.04)] focus-visible:ring-zinc-400",
  danger:
    "bg-red-50 text-red-600 hover:bg-red-100 focus-visible:ring-red-400 border border-red-200 dark:bg-red-500/15 dark:text-red-300 dark:hover:bg-red-500/25 dark:border-red-500/30",
  ghost:
    "bg-transparent text-[var(--text-muted)] hover:bg-black/[0.04] hover:text-[var(--text-main)] dark:hover:bg-white/[0.05] focus-visible:ring-zinc-400 border border-transparent",
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: "min-h-[36px] px-3.5 py-1.5 text-xs rounded-xl gap-1.5",
  md: "min-h-[40px] px-4 py-2 text-xs sm:text-sm rounded-xl gap-2",
  lg: "min-h-[44px] px-5 py-2.5 text-sm rounded-xl gap-2",
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  function Button(
    {
      variant = "primary",
      size = "md",
      loading = false,
      disabled,
      leftIcon,
      children,
      className = "",
      type = "button",
      ...props
    },
    ref
  ) {
    const isDisabled = Boolean(disabled || loading);

    return (
      <button
        ref={ref}
        type={type}
        disabled={isDisabled}
        aria-busy={loading || undefined}
        className={`inline-flex cursor-pointer items-center justify-center font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-main)] disabled:cursor-not-allowed disabled:opacity-50 ${variantClasses[variant]} ${sizeClasses[size]} ${className}`}
        {...props}
      >
        {loading ? (
          <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
        ) : leftIcon ? (
          <span className="shrink-0" aria-hidden="true">
            {leftIcon}
          </span>
        ) : null}
        <span>{children}</span>
      </button>
    );
  }
);
