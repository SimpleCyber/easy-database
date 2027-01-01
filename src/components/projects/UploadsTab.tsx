"use client";

import React, { useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  Image as ImageIcon,
  Trash2,
  UploadCloud,
} from "lucide-react";
import type { UploadRecord } from "@/lib/types";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  Input,
} from "@/components/ui";
import { formatBytes } from "@/components/dashboard/DashboardClient";

export interface UploadsTabProps {
  projectId: string;
  initialUploads: UploadRecord[];
  onUploadsMutated?: () => void;
}

export function UploadsTab({
  projectId,
  initialUploads,
  onUploadsMutated,
}: UploadsTabProps) {
  const [uploads, setUploads] = useState<UploadRecord[]>(initialUploads);
  const [file, setFile] = useState<File | null>(null);
  const [folder, setFolder] = useState("");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  async function handleUpload(event: React.FormEvent) {
    event.preventDefault();
    if (!file) {
      setError("Select an image file (JPEG, PNG, WebP, GIF, or AVIF) first.");
      return;
    }

    setUploading(true);
    setError(null);

    try {
      const formData = new FormData();
      formData.append("file", file);
      if (folder.trim()) {
        formData.append("folder", folder.trim());
      }

      const res = await fetch(`/api/admin/projects/${projectId}/uploads`, {
        method: "POST",
        body: formData,
      });

      const payload = (await res.json()) as {
        upload?: UploadRecord;
        error?: { message?: string };
      };

      if (!res.ok || !payload.upload) {
        setError(payload?.error?.message ?? "Upload failed.");
        return;
      }

      setUploads((prev) => [payload.upload!, ...prev]);
      setFile(null);
      setFolder("");
      onUploadsMutated?.();
    } catch {
      setError("Network error while uploading image.");
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete(uploadId: string) {
    setDeletingId(uploadId);
    setError(null);
    try {
      const res = await fetch(
        `/api/admin/projects/${projectId}/uploads/${encodeURIComponent(uploadId)}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        const payload = (await res.json()) as {
          error?: { message?: string };
        };
        setError(payload?.error?.message ?? "Failed to delete upload record.");
        return;
      }
      setUploads((prev) => prev.filter((item) => item.id !== uploadId));
      onUploadsMutated?.();
    } catch {
      setError("Network error while deleting upload record.");
    } finally {
      setDeletingId(null);
    }
  }

  async function handleCopyUrl(upload: UploadRecord) {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(upload.url);
        setCopiedId(upload.id);
        setTimeout(() => setCopiedId(null), 1800);
      }
    } catch {
      // Ignore clipboard failures
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <UploadCloud className="h-4 w-4 text-[#e86c3a]" aria-hidden="true" />
            <span>Cloudinary uploader</span>
          </CardTitle>
          <CardDescription>
            Validates image magic bytes (JPEG, PNG, WebP, GIF, AVIF up to 5 MB),
            uploads via Cloudinary environment credentials, and records metadata
            under{" "}
            <code className="font-mono text-xs text-[var(--text-main)]">
              app/meta/projects/{projectId}/uploads
            </code>
            .
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleUpload} className="space-y-4">
            {error ? (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-200 sm:text-sm"
              >
                {error}
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="easydb-upload-file"
                  className="text-xs font-medium text-[var(--text-main)] sm:text-sm"
                >
                  Image file
                </label>
                <input
                  id="easydb-upload-file"
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                  className="min-h-[40px] w-full rounded-xl border border-[var(--border-color)] bg-[var(--input-bg)] px-3 py-2 text-xs text-[var(--text-main)] file:mr-3 file:rounded-lg file:border-0 file:bg-black/[0.06] file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-[var(--text-main)] hover:file:bg-black/[0.1] dark:file:bg-white/[0.1]"
                />
              </div>

              <Input
                label="Subfolder (optional)"
                placeholder="e.g. avatars"
                hint="Alphanumeric, underscore, or hyphen (max 32 chars)."
                value={folder}
                onChange={(e) => setFolder(e.target.value)}
              />
            </div>

            <div className="flex justify-end">
              <Button
                type="submit"
                variant="primary"
                loading={uploading}
                leftIcon={<UploadCloud className="h-4 w-4" />}
              >
                Upload to Cloudinary
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {uploads.length === 0 ? (
        <EmptyState
          icon={<ImageIcon className="h-5 w-5" />}
          title="No uploaded images yet"
          description="Upload an image above or POST multipart/form-data to the project's /uploads endpoint."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {uploads.map((upload) => (
            <Card key={upload.id} className="flex flex-col overflow-hidden">
              <div className="relative aspect-video w-full overflow-hidden border-b border-[var(--border-color)] bg-[var(--bg-main)]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={upload.url}
                  alt={upload.publicId}
                  className="h-full w-full object-cover"
                />
              </div>
              <CardContent className="flex-1 space-y-2.5 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge variant="info">{upload.format.toUpperCase()}</Badge>
                  <span className="text-xs tabular-nums text-[var(--text-muted)]">
                    {formatBytes(upload.bytes)}
                    {upload.width && upload.height
                      ? ` (${upload.width}×${upload.height})`
                      : ""}
                  </span>
                </div>
                <p className="truncate font-mono text-xs text-[var(--text-main)]">
                  {upload.publicId}
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleCopyUrl(upload)}
                    leftIcon={
                      copiedId === upload.id ? (
                        <Check className="h-3.5 w-3.5 text-[#22c55e]" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )
                    }
                  >
                    {copiedId === upload.id ? "Copied" : "Copy URL"}
                  </Button>
                  <a
                    href={upload.url}
                    target="_blank"
                    rel="noreferrer"
                    aria-label="Open uploaded image in new tab"
                    className="inline-flex min-h-[36px] items-center justify-center rounded-xl border border-[var(--border-color)] bg-[var(--bg-card)] px-2.5 text-xs text-[var(--text-main)] hover:bg-black/[0.03] dark:hover:bg-white/[0.04]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                  <Button
                    variant="danger"
                    size="sm"
                    loading={deletingId === upload.id}
                    onClick={() => void handleDelete(upload.id)}
                    aria-label={`Delete upload ${upload.id}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
