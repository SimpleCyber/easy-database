"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowUpRight,
  Database,
  FileJson,
  FolderKanban,
  Globe,
  Image as ImageIcon,
  Layers,
  Plus,
  RefreshCw,
  Search,
  Smartphone,
} from "lucide-react";
import type { AppMeta, ProjectRecord } from "@/lib/types";
import { AppShell } from "@/components/layout/AppShell";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  StatCard,
} from "@/components/ui";
import { CreateProjectModal } from "@/components/dashboard/CreateProjectModal";

export interface DashboardClientProps {
  initialMeta: AppMeta;
  initialProjects: ProjectRecord[];
  ownerEmail: string;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "0 B";
  }
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value >= 10 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

function ProjectSparkline({ active, requests }: { active: boolean; requests: number }) {
  const hasActivity = requests > 0;
  const strokeColor = !active
    ? "#a1a1aa"
    : hasActivity
      ? "#38bdf8"
      : "#93c5fd";

  return (
    <svg
      viewBox="0 0 220 44"
      className="h-11 w-full overflow-visible"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`spark-${hasActivity ? "on" : "off"}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={strokeColor} stopOpacity="0.22" />
          <stop offset="100%" stopColor={strokeColor} stopOpacity="0" />
        </linearGradient>
      </defs>
      {hasActivity ? (
        <>
          <path
            d="M 0 38 L 65 38 C 85 38, 95 10, 115 10 C 135 10, 145 38, 170 38 L 220 38 L 220 44 L 0 44 Z"
            fill={`url(#spark-${hasActivity ? "on" : "off"})`}
          />
          <path
            d="M 0 38 L 65 38 C 85 38, 95 10, 115 10 C 135 10, 145 38, 170 38 L 220 38"
            fill="none"
            stroke={strokeColor}
            strokeWidth="2"
            strokeLinecap="round"
          />
        </>
      ) : (
        <line
          x1="0"
          y1="38"
          x2="220"
          y2="38"
          stroke={strokeColor}
          strokeWidth="1.75"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

export function DashboardClient({
  initialMeta,
  initialProjects,
  ownerEmail,
}: DashboardClientProps) {
  const [prevInitial, setPrevInitial] = useState({
    initialMeta,
    initialProjects,
  });
  const [meta, setMeta] = useState<AppMeta>(initialMeta);
  const [projects, setProjects] = useState<ProjectRecord[]>(initialProjects);

  if (
    prevInitial.initialMeta !== initialMeta ||
    prevInitial.initialProjects !== initialProjects
  ) {
    setPrevInitial({ initialMeta, initialProjects });
    setMeta(initialMeta);
    setProjects(initialProjects);
  }
  const [searchQuery, setSearchQuery] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return projects;
    }
    return projects.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q)
    );
  }, [projects, searchQuery]);

  async function refreshOverview() {
    setRefreshing(true);
    setRefreshError(null);
    try {
      const response = await fetch("/api/admin/overview", {
        cache: "no-store",
      });
      if (!response.ok) {
        setRefreshError("Could not refresh dashboard metrics.");
        return;
      }
      const payload = (await response.json()) as {
        meta?: AppMeta;
        projects?: ProjectRecord[];
      };
      if (payload.meta) {
        setMeta(payload.meta);
      }
      if (payload.projects) {
        setProjects(payload.projects);
      }
    } catch {
      setRefreshError("Network error while refreshing overview.");
    } finally {
      setRefreshing(false);
    }
  }

  function handleProjectCreated(project: ProjectRecord) {
    setProjects((prev) => [project, ...prev]);
    setMeta((prev) => ({
      ...prev,
      activeProjectCount: prev.activeProjectCount + 1,
      totalProjectsCreated: prev.totalProjectsCreated + 1,
    }));
  }

  return (
    <AppShell
      ownerEmail={ownerEmail}
      headerActions={
        <Button
          variant="primary"
          size="sm"
          onClick={() => setCreateOpen(true)}
          leftIcon={<Plus className="h-4 w-4" />}
        >
          <span className="hidden sm:inline">New Project</span>
          <span className="sm:hidden">New</span>
        </Button>
      }
    >
      <div className="space-y-6">
        {/* Top Greeting & Actions Bar */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-semibold text-[var(--text-main)]">
              Projects
            </h1>
            <p className="mt-1 max-w-[65ch] text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed">
              Manage your databases, domain rules, and image uploads.{" "}
              <span className="font-medium tabular-nums text-[var(--text-main)]">
                {meta.activeProjectCount}
              </span>{" "}
              active projects and{" "}
              <span className="font-medium tabular-nums text-[var(--text-main)]">
                {meta.totalApiRequests}
              </span>{" "}
              API requests recorded.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              loading={refreshing}
              onClick={refreshOverview}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            >
              Refresh
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setCreateOpen(true)}
              leftIcon={<Plus className="h-4 w-4" />}
            >
              Create project
            </Button>
          </div>
        </div>

        {refreshError ? (
          <div
            role="alert"
            className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200 sm:text-sm"
          >
            {refreshError}
          </div>
        ) : null}

        {/* Global Firestore app/meta Stats */}
        <section
          aria-label="Global storage metrics"
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          <StatCard
            label="Active Projects"
            value={meta.activeProjectCount}
            sublabel={`${meta.totalProjectsCreated} total created`}
            accent="emerald"
            icon={<FolderKanban className="h-4 w-4" />}
          />
          <StatCard
            label="Documents"
            value={meta.totalDocumentsCount}
            sublabel={`${meta.totalDocumentsCreated} total created`}
            accent="sky"
            icon={<FileJson className="h-4 w-4" />}
          />
          <StatCard
            label="Collections"
            value={meta.totalCollectionsCreated}
            sublabel="Across all projects"
            accent="violet"
            icon={<Layers className="h-4 w-4" />}
          />
          <StatCard
            label="Uploads & Traffic"
            value={`${meta.totalUploadsCount} images`}
            sublabel={`${formatBytes(meta.totalUploadBytes)} stored`}
            accent="amber"
            icon={<Activity className="h-4 w-4" />}
          />
        </section>

        {/* Search & Projects Grid */}
        <section className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-sm font-semibold text-[var(--text-main)] tabular-nums">
              All Projects ({filteredProjects.length})
            </h2>
            <div className="w-full sm:max-w-xs">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                  aria-hidden="true"
                />
                <Input
                  aria-label="Search projects"
                  placeholder="Filter by name, slug, or ID..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9"
                />
              </div>
            </div>
          </div>

          {filteredProjects.length === 0 ? (
            <EmptyState
              icon={<Database className="h-5 w-5" />}
              title={
                projects.length === 0
                  ? "No projects yet"
                  : "No matching projects"
              }
              description={
                projects.length === 0
                  ? "Create your first dummy project to generate isolated Firestore collections, API keys, domain restrictions, and Cloudinary upload endpoints."
                  : "Try clearing or changing your search filter."
              }
              action={
                projects.length === 0 ? (
                  <Button
                    variant="primary"
                    onClick={() => setCreateOpen(true)}
                    leftIcon={<Plus className="h-4 w-4" />}
                  >
                    Create first project
                  </Button>
                ) : (
                  <Button
                    variant="secondary"
                    onClick={() => setSearchQuery("")}
                  >
                    Clear filter
                  </Button>
                )
              }
            />
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredProjects.map((project) => (
                <Link
                  key={project.id}
                  href={`/projects/${project.id}`}
                  className="group block focus:outline-none"
                >
                  <Card
                    interactive
                    className="flex h-full flex-col justify-between p-4 sm:p-5 group-focus-visible:ring-2 group-focus-visible:ring-[#e86c3a]"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-black/[0.04] text-[var(--text-main)] dark:bg-white/[0.06]">
                            <Database className="h-4 w-4" aria-hidden="true" />
                          </span>
                          <div className="min-w-0">
                            <h3 className="truncate text-sm font-semibold text-[var(--text-main)] group-hover:text-[#e86c3a]">
                              {project.name}
                            </h3>
                            <p className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                              {project.id}
                            </p>
                          </div>
                        </div>

                        <Badge
                          variant={
                            project.status === "active" ? "success" : "danger"
                          }
                        >
                          {project.status}
                        </Badge>
                      </div>

                      {project.description ? (
                        <p className="mt-2.5 line-clamp-1 text-xs text-[var(--text-muted)]">
                          {project.description}
                        </p>
                      ) : null}

                      <div className="mt-4">
                        <ProjectSparkline
                          active={project.status === "active"}
                          requests={project.stats.apiRequestsTotal}
                        />
                      </div>
                    </div>

                    <div className="mt-3 space-y-3 border-t border-[var(--border-color)] pt-3">
                      <div className="flex items-center justify-between text-xs tabular-nums">
                        <span className="font-semibold text-[var(--text-main)]">
                          {project.stats.documentsCount}{" "}
                          <span className="font-normal text-[var(--text-muted)]">
                            docs
                          </span>
                        </span>
                        <span className="flex items-center gap-3 text-[var(--text-muted)]">
                          <span>{project.stats.collectionsCount} collections</span>
                          <span className="inline-flex items-center gap-1">
                            <ImageIcon className="h-3 w-3" aria-hidden="true" />
                            {project.stats.uploadsCount}
                          </span>
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <div className="flex flex-wrap gap-1.5">
                          {project.security.web.enabled ? (
                            <Badge variant="info">
                              <Globe className="h-3 w-3" aria-hidden="true" />
                              <span>
                                Web ({project.security.web.allowedOrigins.length})
                              </span>
                            </Badge>
                          ) : null}
                          {project.security.mobile.enabled ? (
                            <Badge variant="purple">
                              <Smartphone
                                className="h-3 w-3"
                                aria-hidden="true"
                              />
                              <span>
                                Mobile (
                                {project.security.mobile.allowedAppIds.length})
                              </span>
                            </Badge>
                          ) : null}
                        </div>

                        <span className="inline-flex items-center gap-1 text-xs font-medium tabular-nums text-[var(--text-muted)] group-hover:text-[#e86c3a]">
                          <span>{project.stats.apiRequestsTotal} reqs</span>
                          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </span>
                      </div>
                    </div>
                  </Card>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>

      <CreateProjectModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onProjectCreated={handleProjectCreated}
      />
    </AppShell>
  );
}
