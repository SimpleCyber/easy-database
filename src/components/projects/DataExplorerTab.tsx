"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  FileJson,
  FolderOpen,
  Home,
  ListTree,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";
import type { CollectionMeta, StoredDocument } from "@/lib/types";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  Textarea,
} from "@/components/ui";

export interface DataExplorerTabProps {
  projectId: string;
  initialCollections: CollectionMeta[];
  onDataMutated?: () => void;
}

function JsonTreeNode({
  fieldKey,
  value,
  depth = 0,
}: {
  fieldKey: string;
  value: unknown;
  depth?: number;
}) {
  const [expanded, setExpanded] = useState(depth < 2);
  const isObject =
    value !== null && typeof value === "object" && !Array.isArray(value);
  const isArray = Array.isArray(value);
  const isExpandable = isObject || isArray;

  const entries: [string, unknown][] = isArray
    ? value.map((item, idx) => [String(idx), item])
    : isObject
      ? Object.entries(value as Record<string, unknown>)
      : [];

  function renderPrimitive(val: unknown) {
    if (val === null) {
      return (
        <span className="font-mono text-xs italic text-slate-400 dark:text-zinc-500">
          null
        </span>
      );
    }
    if (typeof val === "boolean") {
      return (
        <span className="font-mono text-xs font-medium text-amber-600 dark:text-amber-300">
          {String(val)}
        </span>
      );
    }
    if (typeof val === "number") {
      return (
        <span className="font-mono text-xs font-medium text-sky-600 dark:text-sky-300">
          {String(val)}
        </span>
      );
    }
    return (
      <span className="break-all font-mono text-xs text-emerald-700 dark:text-emerald-300">
        &quot;{String(val)}&quot;
      </span>
    );
  }

  return (
    <div className="select-text">
      <div
        className="flex items-start gap-1.5 rounded-lg px-1.5 py-1 hover:bg-slate-50 dark:hover:bg-zinc-800/50"
        style={{ paddingLeft: `${depth * 14 + 6}px` }}
      >
        {isExpandable ? (
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded text-slate-400 hover:text-slate-700 dark:text-zinc-500 dark:hover:text-zinc-200"
            aria-label={expanded ? `Collapse ${fieldKey}` : `Expand ${fieldKey}`}
          >
            {expanded ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" />
            )}
          </button>
        ) : (
          <span className="mt-0.5 h-4 w-4 shrink-0" />
        )}

        <div className="min-w-0 flex-1 text-xs leading-relaxed">
          <span className="font-mono font-medium text-slate-700 dark:text-zinc-200">
            {fieldKey}
          </span>
          <span className="mx-1 text-slate-400 dark:text-zinc-500">:</span>
          {isExpandable ? (
            <span className="font-mono text-[11px] text-slate-400 dark:text-zinc-500">
              {isArray
                ? `Array(${entries.length})`
                : `Map(${entries.length})`}
            </span>
          ) : (
            renderPrimitive(value)
          )}
        </div>
      </div>

      {isExpandable && expanded ? (
        <div>
          {entries.map(([childKey, childVal]) => (
            <JsonTreeNode
              key={childKey}
              fieldKey={childKey}
              value={childVal}
              depth={depth + 1}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function DataExplorerTab({
  projectId,
  initialCollections,
  onDataMutated,
}: DataExplorerTabProps) {
  const [collections, setCollections] =
    useState<CollectionMeta[]>(initialCollections);
  const [selectedCollection, setSelectedCollection] = useState<string>(
    initialCollections[0]?.name ?? ""
  );
  const [documents, setDocuments] = useState<StoredDocument[]>([]);
  const [totalDocs, setTotalDocs] = useState(0);
  const [selectedDoc, setSelectedDoc] = useState<StoredDocument | null>(null);
  const [docSearch, setDocSearch] = useState("");

  const [loadingDocs, setLoadingDocs] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deletingDocId, setDeletingDocId] = useState<string | null>(null);

  // Inspector mode: tree | json | edit
  const [inspectorMode, setInspectorMode] = useState<"tree" | "json" | "edit">(
    "tree"
  );
  const [editJsonBody, setEditJsonBody] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [copiedDoc, setCopiedDoc] = useState(false);

  // Create document modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState("");
  const [newDocId, setNewDocId] = useState("");
  const [newJsonBody, setNewJsonBody] = useState(
    '{\n  "title": "Sample item",\n  "active": true\n}'
  );
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const filteredDocuments = useMemo(() => {
    const q = docSearch.trim().toLowerCase();
    if (!q) {
      return documents;
    }
    return documents.filter((d) => d.id.toLowerCase().includes(q));
  }, [documents, docSearch]);

  const loadDocuments = useCallback(
    async (collectionName: string) => {
      if (!collectionName) {
        setDocuments([]);
        setTotalDocs(0);
        setSelectedDoc(null);
        return;
      }

      setLoadingDocs(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/admin/projects/${projectId}/collections/${encodeURIComponent(
            collectionName
          )}/documents?limit=50`,
          { cache: "no-store" }
        );
        const payload = (await res.json()) as {
          documents?: StoredDocument[];
          total?: number;
          error?: { message?: string };
        };

        if (!res.ok) {
          setError(payload?.error?.message ?? "Failed to load documents.");
          return;
        }

        const loadedDocs = payload.documents ?? [];
        setDocuments(loadedDocs);
        setTotalDocs(payload.total ?? loadedDocs.length);
        setSelectedDoc((prev) => {
          if (prev && loadedDocs.some((d) => d.id === prev.id)) {
            return loadedDocs.find((d) => d.id === prev.id) ?? null;
          }
          return loadedDocs[0] ?? null;
        });
      } catch {
        setError("Network error while loading documents.");
      } finally {
        setLoadingDocs(false);
      }
    },
    [projectId]
  );

  useEffect(() => {
    if (!selectedCollection) {
      return;
    }

    let cancelled = false;
    fetch(
      `/api/admin/projects/${projectId}/collections/${encodeURIComponent(
        selectedCollection
      )}/documents?limit=50`,
      { cache: "no-store" }
    )
      .then(async (res) => {
        const payload = (await res.json()) as {
          documents?: StoredDocument[];
          total?: number;
          error?: { message?: string };
        };
        if (cancelled) {
          return;
        }
        if (!res.ok) {
          setError(payload?.error?.message ?? "Failed to load documents.");
          return;
        }
        const loadedDocs = payload.documents ?? [];
        setDocuments(loadedDocs);
        setTotalDocs(payload.total ?? loadedDocs.length);
        setSelectedDoc((prev) => {
          if (prev && loadedDocs.some((d) => d.id === prev.id)) {
            return loadedDocs.find((d) => d.id === prev.id) ?? null;
          }
          return loadedDocs[0] ?? null;
        });
      })
      .catch(() => {
        if (!cancelled) {
          setError("Network error while loading documents.");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingDocs(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [projectId, selectedCollection]);

  function handleSelectCollection(collectionName: string) {
    setSelectedCollection(collectionName);
    setDocSearch("");
    setInspectorMode("tree");
    setLoadingDocs(true);
    setError(null);
  }

  function handleSelectDocument(doc: StoredDocument) {
    setSelectedDoc(doc);
    setInspectorMode("tree");
    setError(null);
  }

  function openCreateModal(defaultCollection?: string) {
    setNewCollectionName(defaultCollection ?? (selectedCollection || "items"));
    setNewDocId("");
    setNewJsonBody('{\n  "title": "Sample item",\n  "active": true\n}');
    setCreateError(null);
    setCreateOpen(true);
  }

  function startEditDocument() {
    if (!selectedDoc) {
      return;
    }
    setEditJsonBody(JSON.stringify(selectedDoc.data, null, 2));
    setInspectorMode("edit");
    setError(null);
  }

  async function handleSaveEdit() {
    if (!selectedDoc) {
      return;
    }
    let parsedData: unknown;
    try {
      parsedData = JSON.parse(editJsonBody);
    } catch {
      setError("Edited payload must be valid JSON.");
      return;
    }
    if (
      !parsedData ||
      typeof parsedData !== "object" ||
      Array.isArray(parsedData)
    ) {
      setError("Edited payload must be a plain JSON object.");
      return;
    }

    setSavingEdit(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/admin/projects/${projectId}/collections/${encodeURIComponent(
          selectedDoc.collection
        )}/documents/${encodeURIComponent(selectedDoc.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ data: parsedData }),
        }
      );
      const payload = (await res.json()) as {
        document?: StoredDocument;
        error?: { message?: string };
      };
      if (!res.ok || !payload.document) {
        setError(payload?.error?.message ?? "Failed to update document.");
        return;
      }
      const updated = payload.document;
      setDocuments((prev) =>
        prev.map((d) => (d.id === updated.id ? updated : d))
      );
      setSelectedDoc(updated);
      setInspectorMode("tree");
      onDataMutated?.();
    } catch {
      setError("Network error while updating document.");
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleCopyDoc() {
    if (!selectedDoc) {
      return;
    }
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(
          JSON.stringify(selectedDoc.data, null, 2)
        );
        setCopiedDoc(true);
        setTimeout(() => setCopiedDoc(false), 1800);
      }
    } catch {
      // Ignore clipboard failures
    }
  }

  async function handleCreateDocument(event: React.FormEvent) {
    event.preventDefault();
    const targetCol = newCollectionName.trim();
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(targetCol)) {
      setCreateError(
        "Collection name must be 1-64 alphanumeric, underscore, or hyphen characters."
      );
      return;
    }

    const trimmedDocId = newDocId.trim();
    if (trimmedDocId && !/^[a-zA-Z0-9_-]{1,128}$/.test(trimmedDocId)) {
      setCreateError(
        "Custom document ID must be 1-128 alphanumeric, underscore, or hyphen characters."
      );
      return;
    }

    let parsedData: unknown;
    try {
      parsedData = JSON.parse(newJsonBody);
    } catch {
      setCreateError("Document payload must be valid JSON.");
      return;
    }

    if (
      !parsedData ||
      typeof parsedData !== "object" ||
      Array.isArray(parsedData)
    ) {
      setCreateError("Document payload must be a plain JSON object.");
      return;
    }

    setCreating(true);
    setCreateError(null);

    try {
      const res = await fetch(
        `/api/admin/projects/${projectId}/collections/${encodeURIComponent(
          targetCol
        )}/documents`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...(trimmedDocId ? { id: trimmedDocId } : {}),
            data: parsedData,
          }),
        }
      );

      const payload = (await res.json()) as {
        document?: StoredDocument;
        error?: { message?: string };
      };

      if (!res.ok || !payload.document) {
        setCreateError(
          payload?.error?.message ?? "Failed to create document."
        );
        return;
      }

      const created = payload.document;
      setCollections((prev) => {
        const exists = prev.find((c) => c.name === targetCol);
        if (exists) {
          return prev.map((c) =>
            c.name === targetCol
              ? {
                  ...c,
                  documentsCount: c.documentsCount + 1,
                  documentsCreatedTotal: c.documentsCreatedTotal + 1,
                }
              : c
          );
        }
        return [
          {
            name: targetCol,
            projectId,
            documentsCount: 1,
            documentsCreatedTotal: 1,
            createdAt: created.createdAt,
            updatedAt: created.updatedAt,
          },
          ...prev,
        ];
      });

      setCreateOpen(false);
      setSelectedCollection(targetCol);
      setDocuments((prev) =>
        targetCol === selectedCollection ? [created, ...prev] : [created]
      );
      setTotalDocs((prev) =>
        targetCol === selectedCollection ? prev + 1 : 1
      );
      setSelectedDoc(created);
      setInspectorMode("tree");
      onDataMutated?.();
    } catch {
      setCreateError("Network error while creating document.");
    } finally {
      setCreating(false);
    }
  }

  async function handleDeleteDocument(doc: StoredDocument) {
    setDeletingDocId(doc.id);
    setError(null);
    try {
      const res = await fetch(
        `/api/admin/projects/${projectId}/collections/${encodeURIComponent(
          doc.collection
        )}/documents/${encodeURIComponent(doc.id)}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        const payload = (await res.json()) as {
          error?: { message?: string };
        };
        setError(payload?.error?.message ?? "Failed to delete document.");
        return;
      }

      setDocuments((prev) => {
        const next = prev.filter((item) => item.id !== doc.id);
        setSelectedDoc((curr) =>
          curr?.id === doc.id ? next[0] ?? null : curr
        );
        return next;
      });
      setTotalDocs((prev) => Math.max(0, prev - 1));
      setCollections((prev) =>
        prev.map((c) =>
          c.name === doc.collection
            ? { ...c, documentsCount: Math.max(0, c.documentsCount - 1) }
            : c
        )
      );
      onDataMutated?.();
    } catch {
      setError("Network error while deleting document.");
    } finally {
      setDeletingDocId(null);
    }
  }

  return (
    <div className="space-y-4">
      {/* Top Path Bar (Firestore Console style) */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-1.5 overflow-x-auto text-xs text-slate-500 dark:text-zinc-400">
          <Home className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>&gt;</span>
          <span className="truncate font-mono text-slate-700 dark:text-zinc-300">
            {projectId}
          </span>
          {selectedCollection ? (
            <>
              <span>&gt;</span>
              <span className="truncate font-mono font-medium text-sky-600 dark:text-emerald-300">
                {selectedCollection}
              </span>
            </>
          ) : null}
          {selectedDoc ? (
            <>
              <span>&gt;</span>
              <span className="truncate font-mono text-slate-900 dark:text-zinc-100">
                {selectedDoc.id}
              </span>
            </>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-2">
          {selectedCollection ? (
            <Button
              variant="secondary"
              size="sm"
              loading={loadingDocs}
              onClick={() => void loadDocuments(selectedCollection)}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            >
              Refresh
            </Button>
          ) : null}
          <Button
            variant="primary"
            size="sm"
            onClick={() => openCreateModal()}
            leftIcon={<Plus className="h-4 w-4" />}
          >
            Add document
          </Button>
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-200 sm:text-sm"
        >
          {error}
        </div>
      ) : null}

          {collections.length === 0 ? (
        <EmptyState
          icon={<FolderOpen className="h-5 w-5" />}
          title="No collections yet"
          description="Insert your first JSON document to automatically create a collection under this project."
          action={
            <Button
              variant="primary"
              onClick={() => openCreateModal("items")}
              leftIcon={<Plus className="h-4 w-4" />}
            >
              Start first collection
            </Button>
          }
        />
      ) : (
        /* 3-Column Firestore Console Layout */
        <Card className="overflow-hidden">
          <div className="grid grid-cols-1 divide-y divide-[var(--border-color)] lg:grid-cols-12 lg:divide-x lg:divide-y-0">
            {/* Column 1: Collections */}
            <div className="flex flex-col lg:col-span-3">
              <div className="flex items-center justify-between border-b border-[var(--border-color)] px-3.5 py-2.5">
                <span className="text-xs font-semibold text-[var(--text-main)]">
                  Collections ({collections.length})
                </span>
                <button
                  type="button"
                  onClick={() => openCreateModal("")}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#e86c3a] hover:bg-[#fce4dc]/50 dark:hover:bg-orange-500/10"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Start collection</span>
                </button>
              </div>
              <div className="max-h-[340px] space-y-0.5 overflow-y-auto p-2 lg:max-h-[540px]">
                {collections.map((col) => {
                  const isSelected = col.name === selectedCollection;
                  return (
                    <button
                      key={col.name}
                      type="button"
                      onClick={() => handleSelectCollection(col.name)}
                      className={`flex min-h-[38px] w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition-colors ${
                        isSelected
                          ? "bg-[#e6f3fe] font-semibold text-sky-800 dark:bg-sky-500/15 dark:text-sky-200"
                          : "text-[var(--text-main)] hover:bg-black/[0.03] dark:hover:bg-white/[0.04]"
                      }`}
                    >
                      <span className="truncate font-mono">{col.name}</span>
                      <span className="flex shrink-0 items-center gap-1">
                        <Badge variant={isSelected ? "info" : "default"}>
                          {col.documentsCount}
                        </Badge>
                        {isSelected ? (
                          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Column 2: Documents */}
            <div className="flex flex-col lg:col-span-4">
              <div className="flex items-center justify-between border-b border-[var(--border-color)] px-3.5 py-2.5">
                <div className="min-w-0">
                  <h3 className="truncate font-mono text-xs font-semibold text-[var(--text-main)]">
                    {selectedCollection}
                  </h3>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] tabular-nums text-[var(--text-muted)]">
                    {totalDocs} docs
                  </span>
                  <button
                    type="button"
                    onClick={() => openCreateModal(selectedCollection)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#e86c3a] hover:bg-[#fce4dc]/50 dark:hover:bg-orange-500/10"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Add document</span>
                  </button>
                </div>
              </div>

              <div className="border-b border-[var(--border-color)] px-2.5 py-2">
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    placeholder="Filter document ID..."
                    value={docSearch}
                    onChange={(e) => setDocSearch(e.target.value)}
                    className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-main)] py-1.5 pr-2.5 pl-8 text-xs text-[var(--text-main)] placeholder:text-[var(--text-muted)] focus:border-[#e86c3a] focus:bg-[var(--input-bg)] focus:outline-none"
                  />
                </div>
              </div>

              <div className="max-h-[340px] space-y-0.5 overflow-y-auto p-2 lg:max-h-[490px]">
                {filteredDocuments.length === 0 ? (
                  <p className="py-10 text-center text-xs text-[var(--text-muted)]">
                    {loadingDocs
                      ? "Loading documents..."
                      : "No documents found."}
                  </p>
                ) : (
                  filteredDocuments.map((doc) => {
                    const active = selectedDoc?.id === doc.id;
                    return (
                      <div
                        key={doc.id}
                        className={`group flex items-center justify-between gap-1 rounded-xl px-2.5 py-1.5 transition-colors ${
                          active
                            ? "bg-[#e6f3fe] text-sky-800 dark:bg-sky-500/15 dark:text-sky-200"
                            : "text-[var(--text-main)] hover:bg-black/[0.03] dark:hover:bg-white/[0.04]"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleSelectDocument(doc)}
                          className="flex min-h-[34px] min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
                        >
                          <FileJson
                            className={`h-3.5 w-3.5 shrink-0 ${
                              active
                                ? "text-sky-600 dark:text-sky-300"
                                : "text-[var(--text-muted)]"
                            }`}
                            aria-hidden="true"
                          />
                          <span className="truncate font-mono text-xs">
                            {doc.id}
                          </span>
                        </button>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            disabled={deletingDocId === doc.id}
                            onClick={() => void handleDeleteDocument(doc)}
                            aria-label={`Delete document ${doc.id}`}
                            className="cursor-pointer rounded-lg p-1 text-[var(--text-muted)] opacity-70 transition-colors hover:bg-red-50 hover:text-red-600 group-hover:opacity-100 dark:hover:bg-red-500/15 dark:hover:text-red-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          {active ? (
                            <ChevronRight
                              className="h-3.5 w-3.5 text-sky-600 dark:text-sky-300"
                              aria-hidden="true"
                            />
                          ) : null}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Column 3: Document Fields & JSON Inspector */}
            <div className="flex flex-col lg:col-span-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-color)] px-3.5 py-2.5">
                <span className="truncate font-mono text-xs font-semibold text-[var(--text-main)]">
                  {selectedDoc ? selectedDoc.id : "Document inspector"}
                </span>

                {selectedDoc ? (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setInspectorMode("tree")}
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium ${
                        inspectorMode === "tree"
                          ? "bg-[#262626] text-white dark:bg-zinc-100 dark:text-zinc-900"
                          : "text-[var(--text-muted)] hover:text-[var(--text-main)]"
                      }`}
                    >
                      <ListTree className="h-3 w-3" aria-hidden="true" />
                      <span>Tree</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setInspectorMode("json")}
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium ${
                        inspectorMode === "json"
                          ? "bg-[#262626] text-white dark:bg-zinc-100 dark:text-zinc-900"
                          : "text-[var(--text-muted)] hover:text-[var(--text-main)]"
                      }`}
                    >
                      <Code2 className="h-3 w-3" aria-hidden="true" />
                      <span>JSON</span>
                    </button>
                    <button
                      type="button"
                      onClick={startEditDocument}
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium ${
                        inspectorMode === "edit"
                          ? "bg-[#e86c3a] text-white"
                          : "text-[var(--text-muted)] hover:text-[var(--text-main)]"
                      }`}
                    >
                      <Pencil className="h-3 w-3" aria-hidden="true" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyDoc}
                      aria-label="Copy document JSON"
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-[var(--text-muted)] hover:bg-black/[0.04] hover:text-[var(--text-main)] dark:hover:bg-white/[0.05]"
                    >
                      {copiedDoc ? (
                        <Check className="h-3 w-3 text-[#22c55e]" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                    </button>
                  </div>
                ) : null}
              </div>

              <div className="max-h-[420px] flex-1 overflow-y-auto p-3 lg:max-h-[540px]">
                {!selectedDoc ? (
                  <p className="py-12 text-center text-xs text-[var(--text-muted)]">
                    Select a document to inspect its fields and data.
                  </p>
                ) : inspectorMode === "edit" ? (
                  <div className="space-y-3">
                    <Textarea
                      aria-label="Edit document JSON"
                      rows={14}
                      className="font-mono text-xs"
                      value={editJsonBody}
                      onChange={(e) => setEditJsonBody(e.target.value)}
                    />
                    <div className="flex items-center justify-end gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setInspectorMode("tree")}
                        disabled={savingEdit}
                      >
                        Cancel
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        loading={savingEdit}
                        onClick={() => void handleSaveEdit()}
                      >
                        Save changes
                      </Button>
                    </div>
                  </div>
                ) : inspectorMode === "json" ? (
                  <pre className="overflow-x-auto rounded-xl bg-[#191919] p-3.5 font-mono text-xs leading-relaxed text-zinc-100">
                    <code>{JSON.stringify(selectedDoc, null, 2)}</code>
                  </pre>
                ) : (
                  <div className="space-y-1">
                    {Object.entries(selectedDoc.data).length === 0 ? (
                      <p className="py-6 text-center text-xs text-[var(--text-muted)]">
                        Empty document object {"{}"}.
                      </p>
                    ) : (
                      Object.entries(selectedDoc.data).map(([k, v]) => (
                        <JsonTreeNode key={k} fieldKey={k} value={v} />
                      ))
                    )}
                    <div className="mt-4 border-t border-[var(--border-color)] pt-3 text-[11px] tabular-nums text-[var(--text-muted)]">
                      <div>
                        Created: {new Date(selectedDoc.createdAt).toLocaleString()}
                      </div>
                      <div>
                        Updated: {new Date(selectedDoc.updatedAt).toLocaleString()}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </Card>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Insert JSON document"
        description="Creates a document via the owner admin explorer using the same payload validator as public v1 APIs."
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => setCreateOpen(false)}
              disabled={creating}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="create-doc-form"
              variant="primary"
              loading={creating}
            >
              Save document
            </Button>
          </>
        }
      >
        <form
          id="create-doc-form"
          onSubmit={handleCreateDocument}
          className="space-y-4"
        >
          {createError ? (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-200"
            >
              {createError}
            </div>
          ) : null}

          <Input
            label="Collection name"
            placeholder="posts"
            value={newCollectionName}
            onChange={(e) => setNewCollectionName(e.target.value)}
            required
          />

          <Input
            label="Custom document ID (optional)"
            placeholder="Leave blank to auto-generate"
            value={newDocId}
            onChange={(e) => setNewDocId(e.target.value)}
          />

          <Textarea
            label="JSON data"
            rows={7}
            className="font-mono text-xs"
            value={newJsonBody}
            onChange={(e) => setNewJsonBody(e.target.value)}
            required
          />
        </form>
      </Modal>
    </div>
  );
}
