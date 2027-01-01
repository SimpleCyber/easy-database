# EasyDB — Personal Firebase & Supabase-Style Backend Console

EasyDB is a self-hosted Next.js database, security, and Cloudinary image-upload service built for quickly spinning up backends for personal projects and dummy websites.

---

## Features

- **Single-Email Google Authentication:** No public landing page. Every route (`/`, `/projects/[projectId]`) requires Firebase Google Sign-In and verifies `email_verified === true` against `ALLOWED_EMAIL` in `.env.local`, issuing `HttpOnly` `SameSite=Lax` session cookies.
- **Multi-Project Firestore `app/meta` Storage:** All projects, collections, JSON documents, API keys, uploads, and usage counters are stored under `app/meta/projects/{projectId}/...` with an extensible `StorageProvider` interface.
- **Save Any JSON Data (Firebase/MongoDB-style):** Create collections on the fly and store, query, update (`PUT` / `PATCH`), or delete any plain JSON object via REST APIs or the 3-column Firestore-style Data Explorer.
- **Per-Project Web & Mobile Security:**
  - Scoped API keys (`ed_web_...`, `ed_mob_...`) hashed with SHA-256 and verified in constant time.
  - Web domain restriction (`Origin` / `Referer` allowlist + non-wildcard CORS).
  - Mobile app restriction (`X-Mobile-App-Id` header allowlist).
  - Sliding-window rate limiting and payload depth/size/prototype-pollution guards.
- **Cloudinary Picture Uploads:** Multipart image upload endpoints protected by the same per-project API key and domain/mobile rules.
- **HelpDeck UI & Design System:** Warm Alabaster light mode + Matte Charcoal dark mode with Light/Dark/Auto switcher, responsive mobile layout, and copy-paste integration docs.

---

## Environment Setup

Copy `.env.example` to `.env.local` and fill in your credentials (never commit `.env.local`):

```env
ALLOWED_EMAIL=you@gmail.com
SESSION_SECRET=your-64-char-hex-secret

# Firebase Web Config
NEXT_PUBLIC_FIREBASE_API_KEY=...
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=...
NEXT_PUBLIC_FIREBASE_PROJECT_ID=...
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=...
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=...
NEXT_PUBLIC_FIREBASE_APP_ID=...
NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID=...

# Firebase Admin (either SERVICE_ACCOUNT_JSON or PROJECT_ID + CLIENT_EMAIL + PRIVATE_KEY)
FIREBASE_PROJECT_ID=...
FIREBASE_CLIENT_EMAIL=...
FIREBASE_PRIVATE_KEY="<your-service-account-private-key>"

# Storage Driver: "firestore" (live) or "memory" (local/test)
STORAGE_DRIVER=firestore

# Cloudinary
CLOUDINARY_CLOUD_NAME=...
CLOUDINARY_API_KEY=...
CLOUDINARY_API_SECRET=...
CLOUDINARY_UPLOAD_FOLDER=easydb
```

Run locally:

```bash
npm install
npm run dev
```

---

## REST API Reference (`v1`)

Base URL: `https://<your-easydb-host>/api/v1/projects/<projectId>`

Every request requires:
- `X-API-Key: ed_web_...` (or `ed_mob_...` for mobile)
- Web requests: `Origin` matching the project's allowed origins
- Mobile requests: `X-Mobile-App-Id` matching the project's allowed mobile app IDs

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/collections` | List all collections and document counts |
| `GET` | `/collections/:collection/documents` | Query documents (`limit`, `offset`, `filterField`, `filterValue`, `orderBy`) |
| `POST` | `/collections/:collection/documents` | Save any JSON object (auto ID, or `{ "id": "...", "data": { ... } }`) |
| `GET` | `/collections/:collection/documents/:docId` | Fetch a single document |
| `PUT` | `/collections/:collection/documents/:docId` | Replace a document's data |
| `PATCH` | `/collections/:collection/documents/:docId` | Partial-update fields in a document |
| `DELETE` | `/collections/:collection/documents/:docId` | Delete a document |
| `GET` | `/uploads` | List uploaded images |
| `POST` | `/uploads` | Upload multipart image (`file`, optional `folder`) to Cloudinary |

---

## Drop-In TypeScript / JS Helper (`lib/easydb.ts`)

Paste this into any Next.js, React, or Vite app to save normal JSON data and upload images:

```ts
const BASE_URL = `${process.env.NEXT_PUBLIC_EASYDB_URL}/api/v1/projects/${process.env.NEXT_PUBLIC_EASYDB_PROJECT_ID}`;
const API_KEY = process.env.NEXT_PUBLIC_EASYDB_API_KEY!;

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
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
      add: (data: Record<string, unknown>, customId?: string) =>
        request(`/collections/${col}/documents`, {
          method: "POST",
          body: JSON.stringify(customId ? { id: customId, data } : data),
        }),
      list: (limit = 50) =>
        request(`/collections/${col}/documents?limit=${limit}`),
      get: (docId: string) =>
        request(`/collections/${col}/documents/${encodeURIComponent(docId)}`),
      update: (docId: string, data: Record<string, unknown>) =>
        request(`/collections/${col}/documents/${encodeURIComponent(docId)}`, {
          method: "PATCH",
          body: JSON.stringify({ data }),
        }),
      remove: (docId: string) =>
        request(`/collections/${col}/documents/${encodeURIComponent(docId)}`, {
          method: "DELETE",
        }),
    };
  },
  uploadImage: (file: File, folder = "uploads") => {
    const form = new FormData();
    form.append("file", file);
    form.append("folder", folder);
    return request("/uploads", { method: "POST", body: form });
  },
};
```

---

## Copy-Paste AI Integration Prompt

You can also copy a project-specific version of this prompt directly from the **Integration** tab inside any project:

> "Integrate EasyDB as the backend database & image storage for this app. Use `BASE_URL` = `<your-easydb-url>/api/v1/projects/<projectId>` with header `X-API-Key: <your-api-key>` (stored in `.env`). Use `POST /collections/:collection/documents` to save any JSON object, `GET /collections/:collection/documents` to list/query, `GET|PUT|PATCH|DELETE /collections/:collection/documents/:docId` for single-doc operations, and `POST /uploads` (multipart `file` + `folder`) for Cloudinary image uploads. Create a reusable `lib/easydb.ts` helper."
