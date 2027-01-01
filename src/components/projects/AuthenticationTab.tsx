"use client";

import React, { useState, useSyncExternalStore } from "react";
import {
  KeyRound,
  Mail,
  RefreshCw,
  Search,
  Trash2,
  UserCheck,
  Users,
} from "lucide-react";
import type { PublicApiKey, PublicProjectUser } from "@/lib/types";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  CodeBlock,
  EmptyState,
  Input,
} from "@/components/ui";

export interface AuthenticationTabProps {
  projectId: string;
  apiKeys: PublicApiKey[];
  initialUsers: PublicProjectUser[];
  onUsersMutated?: () => void;
}

const subscribeNoop = () => () => {};
const getClientOrigin = () =>
  typeof window !== "undefined" && window.location?.origin
    ? window.location.origin
    : "https://your-easydb-host.com";
const getServerOrigin = () => "https://your-easydb-host.com";

export function AuthenticationTab({
  projectId,
  apiKeys,
  initialUsers,
  onUsersMutated,
}: AuthenticationTabProps) {
  const origin = useSyncExternalStore(
    subscribeNoop,
    getClientOrigin,
    getServerOrigin
  );
  const [users, setUsers] = useState<PublicProjectUser[]>(initialUsers);
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const basePath = `${origin}/api/v1/projects/${projectId}`;
  const firstWebKey = apiKeys.find(
    (k) => k.scope === "web" && k.status === "active"
  );
  const webKeyPlaceholder = firstWebKey
    ? `${firstWebKey.prefix}...${firstWebKey.last4}`
    : "ed_web_YOUR_WEB_API_KEY";

  const filteredUsers = users.filter((u) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      u.email.toLowerCase().includes(q) ||
      u.id.toLowerCase().includes(q) ||
      (u.displayName ?? "").toLowerCase().includes(q)
    );
  });

  async function refreshUsers() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/projects/${projectId}/users`, {
        cache: "no-store",
      });
      const payload = (await res.json()) as {
        users?: PublicProjectUser[];
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(payload?.error?.message ?? "Failed to load users.");
        return;
      }
      setUsers(payload.users ?? []);
    } catch {
      setError("Network error while loading users.");
    } finally {
      setLoading(false);
    }
  }

  async function handleDeleteUser(userId: string) {
    setDeletingId(userId);
    setError(null);
    try {
      const res = await fetch(
        `/api/admin/projects/${projectId}/users/${encodeURIComponent(userId)}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        const payload = (await res.json()) as {
          error?: { message?: string };
        };
        setError(payload?.error?.message ?? "Failed to delete user.");
        return;
      }
      setUsers((prev) => prev.filter((u) => u.id !== userId));
      onUsersMutated?.();
    } catch {
      setError("Network error while deleting user.");
    } finally {
      setDeletingId(null);
    }
  }

  const emailPasswordSnippet = `// 1. Email & Password Sign Up / Sign In
const API_KEY = "${webKeyPlaceholder}";

// Sign Up
const signupRes = await fetch("${basePath}/auth/signup", {
  method: "POST",
  headers: { "Content-Type": "application/json", "X-API-Key": API_KEY },
  body: JSON.stringify({
    email: "user@example.com",
    password: "strongPassword123",
    displayName: "Jane Doe",
  }),
});
const { user, token } = await signupRes.json();

// Sign In
const loginRes = await fetch("${basePath}/auth/login", {
  method: "POST",
  headers: { "Content-Type": "application/json", "X-API-Key": API_KEY },
  body: JSON.stringify({
    email: "user@example.com",
    password: "strongPassword123",
  }),
});
const session = await loginRes.json();
// Store session.token and send Authorization: Bearer <token>`;

  const googleAuthSnippet = `// 2. Google / Gmail Authentication
// Pass the Google ID token (from Firebase Google Sign-In or Google Identity Services)
const res = await fetch("${basePath}/auth/google", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-API-Key": "${webKeyPlaceholder}",
  },
  body: JSON.stringify({ idToken: googleIdToken }),
});
const { user, token } = await res.json();

// 3. Verify Current Logged-in User (GET /auth/me)
const meRes = await fetch("${basePath}/auth/me", {
  headers: {
    "X-API-Key": "${webKeyPlaceholder}",
    "Authorization": \`Bearer \${token}\`,
  },
});
const { user: currentUser } = await meRes.json();`;

  return (
    <div className="space-y-6">
      {error ? (
        <div
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-200 sm:text-sm"
        >
          {error}
        </div>
      ) : null}

      {/* Firebase-style Authenticated Users Table */}
      <Card className="overflow-hidden">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Users className="h-4 w-4 text-[#e86c3a]" aria-hidden="true" />
              <span>Authenticated users</span>
            </CardTitle>
            <CardDescription>
              Users registered via Email/Password or Google Sign-In for this
              project, stored under{" "}
              <code className="font-mono text-xs text-[var(--text-main)]">
                app/meta/projects/{projectId}/users
              </code>
              .
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-56">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <Input
                aria-label="Search users"
                placeholder="Search by email or UID..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-8"
              />
            </div>
            <Button
              variant="secondary"
              size="sm"
              loading={loading}
              onClick={() => void refreshUsers()}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            >
              Refresh
            </Button>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {filteredUsers.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<UserCheck className="h-5 w-5" />}
                title={
                  users.length === 0
                    ? "No authenticated users yet"
                    : "No matching users"
                }
                description={
                  users.length === 0
                    ? "Use the Email/Password or Google Sign-In endpoints below from your website or mobile app to register users."
                    : "Try clearing your search filter."
                }
              />
            </div>
          ) : (
            <div className="max-h-[420px] overflow-auto">
              <table className="w-full min-w-[720px] text-left text-xs sm:text-sm">
                <thead className="sticky top-0 z-10 border-b border-[var(--border-color)] bg-[var(--bg-card)] text-[11px] font-medium text-[var(--text-muted)]">
                  <tr>
                    <th className="px-4 py-3">Identifier</th>
                    <th className="px-4 py-3">Provider</th>
                    <th className="px-4 py-3">Created</th>
                    <th className="px-4 py-3">Signed in</th>
                    <th className="px-4 py-3">User UID</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-color)]">
                  {filteredUsers.map((user) => (
                    <tr
                      key={user.id}
                      className="hover:bg-black/[0.015] dark:hover:bg-white/[0.02]"
                    >
                      <td className="px-4 py-3">
                        <div className="font-medium text-[var(--text-main)]">
                          {user.email}
                        </div>
                        {user.displayName ? (
                          <div className="text-xs text-[var(--text-muted)]">
                            {user.displayName}
                          </div>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">
                        <Badge
                          variant={
                            user.provider === "google" ? "info" : "default"
                          }
                        >
                          {user.provider === "google" ? (
                            <span>Google</span>
                          ) : (
                            <span className="inline-flex items-center gap-1">
                              <Mail className="h-3 w-3" aria-hidden="true" />
                              Email/Password
                            </span>
                          )}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 tabular-nums text-[var(--text-muted)]">
                        {new Date(user.createdAt).toLocaleDateString()}
                      </td>
                      <td className="px-4 py-3 tabular-nums text-[var(--text-muted)]">
                        {new Date(user.lastLoginAt).toLocaleString()}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-[var(--text-muted)]">
                        {user.id}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          loading={deletingId === user.id}
                          onClick={() => void handleDeleteUser(user.id)}
                          aria-label={`Delete user ${user.email}`}
                          className="text-[var(--text-muted)] hover:text-red-600 dark:hover:text-red-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Authentication Integration Snippets */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-main)]">
            <KeyRound className="h-4 w-4 text-[#e86c3a]" aria-hidden="true" />
            <span>Email &amp; Password Auth</span>
          </div>
          <CodeBlock
            title="POST /auth/signup & /auth/login"
            language="ts"
            code={emailPasswordSnippet}
            maxHeightClass="max-h-96"
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-main)]">
            <UserCheck className="h-4 w-4 text-sky-500" aria-hidden="true" />
            <span>Google / Gmail Auth &amp; Session Verify</span>
          </div>
          <CodeBlock
            title="POST /auth/google & GET /auth/me"
            language="ts"
            code={googleAuthSnippet}
            maxHeightClass="max-h-96"
          />
        </div>
      </div>
    </div>
  );
}
