"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Database, Lock, LogOut, ShieldAlert } from "lucide-react";
import {
  signInWithGooglePopup,
  signOutFirebase,
} from "@/lib/auth/firebase-client";
import { Button, Card, CardContent } from "@/components/ui";

export interface AuthGateProps {
  forbiddenMessage?: string;
}

export function AuthGate({ forbiddenMessage }: AuthGateProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(
    forbiddenMessage ?? null
  );
  const [isForbidden, setIsForbidden] = useState(Boolean(forbiddenMessage));

  async function handleGoogleSignIn() {
    setLoading(true);
    setErrorMessage(null);
    setIsForbidden(false);

    try {
      const { idToken } = await signInWithGooglePopup();
      const response = await fetch("/api/auth/session", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ idToken }),
      });

      if (!response.ok) {
        let serverMessage =
          response.status === 403
            ? "Access denied: this Google account is not authorized."
            : "Authentication failed. Please try again.";
        try {
          const payload = (await response.json()) as {
            error?: { message?: string };
          };
          if (payload?.error?.message) {
            serverMessage = payload.error.message;
          }
        } catch {
          // Use fallback message
        }

        if (response.status === 403) {
          setIsForbidden(true);
          await signOutFirebase();
        }
        setErrorMessage(serverMessage);
        return;
      }

      router.refresh();
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Google sign-in could not be completed.";
      setErrorMessage(message);
    } finally {
      setLoading(false);
    }
  }

  async function handleSwitchAccount() {
    setSigningOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      await signOutFirebase();
      setErrorMessage(null);
      setIsForbidden(false);
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[var(--bg-main)] px-4 py-10 text-[var(--text-main)]">
      <div className="w-full max-w-md">
        <Card className="shadow-[0_10px_15px_-3px_rgba(0,0,0,0.07)]">
          <CardContent className="flex flex-col items-center p-6 text-center sm:p-8">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#262626] text-white shadow-sm dark:bg-zinc-100 dark:text-zinc-900">
              <Database className="h-6 w-6" aria-hidden="true" />
            </div>

            <h1 className="mt-4 text-xl font-bold tracking-tight text-[var(--text-main)]">
              EasyDB Console
            </h1>
            <p className="mt-1.5 text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed">
              Private backend &amp; storage workspace. Sign in with the
              authorized owner Google account to continue.
            </p>

            {errorMessage ? (
              <div
                role="alert"
                className={`mt-5 flex w-full items-start gap-2.5 rounded-xl border px-3.5 py-3 text-left text-xs sm:text-sm ${
                  isForbidden
                    ? "border-red-200 bg-red-50 text-red-700 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-200"
                    : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200"
                }`}
              >
                {isForbidden ? (
                  <ShieldAlert
                    className="mt-0.5 h-4 w-4 shrink-0 text-red-500 dark:text-red-400"
                    aria-hidden="true"
                  />
                ) : (
                  <AlertTriangle
                    className="mt-0.5 h-4 w-4 shrink-0 text-amber-500 dark:text-amber-400"
                    aria-hidden="true"
                  />
                )}
                <span className="break-words">{errorMessage}</span>
              </div>
            ) : null}

            <div className="mt-6 flex w-full flex-col gap-3">
              <Button
                variant="primary"
                size="lg"
                loading={loading}
                onClick={handleGoogleSignIn}
                className="w-full"
                leftIcon={<Lock className="h-4 w-4" />}
              >
                Sign in with Google
              </Button>

              {isForbidden ? (
                <Button
                  variant="secondary"
                  size="md"
                  loading={signingOut}
                  onClick={handleSwitchAccount}
                  className="w-full"
                  leftIcon={<LogOut className="h-4 w-4" />}
                >
                  Sign out &amp; switch account
                </Button>
              ) : null}
            </div>

            <p className="mt-5 text-xs text-[var(--text-muted)]">
              Protected by single-email owner verification &amp; HttpOnly
              session cookies.
            </p>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
