"use client";

import React, { useState, useSyncExternalStore } from "react";
import {
  Check,
  Copy,
  Database,
  Globe,
  Info,
  Smartphone,
  Sparkles,
} from "lucide-react";
import type { ProjectRecord, PublicApiKey } from "@/lib/types";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  CodeBlock,
} from "@/components/ui";

export interface IntegrationTabProps {
  project: ProjectRecord;
  apiKeys: PublicApiKey[];
}

const subscribeNoop = () => () => {};
const getClientOrigin = () =>
  typeof window !== "undefined" && window.location?.origin
    ? window.location.origin
    : "https://your-easydb-host.com";
const getServerOrigin = () => "https://your-easydb-host.com";

export function IntegrationTab({ project, apiKeys }: IntegrationTabProps) {
  const origin = useSyncExternalStore(
    subscribeNoop,
    getClientOrigin,
    getServerOrigin
  );
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const basePath = `${origin}/api/v1/projects/${project.id}`;
  const firstWebKey = apiKeys.find(
    (k) => k.scope === "web" && k.status === "active"
  );
  const firstMobileKey = apiKeys.find(
    (k) => k.scope === "mobile" && k.status === "active"
  );

  const webKeyPlaceholder = firstWebKey
    ? `${firstWebKey.prefix}...${firstWebKey.last4}`
    : "ed_web_YOUR_WEB_API_KEY";
  const mobileKeyPlaceholder = firstMobileKey
    ? `${firstMobileKey.prefix}...${firstMobileKey.last4}`
    : "ed_mob_YOUR_MOBILE_API_KEY";
  const sampleOrigin =
    project.security.web.allowedOrigins[0] ?? "http://localhost:3000";
  const sampleAppId =
    project.security.mobile.allowedAppIds[0] ?? "com.example.myapp";

  const aiIntegrationPrompt = `Integrate EasyDB as the backend database & image storage for this app.

Project Details:
- Base URL: ${basePath}
- Project ID: ${project.id}
- API Key Header: X-API-Key: ${webKeyPlaceholder} (store in .env as NEXT_PUBLIC_EASYDB_API_KEY or server env EASYDB_API_KEY)
${project.security.mobile.enabled ? `- Mobile App ID Header: X-Mobile-App-Id: ${sampleAppId}\n` : ""}- Allowed Web Origins: ${project.security.web.allowedOrigins.join(", ") || "Configured in Security & Keys"}

Available Endpoints:
1. List collections: GET ${basePath}/collections
2. List/query documents: GET ${basePath}/collections/:collection/documents?limit=20&offset=0&orderBy=createdAt
   (optional filter: &filterField=status&filterValue=active)
3. Save any JSON data (auto ID or custom id): POST ${basePath}/collections/:collection/documents
   Body: any JSON object (e.g. { "title": "Hello", "count": 1 }) or { "id": "custom-id", "data": { ... } }
4. Get / Replace / Update / Delete single document:
   GET | PUT | PATCH | DELETE ${basePath}/collections/:collection/documents/:docId
5. Upload image (Cloudinary): POST ${basePath}/uploads (multipart/form-data with "file" and optional "folder")
6. Authentication (Email/Password & Google):
   - Sign up: POST ${basePath}/auth/signup ({ email, password, displayName? }) -> { user, token }
   - Log in: POST ${basePath}/auth/login ({ email, password }) -> { user, token }
   - Google Sign-In: POST ${basePath}/auth/google ({ idToken }) -> { user, token }
   - Current user: GET ${basePath}/auth/me (Header: Authorization: Bearer <token>) -> { user }

Create a reusable lib/easydb.ts helper with collection(name) CRUD methods, auth (signup, login, google, me), and uploadImage(file, folder) using fetch and env vars.`;

  const miniSdkSnippet = `// lib/easydb.ts — Drop-in Firebase-style helper for any Next.js / React / JS app
const BASE_URL = "${basePath}";
const API_KEY = process.env.NEXT_PUBLIC_EASYDB_API_KEY ?? "${webKeyPlaceholder}";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(\`\${BASE_URL}\${path}\`, {
    ...init,
    headers: {
      "X-API-Key": API_KEY,
      ...(init?.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...(init?.headers ?? {}),
    },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message ?? "EasyDB request failed");
  return data as T;
}

export const easydb = {
  collection(name: string) {
    const col = encodeURIComponent(name);
    return {
      // Save any normal JSON object (auto-generates ID, or pass customId)
      add: (data: Record<string, unknown>, customId?: string) =>
        request<{ document: { id: string; data: Record<string, unknown> } }>(
          \`/collections/\${col}/documents\`,
          {
            method: "POST",
            body: JSON.stringify(customId ? { id: customId, data } : data),
          }
        ),
      list: (limit = 50) =>
        request<{ documents: Array<{ id: string; data: Record<string, unknown> }>; total: number }>(
          \`/collections/\${col}/documents?limit=\${limit}\`
        ),
      get: (docId: string) =>
        request<{ document: { id: string; data: Record<string, unknown> } }>(
          \`/collections/\${col}/documents/\${encodeURIComponent(docId)}\`
        ),
      update: (docId: string, data: Record<string, unknown>) =>
        request<{ document: { id: string; data: Record<string, unknown> } }>(
          \`/collections/\${col}/documents/\${encodeURIComponent(docId)}\`,
          { method: "PATCH", body: JSON.stringify({ data }) }
        ),
      remove: (docId: string) =>
        request<{ deleted: boolean }>(
          \`/collections/\${col}/documents/\${encodeURIComponent(docId)}\`,
          { method: "DELETE" }
        ),
    };
  },
  uploadImage: (file: File, folder = "uploads") => {
    const form = new FormData();
    form.append("file", file);
    form.append("folder", folder);
    return request<{ upload: { url: string; publicId: string } }>("/uploads", {
      method: "POST",
      body: form,
    });
  },
  auth: {
    signup: (email: string, password: string, displayName?: string) =>
      request<{ user: Record<string, unknown>; token: string }>("/auth/signup", {
        method: "POST",
        body: JSON.stringify({ email, password, displayName }),
      }),
    login: (email: string, password: string) =>
      request<{ user: Record<string, unknown>; token: string }>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      }),
    google: (idToken: string) =>
      request<{ user: Record<string, unknown>; token: string }>("/auth/google", {
        method: "POST",
        body: JSON.stringify({ idToken }),
      }),
    me: (token: string) =>
      request<{ user: Record<string, unknown> }>("/auth/me", {
        headers: { Authorization: \`Bearer \${token}\` },
      }),
  },
};

// Example usage anywhere in your app:
// await easydb.collection("users").add({ name: "Satyam", role: "admin" });
// const { documents } = await easydb.collection("users").list();
// const { upload } = await easydb.uploadImage(file, "avatars");`;

  const webFetchSnippet = `// Save any JSON data directly (POST /collections/:collection/documents)
const res = await fetch("${basePath}/collections/posts/documents", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-API-Key": "${webKeyPlaceholder}",
  },
  body: JSON.stringify({
    title: "Hello from EasyDB",
    views: 1,
    published: true,
  }),
});

const { document } = await res.json();`;

  const mobileFetchSnippet = `// React Native / Mobile App Fetch
const res = await fetch("${basePath}/collections/posts/documents?limit=20", {
  method: "GET",
  headers: {
    "X-API-Key": "${mobileKeyPlaceholder}",
    "X-Mobile-App-Id": "${sampleAppId}",
  },
});

const { documents, total } = await res.json();`;

  const uploadSnippet = `// Cloudinary Picture Upload via EasyDB
const formData = new FormData();
formData.append("file", selectedImageFile);
formData.append("folder", "avatars");

const res = await fetch("${basePath}/uploads", {
  method: "POST",
  headers: {
    "X-API-Key": "${webKeyPlaceholder}",
  },
  body: formData,
});

const { upload } = await res.json();`;

  const curlSnippet = `curl -X GET "${basePath}/collections" \\
  -H "Origin: ${sampleOrigin}" \\
  -H "X-API-Key: ${webKeyPlaceholder}"`;

  const endpoints = [
    {
      method: "GET",
      path: `/api/v1/projects/${project.id}/collections`,
      purpose: "List all collections & counts in this project",
    },
    {
      method: "GET",
      path: `/api/v1/projects/${project.id}/collections/:collection/documents`,
      purpose: "Query documents (limit, offset, filterField, filterValue, orderBy)",
    },
    {
      method: "POST",
      path: `/api/v1/projects/${project.id}/collections/:collection/documents`,
      purpose: "Save any JSON data (auto ID, or { id, data })",
    },
    {
      method: "GET / PUT / PATCH / DELETE",
      path: `/api/v1/projects/${project.id}/collections/:collection/documents/:docId`,
      purpose: "Read, replace, partial-update, or delete a single document",
    },
    {
      method: "GET / POST",
      path: `/api/v1/projects/${project.id}/uploads`,
      purpose: "List or upload multipart images to Cloudinary",
    },
    {
      method: "POST",
      path: `/api/v1/projects/${project.id}/auth/signup`,
      purpose: "Register an email/password user and return a JWT",
    },
    {
      method: "POST",
      path: `/api/v1/projects/${project.id}/auth/login`,
      purpose: "Sign in with email/password and return a JWT",
    },
    {
      method: "POST",
      path: `/api/v1/projects/${project.id}/auth/google`,
      purpose: "Sign in with a Google / Firebase ID token and return a JWT",
    },
    {
      method: "GET",
      path: `/api/v1/projects/${project.id}/auth/me`,
      purpose: "Verify Bearer token and return the current user",
    },
  ];

  async function handleCopyPrompt() {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(aiIntegrationPrompt);
        setCopiedPrompt(true);
        setTimeout(() => setCopiedPrompt(false), 1800);
      }
    } catch {
      // Ignore clipboard failures
    }
  }

  return (
    <div className="space-y-6">
      {/* Scope & v1 boundaries */}
      <div className="flex items-start gap-3 rounded-2xl border border-sky-200 bg-[#e6f3fe]/70 p-4 text-xs text-sky-900 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-200 sm:text-sm">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />
        <div>
          <p className="font-semibold text-sky-950 dark:text-sky-100">
            Database CRUD, Authentication &amp; Cloudinary Uploads API (v1)
          </p>
          <p className="mt-1 leading-relaxed text-sky-900/85 dark:text-sky-200/90">
            Save any JSON data, authenticate users (Email/Password &amp;
            Google), and upload images. Every request requires a project-scoped{" "}
            <code className="rounded bg-white/70 px-1.5 py-0.5 font-mono text-xs dark:bg-sky-950/80">
              X-API-Key
            </code>{" "}
            plus either an allowed web{" "}
            <code className="rounded bg-white/70 px-1.5 py-0.5 font-mono text-xs dark:bg-sky-950/80">
              Origin
            </code>{" "}
            or mobile{" "}
            <code className="rounded bg-white/70 px-1.5 py-0.5 font-mono text-xs dark:bg-sky-950/80">
              X-Mobile-App-Id
            </code>
            .
          </p>
        </div>
      </div>

      {/* Copy-Paste AI Integration Prompt */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#e86c3a]" aria-hidden="true" />
              <span>Copy-Paste AI Integration Prompt</span>
            </CardTitle>
            <CardDescription>
              Paste this prompt into Cursor, Claude, ChatGPT, or Antigravity in
              your dummy app to auto-wire EasyDB.
            </CardDescription>
          </div>
          <Button
            variant="primary"
            size="sm"
            onClick={handleCopyPrompt}
            leftIcon={
              copiedPrompt ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )
            }
          >
            {copiedPrompt ? "Copied Prompt" : "Copy AI Prompt"}
          </Button>
        </CardHeader>
        <CardContent>
          <CodeBlock
            title="AI Integration Prompt"
            language="text"
            code={aiIntegrationPrompt}
            maxHeightClass="max-h-64"
          />
        </CardContent>
      </Card>

      {/* Drop-in Mini SDK */}
      <Card>
        <CardHeader>
          <CardTitle>Drop-in TypeScript / JS Helper (lib/easydb.ts)</CardTitle>
          <CardDescription>
            Copy this single file into any Next.js, React, or Vite project to
            save normal JSON data and upload images like Firebase.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <CodeBlock
            title="lib/easydb.ts"
            language="ts"
            code={miniSdkSnippet}
            maxHeightClass="max-h-80"
          />
        </CardContent>
      </Card>

      {/* Firestore Path Hierarchy (Firebase style) */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Database className="h-4 w-4 text-[#e86c3a]" aria-hidden="true" />
                <span>Firestore Storage Hierarchy</span>
              </CardTitle>
              <CardDescription>
                All records and counters for this project are isolated under{" "}
                <code className="font-mono text-xs text-[var(--text-main)]">
                  app/meta/projects/{project.id}
                </code>
              </CardDescription>
            </div>
            <Badge variant="success">{project.provider}</Badge>
          </div>
        </CardHeader>
        <CardContent>
          <div className="space-y-1.5 overflow-x-auto rounded-xl border border-[var(--border-color)] bg-[#191919] p-3.5 font-mono text-xs text-zinc-200">
            <div>app/meta</div>
            <div className="pl-4 text-emerald-300">
              └── projects/{project.id}
            </div>
            <div className="pl-10 text-zinc-400">
              ├── apiKeys/{"{keyId}"}
            </div>
            <div className="pl-10 text-zinc-400">
              ├── collections/{"{collection}"}/documents/{"{docId}"}
            </div>
            <div className="pl-10 text-zinc-400">
              ├── users/{"{userId}"}
            </div>
            <div className="pl-10 text-zinc-400">
              └── uploads/{"{uploadId}"}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Endpoint Reference (Supabase style) */}
      <Card>
        <CardHeader>
          <CardTitle>REST Endpoints</CardTitle>
          <CardDescription>
            Base URL:{" "}
            <code className="break-all font-mono text-xs text-[#e86c3a]">
              {basePath}
            </code>
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-left text-xs sm:text-sm">
              <thead className="border-b border-[var(--border-color)] bg-black/[0.02] text-[var(--text-muted)] dark:bg-white/[0.02]">
                <tr>
                  <th className="px-4 py-3 font-medium">Method</th>
                  <th className="px-4 py-3 font-medium">Path</th>
                  <th className="px-4 py-3 font-medium">Description</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-color)]">
                {endpoints.map((ep) => (
                  <tr
                    key={ep.path + ep.method}
                    className="hover:bg-black/[0.015] dark:hover:bg-white/[0.02]"
                  >
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-[#e86c3a] whitespace-nowrap">
                      {ep.method}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-[var(--text-main)] break-all">
                      {ep.path}
                    </td>
                    <td className="px-4 py-3 text-[var(--text-muted)]">
                      {ep.purpose}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Quickstart Snippets */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-main)]">
            <Globe className="h-4 w-4 text-sky-500" aria-hidden="true" />
            <span>Web Client (JavaScript / TypeScript)</span>
          </div>
          <CodeBlock
            title="Save JSON data"
            language="ts"
            code={webFetchSnippet}
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-main)]">
            <Smartphone className="h-4 w-4 text-violet-500" aria-hidden="true" />
            <span>Mobile App (React Native / Flutter / Expo)</span>
          </div>
          <CodeBlock
            title="Fetch documents"
            language="ts"
            code={mobileFetchSnippet}
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-main)]">
            <span>Cloudinary Image Upload</span>
          </div>
          <CodeBlock
            title="POST /uploads"
            language="ts"
            code={uploadSnippet}
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-main)]">
            <span>cURL Verification</span>
          </div>
          <CodeBlock
            title="Terminal test"
            language="bash"
            code={curlSnippet}
          />
        </div>
      </div>
    </div>
  );
}
