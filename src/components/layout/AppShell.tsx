"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChevronDown,
  Database,
  LogOut,
  Menu,
  Monitor,
  Moon,
  ShieldCheck,
  Sun,
  X,
} from "lucide-react";
import { signOutFirebase } from "@/lib/auth/firebase-client";
import { Button } from "@/components/ui";
import { useTheme, type ThemeMode } from "@/components/layout/ThemeProvider";

export interface AppShellProps {
  ownerEmail: string;
  children: React.ReactNode;
  headerActions?: React.ReactNode;
  breadcrumb?: React.ReactNode;
}

function getInitials(email: string): string {
  const local = email.split("@")[0] ?? "U";
  return local.slice(0, 2).toUpperCase();
}

export function AppShell({
  ownerEmail,
  children,
  headerActions,
  breadcrumb,
}: AppShellProps) {
  const router = useRouter();
  const { mode, setMode } = useTheme();
  const [signingOut, setSigningOut] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (
        accountMenuRef.current &&
        !accountMenuRef.current.contains(event.target as Node)
      ) {
        setAccountMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      await signOutFirebase();
    } finally {
      setSigningOut(false);
      setMobileMenuOpen(false);
      setAccountMenuOpen(false);
      router.refresh();
    }
  }

  const themeOptions: { id: ThemeMode; label: string; icon: React.ReactNode }[] =
    [
      { id: "light", label: "Light", icon: <Sun className="h-3.5 w-3.5" /> },
      { id: "dark", label: "Dark", icon: <Moon className="h-3.5 w-3.5" /> },
      { id: "auto", label: "Auto", icon: <Monitor className="h-3.5 w-3.5" /> },
    ];

  return (
    <div className="min-h-screen overflow-x-hidden bg-[var(--bg-main)] text-[var(--text-main)]">
      <header className="sticky top-0 z-40 border-b border-[var(--border-color)] bg-[var(--bg-main)]/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1220px] items-center justify-between gap-3 px-4 sm:px-10">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              href="/"
              className="inline-flex min-h-[40px] items-center gap-2.5 rounded-xl pr-2 text-[var(--text-main)] transition-colors hover:opacity-80"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#262626] text-white shadow-xs dark:bg-zinc-100 dark:text-zinc-900">
                <Database className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="text-base font-bold tracking-tight">EasyDB</span>
            </Link>

            {breadcrumb ? (
              <div className="hidden min-w-0 items-center gap-2 text-sm text-[var(--text-muted)] sm:flex">
                <span>/</span>
                <div className="truncate">{breadcrumb}</div>
              </div>
            ) : null}
          </div>

          <div className="hidden items-center gap-2.5 md:flex">
            {headerActions}

            <div className="relative" ref={accountMenuRef}>
              <button
                type="button"
                onClick={() => setAccountMenuOpen((prev) => !prev)}
                aria-expanded={accountMenuOpen}
                aria-haspopup="menu"
                className="inline-flex min-h-[38px] cursor-pointer items-center gap-2 rounded-full border border-[var(--border-color)] bg-[var(--bg-card)] py-1 pr-3 pl-1.5 text-xs font-medium text-[var(--text-main)] shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-colors hover:bg-black/[0.02] dark:hover:bg-white/[0.04]"
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#e86c3a] text-[11px] font-semibold text-white">
                  {getInitials(ownerEmail)}
                </span>
                <span className="max-w-[180px] truncate">{ownerEmail}</span>
                <ChevronDown
                  className="h-3.5 w-3.5 text-[var(--text-muted)]"
                  aria-hidden="true"
                />
              </button>

              {accountMenuOpen ? (
                <div
                  role="menu"
                  className="absolute right-0 mt-2 w-64 overflow-hidden rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] shadow-[0_10px_15px_-3px_rgba(0,0,0,0.07)]"
                >
                  <div className="border-b border-[var(--border-color)] px-4 py-3">
                    <p className="text-xs font-semibold text-[var(--text-main)]">
                      Owner Console
                    </p>
                    <p className="truncate text-xs text-[var(--text-muted)]">
                      {ownerEmail}
                    </p>
                    <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#22c55e]" />
                      <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                      <span>Firestore connected</span>
                    </div>
                  </div>

                  <div className="border-b border-[var(--border-color)] px-3 py-2.5">
                    <div
                      role="group"
                      aria-label="Theme mode"
                      className="grid grid-cols-3 gap-1 rounded-xl bg-black/[0.04] p-1 dark:bg-white/[0.05]"
                    >
                      {themeOptions.map((opt) => {
                        const active = mode === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setMode(opt.id)}
                            className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium transition-all ${
                              active
                                ? "bg-[var(--bg-card)] text-[var(--text-main)] shadow-xs"
                                : "text-[var(--text-muted)] hover:text-[var(--text-main)]"
                            }`}
                          >
                            {opt.icon}
                            <span>{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="p-2">
                    <button
                      type="button"
                      role="menuitem"
                      disabled={signingOut}
                      onClick={handleSignOut}
                      className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[var(--text-main)] transition-colors hover:bg-black/[0.04] disabled:opacity-50 dark:hover:bg-white/[0.05]"
                    >
                      <LogOut
                        className="h-4 w-4 text-[var(--text-muted)]"
                        aria-hidden="true"
                      />
                      <span>{signingOut ? "Signing out..." : "Sign out"}</span>
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          <div className="flex items-center gap-2 md:hidden">
            {headerActions}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
              aria-expanded={mobileMenuOpen}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[var(--border-color)] bg-[var(--bg-card)] text-[var(--text-main)] hover:bg-black/[0.03] dark:hover:bg-white/[0.05]"
            >
              {mobileMenuOpen ? (
                <X className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Menu className="h-5 w-5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {mobileMenuOpen ? (
          <div className="border-t border-[var(--border-color)] bg-[var(--bg-card)] px-4 py-4 md:hidden">
            <div className="flex flex-col gap-3">
              {breadcrumb ? (
                <div className="text-xs text-[var(--text-muted)]">
                  {breadcrumb}
                </div>
              ) : null}
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-medium text-[var(--text-main)]">
                  {ownerEmail}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
                  <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                  <span>Firestore</span>
                </span>
              </div>

              <div className="grid grid-cols-3 gap-1 rounded-xl bg-black/[0.04] p-1 dark:bg-white/[0.05]">
                {themeOptions.map((opt) => {
                  const active = mode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setMode(opt.id)}
                      className={`inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg text-xs font-medium transition-all ${
                        active
                          ? "bg-[var(--bg-card)] text-[var(--text-main)] shadow-xs"
                          : "text-[var(--text-muted)]"
                      }`}
                    >
                      {opt.icon}
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>

              <Button
                variant="secondary"
                size="md"
                loading={signingOut}
                onClick={handleSignOut}
                leftIcon={<LogOut className="h-4 w-4" />}
                className="w-full"
              >
                Sign out
              </Button>
            </div>
          </div>
        ) : null}
      </header>

      <main className="mx-auto w-full max-w-[1220px] px-4 pt-4 pb-12 sm:px-10">
        {children}
      </main>
    </div>
  );
}
