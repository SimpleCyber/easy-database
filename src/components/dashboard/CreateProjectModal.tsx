"use client";

import React, { useState } from "react";
import { Check, Copy, KeyRound, ShieldAlert } from "lucide-react";
import type { ProjectRecord, PublicApiKey } from "@/lib/types";
import { Badge, Button, Input, Modal, Textarea } from "@/components/ui";

export interface CreatedKeyEntry {
  record: PublicApiKey;
  rawKey: string;
}

export interface CreateProjectModalProps {
  open: boolean;
  onClose: () => void;
  onProjectCreated: (project: ProjectRecord) => void;
}

function parseListInput(raw: string): string[] {
  return raw
    .split(/[\n,]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function CreateProjectModal({
  open,
  onClose,
  onProjectCreated,
}: CreateProjectModalProps) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [allowedOriginsRaw, setAllowedOriginsRaw] = useState(
    "http://localhost:3000"
  );
  const [enforceOrigin, setEnforceOrigin] = useState(true);
  const [mobileEnabled, setMobileEnabled] = useState(false);
  const [allowedAppIdsRaw, setAllowedAppIdsRaw] = useState("");
  const [createInitialWebKey, setCreateInitialWebKey] = useState(true);
  const [createInitialMobileKey, setCreateInitialMobileKey] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdProject, setCreatedProject] = useState<ProjectRecord | null>(
    null
  );
  const [createdKeys, setCreatedKeys] = useState<CreatedKeyEntry[]>([]);
  const [copiedKeyId, setCopiedKeyId] = useState<string | null>(null);

  function resetForm() {
    setName("");
    setDescription("");
    setAllowedOriginsRaw("http://localhost:3000");
    setEnforceOrigin(true);
    setMobileEnabled(false);
    setAllowedAppIdsRaw("");
    setCreateInitialWebKey(true);
    setCreateInitialMobileKey(false);
    setSubmitting(false);
    setError(null);
    setCreatedProject(null);
    setCreatedKeys([]);
    setCopiedKeyId(null);
  }

  function handleClose() {
    resetForm();
    onClose();
  }

  async function handleCopyKey(keyId: string, rawKey: string) {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(rawKey);
        setCopiedKeyId(keyId);
        setTimeout(() => setCopiedKeyId(null), 1800);
      }
    } catch {
      // Ignore clipboard failures
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError("Project name is required.");
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const response = await fetch("/api/admin/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmedName,
          description: description.trim(),
          allowedOrigins: parseListInput(allowedOriginsRaw),
          enforceOrigin,
          mobileEnabled,
          allowedAppIds: parseListInput(allowedAppIdsRaw),
          createInitialWebKey,
          createInitialMobileKey,
        }),
      });

      const payload = (await response.json()) as {
        project?: ProjectRecord;
        createdKeys?: CreatedKeyEntry[];
        error?: { message?: string };
      };

      if (!response.ok || !payload.project) {
        setError(payload?.error?.message ?? "Failed to create project.");
        return;
      }

      onProjectCreated(payload.project);

      const keys = payload.createdKeys ?? [];
      if (keys.length > 0) {
        setCreatedProject(payload.project);
        setCreatedKeys(keys);
      } else {
        handleClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error occurred.");
    } finally {
      setSubmitting(false);
    }
  }

  if (createdProject) {
    return (
      <Modal
        open={open}
        onClose={handleClose}
        title="Project created — save your API keys"
        description={`Project "${createdProject.name}" (${createdProject.id}) is ready.`}
        maxWidthClass="max-w-xl"
        footer={
          <Button variant="primary" onClick={handleClose}>
            Done, I saved these keys
          </Button>
        }
      >
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-800 dark:border-amber-500/35 dark:bg-amber-500/10 dark:text-amber-200 sm:text-sm">
            <ShieldAlert
              className="mt-0.5 h-4 w-4 shrink-0 text-amber-500 dark:text-amber-400"
              aria-hidden="true"
            />
            <span>
              Raw API keys are hashed with SHA-256 and shown{" "}
              <strong>only once</strong>. Copy and store them safely now.
            </span>
          </div>

          <div className="space-y-3">
            {createdKeys.map(({ record, rawKey }) => (
              <div
                key={record.id}
                className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <KeyRound
                      className="h-4 w-4 text-[#e86c3a]"
                      aria-hidden="true"
                    />
                    <span className="text-sm font-semibold text-[var(--text-main)]">
                      {record.name}
                    </span>
                    <Badge
                      variant={record.scope === "web" ? "info" : "purple"}
                    >
                      {record.scope}
                    </Badge>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => handleCopyKey(record.id, rawKey)}
                    leftIcon={
                      copiedKeyId === record.id ? (
                        <Check className="h-3.5 w-3.5 text-[#22c55e]" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )
                    }
                  >
                    {copiedKeyId === record.id ? "Copied" : "Copy key"}
                  </Button>
                </div>
                <p className="mt-2 break-all rounded-lg border border-[var(--border-color)] bg-[var(--bg-card)] px-3 py-2 font-mono text-xs text-[var(--text-main)]">
                  {rawKey}
                </p>
              </div>
            ))}
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Create new project"
      description="Provisions a Firestore app/meta project namespace with isolated collections, uploads, and scoped API keys."
      maxWidthClass="max-w-xl"
      footer={
        <>
          <Button variant="ghost" onClick={handleClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="create-project-form"
            variant="primary"
            loading={submitting}
          >
            Create project
          </Button>
        </>
      }
    >
      <form
        id="create-project-form"
        onSubmit={handleSubmit}
        className="space-y-4"
      >
        {error ? (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-200 sm:text-sm"
          >
            {error}
          </div>
        ) : null}

        <Input
          label="Project name"
          placeholder="e.g. Portfolio Blog Backend"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
        />

        <Input
          label="Description (optional)"
          placeholder="Short summary of this dummy website or app"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />

        <div className="space-y-3 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] p-3.5">
          <p className="text-xs font-semibold text-[var(--text-main)]">
            Web domain restrictions
          </p>
          <Textarea
            label="Allowed Website Origins"
            rows={2}
            placeholder="https://my-site.vercel.app, http://localhost:3000"
            hint="Comma or newline separated origins (scheme + host + optional port)."
            value={allowedOriginsRaw}
            onChange={(e) => setAllowedOriginsRaw(e.target.value)}
          />
          <label className="flex min-h-[38px] cursor-pointer items-center gap-2.5 text-xs sm:text-sm text-[var(--text-main)]">
            <input
              type="checkbox"
              checked={enforceOrigin}
              onChange={(e) => setEnforceOrigin(e.target.checked)}
              className="h-4 w-4 rounded border-[var(--border-color)] accent-[#e86c3a]"
            />
            <span>Enforce Origin / Referer check on web API requests</span>
          </label>
        </div>

        <div className="space-y-3 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] p-3.5">
          <label className="flex min-h-[38px] cursor-pointer items-center gap-2.5 text-xs sm:text-sm font-medium text-[var(--text-main)]">
            <input
              type="checkbox"
              checked={mobileEnabled}
              onChange={(e) => {
                const next = e.target.checked;
                setMobileEnabled(next);
                if (next && !createInitialMobileKey) {
                  setCreateInitialMobileKey(true);
                }
              }}
              className="h-4 w-4 rounded border-[var(--border-color)] accent-[#e86c3a]"
            />
            <span>Enable Mobile App API access</span>
          </label>

          {mobileEnabled ? (
            <Textarea
              label="Allowed Mobile App IDs"
              rows={2}
              placeholder="com.example.myapp, ios:com.example.myapp"
              hint="Clients send this identifier in the X-Mobile-App-Id header."
              value={allowedAppIdsRaw}
              onChange={(e) => setAllowedAppIdsRaw(e.target.value)}
            />
          ) : null}
        </div>

        <div className="space-y-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] p-3.5">
          <p className="text-xs font-semibold text-[var(--text-main)]">
            Initial API keys
          </p>
          <label className="flex min-h-[36px] cursor-pointer items-center gap-2.5 text-xs sm:text-sm text-[var(--text-main)]">
            <input
              type="checkbox"
              checked={createInitialWebKey}
              onChange={(e) => setCreateInitialWebKey(e.target.checked)}
              className="h-4 w-4 rounded border-[var(--border-color)] accent-[#e86c3a]"
            />
            <span>Create initial Web API key (ed_web_...)</span>
          </label>
          <label className="flex min-h-[36px] cursor-pointer items-center gap-2.5 text-xs sm:text-sm text-[var(--text-main)]">
            <input
              type="checkbox"
              checked={createInitialMobileKey}
              onChange={(e) => setCreateInitialMobileKey(e.target.checked)}
              className="h-4 w-4 rounded border-[var(--border-color)] accent-[#e86c3a]"
            />
            <span>Create initial Mobile API key (ed_mob_...)</span>
          </label>
        </div>
      </form>
    </Modal>
  );
}
