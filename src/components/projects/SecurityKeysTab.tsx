"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  Copy,
  Globe,
  KeyRound,
  Plus,
  ShieldAlert,
  Smartphone,
  Trash2,
} from "lucide-react";
import type { ApiKeyScope, ProjectRecord, PublicApiKey } from "@/lib/types";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Modal,
  Textarea,
} from "@/components/ui";

export interface SecurityKeysTabProps {
  project: ProjectRecord;
  apiKeys: PublicApiKey[];
  onProjectUpdated: (project: ProjectRecord) => void;
  onApiKeysUpdated: (keys: PublicApiKey[]) => void;
}

function parseList(raw: string): string[] {
  return raw
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function SecurityKeysTab({
  project,
  apiKeys,
  onProjectUpdated,
  onApiKeysUpdated,
}: SecurityKeysTabProps) {
  const router = useRouter();

  // Web security state
  const [webEnabled, setWebEnabled] = useState(project.security.web.enabled);
  const [enforceOrigin, setEnforceOrigin] = useState(
    project.security.web.enforceOrigin
  );
  const [allowedOriginsText, setAllowedOriginsText] = useState(
    project.security.web.allowedOrigins.join("\n")
  );
  const [savingWeb, setSavingWeb] = useState(false);

  // Mobile security state
  const [mobileEnabled, setMobileEnabled] = useState(
    project.security.mobile.enabled
  );
  const [requireAppId, setRequireAppId] = useState(
    project.security.mobile.requireAppId
  );
  const [allowedAppIdsText, setAllowedAppIdsText] = useState(
    project.security.mobile.allowedAppIds.join("\n")
  );
  const [savingMobile, setSavingMobile] = useState(false);

  // Key generation state
  const [newKeyName, setNewKeyName] = useState("");
  const [newKeyScope, setNewKeyScope] = useState<ApiKeyScope>("web");
  const [creatingKey, setCreatingKey] = useState(false);
  const [newlyCreatedKey, setNewlyCreatedKey] = useState<{
    record: PublicApiKey;
    rawKey: string;
  } | null>(null);
  const [copiedNewKey, setCopiedNewKey] = useState(false);
  const [revokingKeyId, setRevokingKeyId] = useState<string | null>(null);

  // Status & delete state
  const [togglingStatus, setTogglingStatus] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deletingProject, setDeletingProject] = useState(false);

  // Feedback state
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  function showSuccess(msg: string) {
    setSuccessMsg(msg);
    setError(null);
    setTimeout(() => setSuccessMsg(null), 3000);
  }

  async function handleSaveWeb(event: React.FormEvent) {
    event.preventDefault();
    setSavingWeb(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/projects/${project.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          security: {
            web: {
              enabled: webEnabled,
              enforceOrigin,
              allowedOrigins: parseList(allowedOriginsText),
            },
          },
        }),
      });

      const payload = (await res.json()) as {
        project?: ProjectRecord;
        error?: { message?: string };
      };

      if (!res.ok || !payload.project) {
        setError(payload?.error?.message ?? "Failed to update web security.");
        return;
      }

      onProjectUpdated(payload.project);
      setAllowedOriginsText(
        payload.project.security.web.allowedOrigins.join("\n")
      );
      showSuccess("Web domain restrictions saved.");
    } catch {
      setError("Network error while saving web restrictions.");
    } finally {
      setSavingWeb(false);
    }
  }

  async function handleSaveMobile(event: React.FormEvent) {
    event.preventDefault();
    setSavingMobile(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/projects/${project.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          security: {
            mobile: {
              enabled: mobileEnabled,
              requireAppId,
              allowedAppIds: parseList(allowedAppIdsText),
            },
          },
        }),
      });

      const payload = (await res.json()) as {
        project?: ProjectRecord;
        error?: { message?: string };
      };

      if (!res.ok || !payload.project) {
        setError(payload?.error?.message ?? "Failed to update mobile security.");
        return;
      }

      onProjectUpdated(payload.project);
      setAllowedAppIdsText(
        payload.project.security.mobile.allowedAppIds.join("\n")
      );
      showSuccess("Mobile app restrictions saved.");
    } catch {
      setError("Network error while saving mobile restrictions.");
    } finally {
      setSavingMobile(false);
    }
  }

  async function handleCreateKey(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = newKeyName.trim();
    if (!trimmed) {
      setError("Enter a label for the new API key.");
      return;
    }

    setCreatingKey(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/projects/${project.id}/keys`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed, scope: newKeyScope }),
      });

      const payload = (await res.json()) as {
        key?: PublicApiKey;
        rawKey?: string;
        error?: { message?: string };
      };

      if (!res.ok || !payload.key || !payload.rawKey) {
        setError(payload?.error?.message ?? "Failed to create API key.");
        return;
      }

      onApiKeysUpdated([payload.key, ...apiKeys]);
      setNewlyCreatedKey({ record: payload.key, rawKey: payload.rawKey });
      setNewKeyName("");
      showSuccess(`Created ${payload.key.scope} API key "${payload.key.name}".`);
    } catch {
      setError("Network error while creating API key.");
    } finally {
      setCreatingKey(false);
    }
  }

  async function handleRevokeKey(keyId: string) {
    setRevokingKeyId(keyId);
    setError(null);
    try {
      const res = await fetch(
        `/api/admin/projects/${project.id}/keys/${encodeURIComponent(keyId)}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        const payload = (await res.json()) as {
          error?: { message?: string };
        };
        setError(payload?.error?.message ?? "Failed to revoke API key.");
        return;
      }

      onApiKeysUpdated(
        apiKeys.map((k) => (k.id === keyId ? { ...k, status: "revoked" } : k))
      );
      showSuccess("API key revoked.");
    } catch {
      setError("Network error while revoking API key.");
    } finally {
      setRevokingKeyId(null);
    }
  }

  async function handleToggleProjectStatus() {
    setTogglingStatus(true);
    setError(null);
    const nextStatus = project.status === "active" ? "disabled" : "active";
    try {
      const res = await fetch(`/api/admin/projects/${project.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      const payload = (await res.json()) as {
        project?: ProjectRecord;
        error?: { message?: string };
      };
      if (!res.ok || !payload.project) {
        setError(payload?.error?.message ?? "Failed to update project status.");
        return;
      }
      onProjectUpdated(payload.project);
      showSuccess(`Project status changed to ${nextStatus}.`);
    } catch {
      setError("Network error while updating project status.");
    } finally {
      setTogglingStatus(false);
    }
  }

  async function handleDeleteProject() {
    setDeletingProject(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/projects/${project.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const payload = (await res.json()) as {
          error?: { message?: string };
        };
        setError(payload?.error?.message ?? "Failed to delete project.");
        setDeleteModalOpen(false);
        return;
      }
      router.push("/");
      router.refresh();
    } catch {
      setError("Network error while deleting project.");
      setDeleteModalOpen(false);
    } finally {
      setDeletingProject(false);
    }
  }

  async function copyRawKey(rawKey: string) {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(rawKey);
        setCopiedNewKey(true);
        setTimeout(() => setCopiedNewKey(false), 1800);
      }
    } catch {
      // Ignore clipboard failures
    }
  }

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

      {successMsg ? (
        <div
          role="status"
          className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-200 sm:text-sm"
        >
          {successMsg}
        </div>
      ) : null}

      {/* Domain & Mobile restriction editors */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-sky-500" aria-hidden="true" />
              <span>Web domain restrictions</span>
            </CardTitle>
            <CardDescription>
              Restrict browser/web API keys strictly to configured website
              origins.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveWeb} className="space-y-4">
              <label className="flex min-h-[38px] cursor-pointer items-center gap-2.5 text-sm text-[var(--text-main)]">
                <input
                  type="checkbox"
                  checked={webEnabled}
                  onChange={(e) => setWebEnabled(e.target.checked)}
                  className="h-4 w-4 rounded border-[var(--border-color)] accent-[#e86c3a]"
                />
                <span>Enable Web API access</span>
              </label>

              <label className="flex min-h-[38px] cursor-pointer items-center gap-2.5 text-sm text-[var(--text-muted)]">
                <input
                  type="checkbox"
                  checked={enforceOrigin}
                  onChange={(e) => setEnforceOrigin(e.target.checked)}
                  className="h-4 w-4 rounded border-[var(--border-color)] accent-[#e86c3a]"
                />
                <span>
                  Enforce Origin / Referer header (reject missing or unknown
                  origins with 403)
                </span>
              </label>

              <Textarea
                label="Allowed origins (one per line or comma-separated)"
                rows={4}
                placeholder={"https://my-app.vercel.app\nhttp://localhost:3000"}
                hint="Exact scheme + host + optional port. Wildcards are rejected."
                value={allowedOriginsText}
                onChange={(e) => setAllowedOriginsText(e.target.value)}
              />

              <div className="flex justify-end">
                <Button type="submit" variant="primary" loading={savingWeb}>
                  Save web rules
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Smartphone className="h-4 w-4 text-violet-500" aria-hidden="true" />
              <span>Mobile app restrictions</span>
            </CardTitle>
            <CardDescription>
              Configure mobile bundle/package IDs paired with mobile-scoped API
              keys.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveMobile} className="space-y-4">
              <label className="flex min-h-[38px] cursor-pointer items-center gap-2.5 text-sm text-[var(--text-main)]">
                <input
                  type="checkbox"
                  checked={mobileEnabled}
                  onChange={(e) => setMobileEnabled(e.target.checked)}
                  className="h-4 w-4 rounded border-[var(--border-color)] accent-[#e86c3a]"
                />
                <span>Enable Mobile App API access</span>
              </label>

              <label className="flex min-h-[38px] cursor-pointer items-center gap-2.5 text-sm text-[var(--text-muted)]">
                <input
                  type="checkbox"
                  checked={requireAppId}
                  onChange={(e) => setRequireAppId(e.target.checked)}
                  className="h-4 w-4 rounded border-[var(--border-color)] accent-[#e86c3a]"
                />
                <span>Require X-Mobile-App-Id header on mobile key requests</span>
              </label>

              <Textarea
                label="Allowed mobile app IDs"
                rows={4}
                placeholder={"com.example.myapp\nios:com.example.myapp"}
                hint="Matched exactly against X-Mobile-App-Id or X-App-Id."
                value={allowedAppIdsText}
                onChange={(e) => setAllowedAppIdsText(e.target.value)}
              />

              <div className="flex justify-end">
                <Button type="submit" variant="primary" loading={savingMobile}>
                  Save mobile rules
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>

      {/* API Keys Manager */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-[#e86c3a]" aria-hidden="true" />
            <span>Project API keys</span>
          </CardTitle>
          <CardDescription>
            Keys are hashed with SHA-256 and scoped strictly to{" "}
            <code className="font-mono text-xs text-[var(--text-main)]">
              {project.id}
            </code>
            .
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <form
            onSubmit={handleCreateKey}
            className="grid grid-cols-1 gap-3 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] p-4 sm:grid-cols-12 sm:items-end"
          >
            <div className="sm:col-span-6">
              <Input
                label="Key label"
                placeholder="e.g. Production Frontend"
                value={newKeyName}
                onChange={(e) => setNewKeyName(e.target.value)}
                required
              />
            </div>
            <div className="flex flex-col gap-1.5 sm:col-span-3">
              <label
                htmlFor="new-key-scope"
                className="text-xs font-medium text-[var(--text-main)] sm:text-sm"
              >
                Scope
              </label>
              <select
                id="new-key-scope"
                value={newKeyScope}
                onChange={(e) => setNewKeyScope(e.target.value as ApiKeyScope)}
                className="min-h-[40px] w-full rounded-xl border border-[var(--border-color)] bg-[var(--input-bg)] px-3 py-2 text-sm text-[var(--text-main)] focus:border-[#e86c3a] focus:outline-none focus:ring-2 focus:ring-[#e86c3a]/30"
              >
                <option value="web">web (ed_web_)</option>
                <option value="mobile">mobile (ed_mob_)</option>
              </select>
            </div>
            <div className="sm:col-span-3">
              <Button
                type="submit"
                variant="primary"
                loading={creatingKey}
                leftIcon={<Plus className="h-4 w-4" />}
                className="w-full"
              >
                Generate key
              </Button>
            </div>
          </form>

          {newlyCreatedKey ? (
            <div className="space-y-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-500/40 dark:bg-amber-500/10">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-amber-800 dark:text-amber-200 sm:text-sm">
                  <ShieldAlert
                    className="h-4 w-4 text-amber-500 dark:text-amber-400"
                    aria-hidden="true"
                  />
                  <span>
                    One-time raw key for &ldquo;{newlyCreatedKey.record.name}&rdquo;
                  </span>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void copyRawKey(newlyCreatedKey.rawKey)}
                    leftIcon={
                      copiedNewKey ? (
                        <Check className="h-3.5 w-3.5 text-[#22c55e]" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )
                    }
                  >
                    {copiedNewKey ? "Copied" : "Copy"}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setNewlyCreatedKey(null)}
                  >
                    Dismiss
                  </Button>
                </div>
              </div>
              <p className="break-all rounded-lg border border-[var(--border-color)] bg-[var(--bg-card)] px-3 py-2 font-mono text-xs text-[var(--text-main)]">
                {newlyCreatedKey.rawKey}
              </p>
            </div>
          ) : null}

          {apiKeys.length === 0 ? (
            <p className="py-4 text-center text-xs text-[var(--text-muted)] sm:text-sm">
              No API keys generated yet.
            </p>
          ) : (
            <div className="divide-y divide-[var(--border-color)] rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)]">
              {apiKeys.map((key) => (
                <div
                  key={key.id}
                  className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-[var(--text-main)]">
                        {key.name}
                      </span>
                      <Badge variant={key.scope === "web" ? "info" : "purple"}>
                        {key.scope}
                      </Badge>
                      <Badge
                        variant={
                          key.status === "active" ? "success" : "danger"
                        }
                      >
                        {key.status}
                      </Badge>
                    </div>
                    <p className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                      {key.prefix}••••••{key.last4}
                      {key.lastUsedAt
                        ? ` — Last used ${new Date(key.lastUsedAt).toLocaleString()}`
                        : " — Never used"}
                    </p>
                  </div>

                  {key.status === "active" ? (
                    <Button
                      variant="danger"
                      size="sm"
                      loading={revokingKeyId === key.id}
                      onClick={() => void handleRevokeKey(key.id)}
                    >
                      Revoke
                    </Button>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Danger Zone */}
      <Card className="border-red-200 dark:border-red-500/25">
        <CardHeader>
          <CardTitle className="text-red-600 dark:text-red-300">
            Project lifecycle
          </CardTitle>
          <CardDescription>
            Temporarily disable API traffic or permanently delete this project
            and all Firestore subcollections.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              loading={togglingStatus}
              onClick={() => void handleToggleProjectStatus()}
            >
              {project.status === "active"
                ? "Disable project APIs"
                : "Re-enable project APIs"}
            </Button>
          </div>
          <Button
            variant="danger"
            onClick={() => setDeleteModalOpen(true)}
            leftIcon={<Trash2 className="h-4 w-4" />}
          >
            Delete project
          </Button>
        </CardContent>
      </Card>

      <Modal
        open={deleteModalOpen}
        onClose={() => setDeleteModalOpen(false)}
        title="Delete project permanently?"
        description={`This deletes "${project.name}" (${project.id}), all collections, documents, API keys, and upload records from Firestore.`}
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => setDeleteModalOpen(false)}
              disabled={deletingProject}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={deletingProject}
              onClick={() => void handleDeleteProject()}
            >
              Yes, delete project
            </Button>
          </>
        }
      >
        <p className="text-xs text-[var(--text-muted)] sm:text-sm">
          This action cannot be undone. Any connected websites or mobile apps
          using this project&apos;s API keys will immediately stop working.
        </p>
      </Modal>
    </div>
  );
}
