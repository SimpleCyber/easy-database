import React from "react";

export interface StatCardProps {
  label: string;
  value: string | number;
  sublabel?: string;
  icon?: React.ReactNode;
  accent?: "emerald" | "sky" | "violet" | "amber" | "zinc";
  className?: string;
}

const accentClasses: Record<NonNullable<StatCardProps["accent"]>, string> = {
  emerald:
    "bg-emerald-50 text-emerald-600 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/20",
  sky: "bg-[#e6f3fe] text-sky-600 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/20",
  violet:
    "bg-violet-50 text-violet-600 border-violet-200 dark:bg-violet-500/10 dark:text-violet-300 dark:border-violet-500/20",
  amber:
    "bg-[#fce4dc] text-[#e86c3a] border-orange-200 dark:bg-orange-500/15 dark:text-orange-300 dark:border-orange-500/20",
  zinc: "bg-black/[0.04] text-[var(--text-muted)] border-[var(--border-color)] dark:bg-white/[0.05]",
};

export function StatCard({
  label,
  value,
  sublabel,
  icon,
  accent = "emerald",
  className = "",
}: StatCardProps) {
  return (
    <div
      className={`rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] p-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)] sm:p-5 ${className}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-xs font-medium text-[var(--text-muted)]">
            {label}
          </p>
          <p className="mt-1.5 truncate text-2xl font-bold tracking-tight tabular-nums text-[var(--text-main)]">
            {value}
          </p>
          {sublabel ? (
            <p className="mt-1 truncate text-xs tabular-nums text-[var(--text-muted)]">
              {sublabel}
            </p>
          ) : null}
        </div>
        {icon ? (
          <div
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${accentClasses[accent]}`}
            aria-hidden="true"
          >
            {icon}
          </div>
        ) : null}
      </div>
    </div>
  );
}
