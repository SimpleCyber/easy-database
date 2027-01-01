"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Code2,
  Database,
  Globe,
  Image as ImageIcon,
  RefreshCw,
  Shield,
  Smartphone,
  Users,
} from "lucide-react";
import type {
  CollectionMeta,
  ProjectRecord,
  PublicApiKey,
  PublicProjectUser,
  UploadRecord,
} from "@/lib/types";
import { AppShell } from "@/components/layout/AppShell";
import { Badge, Button, Card, Tabs, type TabItem } from "@/components/ui";
import { IntegrationTab } from "@/components/projects/IntegrationTab";
import { DataExplorerTab } from "@/components/projects/DataExplorerTab";
import { AuthenticationTab } from "@/components/projects/AuthenticationTab";
import { UploadsTab } from "@/components/projects/UploadsTab";
import { SecurityKeysTab } from "@/components/projects/SecurityKeysTab";

export type ProjectTabId =
  | "integration"
  | "data"
  | "auth"
  | "uploads"
  | "security";

export interface ProjectDetailClientProps {
  initialProject: ProjectRecord;
  initialApiKeys: PublicApiKey[];
  initialCollections: CollectionMeta[];
  initialUploads: UploadRecord[];
  initialUsers?: PublicProjectUser[];
  ownerEmail: string;
}

export function ProjectDetailClient({
  initialProject,
  initialApiKeys,
  initialCollections,
  initialUploads,
  initialUsers = [],
  ownerEmail,
}: ProjectDetailClientProps) {
  const [project, setProject] = useState<ProjectRecord>(initialProject);
  const [apiKeys, setApiKeys] = useState<PublicApiKey[]>(initialApiKeys);
  const [collections, setCollections] =
    useState<CollectionMeta[]>(initialCollections);
  const [uploads, setUploads] = useState<UploadRecord[]>(initialUploads);
  const [users, setUsers] = useState<PublicProjectUser[]>(initialUsers);
  const [activeTab, setActiveTab] = useState<ProjectTabId>("integration");
  const [refreshing, setRefreshing] = useState(false);

  async function refreshProjectDetail() {
    setRefreshing(true);
    try {
      const res = await fetch(`/api/admin/projects/${project.id}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        return;
      }
      const payload = (await res.json()) as {
        project?: ProjectRecord;
        apiKeys?: PublicApiKey[];
        collections?: CollectionMeta[];
        recentUploads?: UploadRecord[];
        users?: PublicProjectUser[];
      };
      if (payload.project) {
        setProject(payload.project);
      }
      if (payload.apiKeys) {
        setApiKeys(payload.apiKeys);
      }
      if (payload.collections) {
        setCollections(payload.collections);
      }
      if (payload.recentUploads) {
        setUploads(payload.recentUploads);
      }
      if (payload.users) {
        setUsers(payload.users);
      }
    } finally {
      setRefreshing(false);
    }
  }

  const activeKeysCount = apiKeys.filter((k) => k.status === "active").length;

  const tabs: TabItem<ProjectTabId>[] = [
    {
      id: "integration",
      label: "Integration",
      icon: <Code2 className="h-4 w-4" />,
    },
    {
      id: "data",
      label: "Data Explorer",
      icon: <Database className="h-4 w-4" />,
      badge: project.stats.documentsCount,
    },
    {
      id: "auth",
      label: "Authentication",
      icon: <Users className="h-4 w-4" />,
      badge: users.length,
    },
    {
      id: "uploads",
      label: "Uploads",
      icon: <ImageIcon className="h-4 w-4" />,
      badge: project.stats.uploadsCount,
    },
    {
      id: "security",
      label: "Security & Keys",
      icon: <Shield className="h-4 w-4" />,
      badge: activeKeysCount,
    },
  ];

  return (
    <AppShell
      ownerEmail={ownerEmail}
      breadcrumb={
        <span className="font-medium text-[var(--text-main)]">
          {project.name}
        </span>
      }
    >
      <div className="space-y-6">
        {/* Top Navigation & Project Header */}
        <div className="space-y-4">
          <Link
            href="/"
            className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-main)] sm:text-sm"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back to Dashboard</span>
          </Link>

          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-base sm:text-lg font-semibold text-[var(--text-main)]">
                  {project.name}
                </h1>
                <Badge
                  variant={project.status === "active" ? "success" : "danger"}
                >
                  {project.status}
                </Badge>
                <Badge variant="default">{project.provider}</Badge>
              </div>
              <p className="font-mono text-xs text-[var(--text-muted)]">
                {project.id}
              </p>
              {project.description ? (
                <p className="text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed">
                  {project.description}
                </p>
              ) : null}
              <div className="flex flex-wrap gap-2 pt-1">
                <Badge variant={project.security.web.enabled ? "info" : "default"}>
                  <Globe className="h-3 w-3" aria-hidden="true" />
                  <span>
                    Web:{" "}
                    {project.security.web.enabled
                      ? `${project.security.web.allowedOrigins.length} origin(s)`
                      : "disabled"}
                  </span>
                </Badge>
                <Badge
                  variant={
                    project.security.mobile.enabled ? "purple" : "default"
                  }
                >
                  <Smartphone className="h-3 w-3" aria-hidden="true" />
                  <span>
                    Mobile:{" "}
                    {project.security.mobile.enabled
                      ? `${project.security.mobile.allowedAppIds.length} app(s)`
                      : "disabled"}
                  </span>
                </Badge>
              </div>
            </div>

            <Button
              variant="secondary"
              size="sm"
              loading={refreshing}
              onClick={() => void refreshProjectDetail()}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            >
              Sync project
            </Button>
          </div>
        </div>

        {/* HelpDeck-style KPI Summary Strip */}
        <Card className="overflow-hidden">
          <div className="grid grid-cols-2 divide-y divide-[var(--border-color)] sm:grid-cols-5 sm:divide-x sm:divide-y-0">
            <div className="p-4 sm:px-5">
              <p className="text-xs text-[var(--text-muted)]">Collections</p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-[var(--text-main)]">
                {project.stats.collectionsCount}
              </p>
            </div>
            <div className="p-4 sm:px-5">
              <p className="text-xs text-[var(--text-muted)]">Documents</p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-[var(--text-main)]">
                {project.stats.documentsCount}
              </p>
            </div>
            <div className="p-4 sm:px-5">
              <p className="text-xs text-[var(--text-muted)]">Uploads</p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-[var(--text-main)]">
                {project.stats.uploadsCount}
              </p>
            </div>
            <div className="p-4 sm:px-5">
              <p className="text-xs text-[var(--text-muted)]">API Requests</p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-[var(--text-main)]">
                {project.stats.apiRequestsTotal}
              </p>
            </div>
            <div className="col-span-2 p-4 sm:col-span-1 sm:px-5">
              <p className="text-xs text-[var(--text-muted)]">Active Keys</p>
              <p className="mt-1 flex items-center gap-2 text-2xl font-bold tabular-nums text-[var(--text-main)]">
                <span>{activeKeysCount}</span>
                <span
                  className="h-2 w-2 rounded-full bg-[#22c55e]"
                  aria-hidden="true"
                />
              </p>
            </div>
          </div>
        </Card>

        {/* Segmented Tab Switcher */}
        <div className="flex items-center justify-between gap-3">
          <Tabs items={tabs} activeId={activeTab} onChange={setActiveTab} />
        </div>

        {/* Tab Panels */}
        <div>
          {activeTab === "integration" ? (
            <IntegrationTab project={project} apiKeys={apiKeys} />
          ) : null}

          {activeTab === "data" ? (
            <DataExplorerTab
              projectId={project.id}
              initialCollections={collections}
              onDataMutated={() => void refreshProjectDetail()}
            />
          ) : null}

          {activeTab === "auth" ? (
            <AuthenticationTab
              projectId={project.id}
              apiKeys={apiKeys}
              initialUsers={users}
              onUsersMutated={() => void refreshProjectDetail()}
            />
          ) : null}

          {activeTab === "uploads" ? (
            <UploadsTab
              projectId={project.id}
              initialUploads={uploads}
              onUploadsMutated={() => void refreshProjectDetail()}
            />
          ) : null}

          {activeTab === "security" ? (
            <SecurityKeysTab
              project={project}
              apiKeys={apiKeys}
              onProjectUpdated={setProject}
              onApiKeysUpdated={setApiKeys}
            />
          ) : null}
        </div>
      </div>
    </AppShell>
  );
}
