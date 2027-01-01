import { randomBytes } from "node:crypto";
import type {
  ApiKeyRecord,
  AppMeta,
  CollectionMeta,
  ProjectRecord,
  ProjectSecurityConfig,
  ProjectUserRecord,
  PublicProjectUser,
  StoredDocument,
  UploadRecord,
} from "@/lib/types";
import {
  ConflictError,
  StorageError,
  type CreateApiKeyInput,
  type CreateProjectInput,
  type CreateProjectUserInput,
  type CreateUploadRecordInput,
  type FirestoreBackend,
  type ListDocumentsOptions,
  type PaginatedDocuments,
  type StorageProvider,
  type UpdateProjectInput,
} from "@/lib/storage/types";
import { normalizeOrigin } from "@/lib/security/origin-guard";
import { validateDocumentData } from "@/lib/security/payload-validator";

const APP_META_PATH = "app/meta";
const PROJECTS_COLLECTION_PATH = "app/meta/projects";

const COLLECTION_NAME_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;
const DOC_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const QUERY_KEY_REGEX = /^[a-zA-Z0-9_.]{1,64}$/;
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function randomId(prefix: string, byteCount = 8): string {
  const token = randomBytes(byteCount)
    .toString("base64url")
    .replace(/[^a-zA-Z0-9]/g, "")
    .toLowerCase();
  const suffix = token.slice(0, 12).padEnd(12, "0");
  return `${prefix}${suffix}`;
}

function toSlug(raw: string): string {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug || "project";
}

function readOwnerEmailFallback(): string {
  const envEmail = process.env.ALLOWED_EMAIL?.trim().toLowerCase();
  return envEmail || "owner@localhost";
}

function createInitialAppMeta(ownerEmail: string, now: string): AppMeta {
  return {
    schemaVersion: 1,
    ownerEmail: ownerEmail.trim().toLowerCase(),
    totalProjectsCreated: 0,
    activeProjectCount: 0,
    totalCollectionsCreated: 0,
    totalDocumentsCreated: 0,
    totalDocumentsCount: 0,
    totalUploadsCount: 0,
    totalUploadBytes: 0,
    totalApiRequests: 0,
    createdAt: now,
    updatedAt: now,
  };
}

function normalizeAllowedOriginsList(origins: string[] | undefined): string[] {
  if (!origins) return [];
  const deduped = new Set<string>();
  for (const entry of origins) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const normalized = normalizeOrigin(trimmed);
    if (!normalized) {
      throw new StorageError(
        "VALIDATION_ERROR",
        400,
        `Invalid origin "${entry}". Must be an http/https origin without wildcards.`
      );
    }
    deduped.add(normalized);
  }
  return Array.from(deduped);
}

function normalizeAllowedAppIdsList(appIds: string[] | undefined): string[] {
  if (!appIds) return [];
  const deduped = new Set<string>();
  for (const entry of appIds) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    if (trimmed.length > 128) {
      throw new StorageError(
        "VALIDATION_ERROR",
        400,
        `Mobile app ID "${trimmed}" exceeds 128 characters.`
      );
    }
    deduped.add(trimmed);
  }
  return Array.from(deduped);
}

function assertSafeQueryKey(field: string, label: string): string {
  if (!QUERY_KEY_REGEX.test(field)) {
    throw new StorageError(
      "VALIDATION_ERROR",
      400,
      `Invalid ${label} "${field}".`
    );
  }
  const parts = field.split(".");
  for (const part of parts) {
    if (!part || FORBIDDEN_KEYS.has(part)) {
      throw new StorageError(
        "VALIDATION_ERROR",
        400,
        `Forbidden ${label} segment "${part}".`
      );
    }
  }
  return field;
}

function getSafeFieldValue(doc: StoredDocument, fieldPath: string): unknown {
  if (fieldPath === "id") return doc.id;
  if (fieldPath === "createdAt") return doc.createdAt;
  if (fieldPath === "updatedAt") return doc.updatedAt;

  const parts = fieldPath.split(".");
  let current: unknown = doc.data;
  for (const part of parts) {
    if (
      !part ||
      FORBIDDEN_KEYS.has(part) ||
      current === null ||
      typeof current !== "object" ||
      Array.isArray(current)
    ) {
      return undefined;
    }
    const rec = current as Record<string, unknown>;
    if (!Object.prototype.hasOwnProperty.call(rec, part)) {
      return undefined;
    }
    current = rec[part];
  }
  return current;
}

function getValueTypeRank(v: unknown): number {
  if (v === undefined || v === null) return 0;
  if (typeof v === "boolean") return 1;
  if (typeof v === "number") return 2;
  if (typeof v === "string") return 3;
  return 4;
}

function compareValues(a: unknown, b: unknown): number {
  const rankA = getValueTypeRank(a);
  const rankB = getValueTypeRank(b);
  if (rankA !== rankB) {
    return rankA - rankB;
  }
  switch (rankA) {
    case 0:
      return 0;
    case 1:
      return Number(a) - Number(b);
    case 2: {
      const na = a as number;
      const nb = b as number;
      if (Number.isNaN(na) && Number.isNaN(nb)) return 0;
      if (Number.isNaN(na)) return -1;
      if (Number.isNaN(nb)) return 1;
      return na < nb ? -1 : na > nb ? 1 : 0;
    }
    case 3: {
      const sa = a as string;
      const sb = b as string;
      return sa < sb ? -1 : sa > sb ? 1 : 0;
    }
    default: {
      const ja = JSON.stringify(a) ?? "";
      const jb = JSON.stringify(b) ?? "";
      return ja < jb ? -1 : ja > jb ? 1 : 0;
    }
  }
}

function validateCollection(collection: string): string {
  if (
    !COLLECTION_NAME_REGEX.test(collection) ||
    (collection.startsWith("__") && collection.endsWith("__"))
  ) {
    throw new StorageError(
      "VALIDATION_ERROR",
      400,
      `Invalid collection name "${collection}".`
    );
  }
  return collection;
}

function validateDocumentId(docId: string): string {
  if (!DOC_ID_REGEX.test(docId)) {
    throw new StorageError(
      "VALIDATION_ERROR",
      400,
      `Invalid document ID "${docId}".`
    );
  }
  return docId;
}

function sanitizeDataRecord(
  data: Record<string, unknown>
): Record<string, unknown> {
  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    throw new StorageError(
      "VALIDATION_ERROR",
      400,
      "Document data must be a plain JSON object."
    );
  }
  const clean: Record<string, unknown> = {};
  for (const key of Object.getOwnPropertyNames(data)) {
    if (FORBIDDEN_KEYS.has(key)) {
      throw new StorageError(
        "VALIDATION_ERROR",
        400,
        `Forbidden property key "${key}".`
      );
    }
    const val = data[key];
    if (val !== undefined) {
      clean[key] = sanitizeNestedValue(val);
    }
  }
  return clean;
}

function sanitizeNestedValue(val: unknown): unknown {
  if (val === null || typeof val !== "object") {
    return val;
  }
  if (Array.isArray(val)) {
    return val.map((item) => sanitizeNestedValue(item));
  }
  const obj = val as Record<string, unknown>;
  const clean: Record<string, unknown> = {};
  for (const key of Object.getOwnPropertyNames(obj)) {
    if (FORBIDDEN_KEYS.has(key)) {
      throw new StorageError(
        "VALIDATION_ERROR",
        400,
        `Forbidden property key "${key}".`
      );
    }
    const child = obj[key];
    if (child !== undefined) {
      clean[key] = sanitizeNestedValue(child);
    }
  }
  return clean;
}

export class FirestoreStorageProvider implements StorageProvider {
  constructor(private readonly backend: FirestoreBackend) {}

  private projectPath(projectId: string): string {
    return `${PROJECTS_COLLECTION_PATH}/${projectId}`;
  }

  private apiKeysPath(projectId: string): string {
    return `${this.projectPath(projectId)}/apiKeys`;
  }

  private collectionsPath(projectId: string): string {
    return `${this.projectPath(projectId)}/collections`;
  }

  private documentsPath(projectId: string, collection: string): string {
    return `${this.collectionsPath(projectId)}/${collection}/documents`;
  }

  private uploadsPath(projectId: string): string {
    return `${this.projectPath(projectId)}/uploads`;
  }

  private usersPath(projectId: string): string {
    return `${this.projectPath(projectId)}/users`;
  }

  async ensureAppMeta(ownerEmail: string): Promise<AppMeta> {
    const metaRef = this.backend.doc(APP_META_PATH);
    return this.backend.runTransaction(async (tx) => {
      const snap = await tx.get(metaRef);
      if (snap.exists && snap.data()) {
        return snap.data() as unknown as AppMeta;
      }
      const now = new Date().toISOString();
      const initial = createInitialAppMeta(ownerEmail, now);
      tx.set(metaRef, initial as unknown as Record<string, unknown>);
      return initial;
    });
  }

  async getAppMeta(): Promise<AppMeta> {
    const snap = await this.backend.doc(APP_META_PATH).get();
    if (snap.exists && snap.data()) {
      return snap.data() as unknown as AppMeta;
    }
    return this.ensureAppMeta(readOwnerEmailFallback());
  }

  async listProjects(): Promise<ProjectRecord[]> {
    const snap = await this.backend.collection(PROJECTS_COLLECTION_PATH).get();
    const projects = snap.docs
      .map((doc) => doc.data() as unknown as ProjectRecord | undefined)
      .filter((p): p is ProjectRecord => Boolean(p));
    return projects.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getProject(projectId: string): Promise<ProjectRecord | null> {
    if (!projectId) return null;
    const snap = await this.backend.doc(this.projectPath(projectId)).get();
    if (!snap.exists || !snap.data()) {
      return null;
    }
    return snap.data() as unknown as ProjectRecord;
  }

  async createProject(input: CreateProjectInput): Promise<ProjectRecord> {
    const name = input.name?.trim();
    if (!name || name.length > 80) {
      throw new StorageError(
        "VALIDATION_ERROR",
        400,
        "Project name must be between 1 and 80 characters."
      );
    }

    const description = (input.description ?? "").trim().slice(0, 500);
    const webConfig: ProjectSecurityConfig["web"] = {
      enabled: input.security?.web?.enabled ?? true,
      enforceOrigin: input.security?.web?.enforceOrigin ?? true,
      allowedOrigins: normalizeAllowedOriginsList(
        input.security?.web?.allowedOrigins
      ),
    };
    const mobileConfig: ProjectSecurityConfig["mobile"] = {
      enabled: input.security?.mobile?.enabled ?? false,
      requireAppId: input.security?.mobile?.requireAppId ?? true,
      allowedAppIds: normalizeAllowedAppIdsList(
        input.security?.mobile?.allowedAppIds
      ),
    };

    const existingProjects = await this.listProjects();
    const baseSlug = toSlug(input.slug || name);
    const existingSlugs = new Set(existingProjects.map((p) => p.slug));
    let slug = baseSlug;
    let counter = 2;
    while (existingSlugs.has(slug)) {
      slug = `${baseSlug}-${counter}`;
      counter += 1;
    }

    const projectId = randomId("proj_");
    const metaRef = this.backend.doc(APP_META_PATH);
    const projectRef = this.backend.doc(this.projectPath(projectId));

    return this.backend.runTransaction(async (tx) => {
      const now = new Date().toISOString();
      const metaSnap = await tx.get(metaRef);
      const currentMeta =
        metaSnap.exists && metaSnap.data()
          ? (metaSnap.data() as unknown as AppMeta)
          : createInitialAppMeta(readOwnerEmailFallback(), now);

      const record: ProjectRecord = {
        id: projectId,
        name,
        slug,
        description,
        status: "active",
        provider: "firestore",
        security: {
          web: webConfig,
          mobile: mobileConfig,
        },
        stats: {
          collectionsCount: 0,
          documentsCount: 0,
          documentsCreatedTotal: 0,
          uploadsCount: 0,
          uploadBytesTotal: 0,
          apiRequestsTotal: 0,
          lastRequestAt: null,
        },
        createdAt: now,
        updatedAt: now,
      };

      const nextMeta: AppMeta = {
        ...currentMeta,
        totalProjectsCreated: currentMeta.totalProjectsCreated + 1,
        activeProjectCount: currentMeta.activeProjectCount + 1,
        updatedAt: now,
      };

      tx.set(metaRef, nextMeta as unknown as Record<string, unknown>);
      tx.set(projectRef, record as unknown as Record<string, unknown>);
      return record;
    });
  }

  async updateProject(
    projectId: string,
    patch: UpdateProjectInput
  ): Promise<ProjectRecord | null> {
    const projectRef = this.backend.doc(this.projectPath(projectId));
    const metaRef = this.backend.doc(APP_META_PATH);

    return this.backend.runTransaction(async (tx) => {
      const projectSnap = await tx.get(projectRef);
      if (!projectSnap.exists || !projectSnap.data()) {
        return null;
      }

      const existing = projectSnap.data() as unknown as ProjectRecord;
      const metaSnap = await tx.get(metaRef);
      const now = new Date().toISOString();
      const currentMeta =
        metaSnap.exists && metaSnap.data()
          ? (metaSnap.data() as unknown as AppMeta)
          : createInitialAppMeta(readOwnerEmailFallback(), now);

      let nextName = existing.name;
      if (patch.name !== undefined) {
        const trimmed = patch.name.trim();
        if (!trimmed || trimmed.length > 80) {
          throw new StorageError(
            "VALIDATION_ERROR",
            400,
            "Project name must be between 1 and 80 characters."
          );
        }
        nextName = trimmed;
      }

      const nextDescription =
        patch.description !== undefined
          ? patch.description.trim().slice(0, 500)
          : existing.description;

      const nextStatus = patch.status ?? existing.status;

      const nextWeb: ProjectSecurityConfig["web"] = {
        enabled: patch.security?.web?.enabled ?? existing.security.web.enabled,
        enforceOrigin:
          patch.security?.web?.enforceOrigin ??
          existing.security.web.enforceOrigin,
        allowedOrigins:
          patch.security?.web?.allowedOrigins !== undefined
            ? normalizeAllowedOriginsList(patch.security.web.allowedOrigins)
            : existing.security.web.allowedOrigins,
      };

      const nextMobile: ProjectSecurityConfig["mobile"] = {
        enabled:
          patch.security?.mobile?.enabled ?? existing.security.mobile.enabled,
        requireAppId:
          patch.security?.mobile?.requireAppId ??
          existing.security.mobile.requireAppId,
        allowedAppIds:
          patch.security?.mobile?.allowedAppIds !== undefined
            ? normalizeAllowedAppIdsList(patch.security.mobile.allowedAppIds)
            : existing.security.mobile.allowedAppIds,
      };

      const updated: ProjectRecord = {
        ...existing,
        name: nextName,
        description: nextDescription,
        status: nextStatus,
        security: {
          web: nextWeb,
          mobile: nextMobile,
        },
        updatedAt: now,
      };

      let activeDelta = 0;
      if (existing.status === "active" && nextStatus === "disabled") {
        activeDelta = -1;
      } else if (existing.status === "disabled" && nextStatus === "active") {
        activeDelta = 1;
      }

      tx.set(projectRef, updated as unknown as Record<string, unknown>);
      if (activeDelta !== 0 || !metaSnap.exists) {
        const nextMeta: AppMeta = {
          ...currentMeta,
          activeProjectCount: Math.max(
            0,
            currentMeta.activeProjectCount + activeDelta
          ),
          updatedAt: now,
        };
        tx.set(metaRef, nextMeta as unknown as Record<string, unknown>);
      }

      return updated;
    });
  }

  async deleteProject(projectId: string): Promise<boolean> {
    const existing = await this.getProject(projectId);
    if (!existing) {
      return false;
    }

    const keysSnap = await this.backend
      .collection(this.apiKeysPath(projectId))
      .get();
    for (const keyDoc of keysSnap.docs) {
      await this.backend.doc(keyDoc.path).delete();
    }

    let deletedDocsCount = 0;
    const collectionsSnap = await this.backend
      .collection(this.collectionsPath(projectId))
      .get();
    for (const colDoc of collectionsSnap.docs) {
      const docsSnap = await this.backend
        .collection(this.documentsPath(projectId, colDoc.id))
        .get();
      for (const d of docsSnap.docs) {
        await this.backend.doc(d.path).delete();
        deletedDocsCount += 1;
      }
      await this.backend.doc(colDoc.path).delete();
    }

    let deletedUploadsCount = 0;
    let deletedUploadBytes = 0;
    const uploadsSnap = await this.backend
      .collection(this.uploadsPath(projectId))
      .get();
    for (const uploadDoc of uploadsSnap.docs) {
      const uploadData = uploadDoc.data() as unknown as UploadRecord | undefined;
      await this.backend.doc(uploadDoc.path).delete();
      deletedUploadsCount += 1;
      if (uploadData && typeof uploadData.bytes === "number") {
        deletedUploadBytes += uploadData.bytes;
      }
    }

    const usersSnap = await this.backend
      .collection(this.usersPath(projectId))
      .get();
    for (const userDoc of usersSnap.docs) {
      await this.backend.doc(userDoc.path).delete();
    }

    const projectRef = this.backend.doc(this.projectPath(projectId));
    const metaRef = this.backend.doc(APP_META_PATH);

    return this.backend.runTransaction(async (tx) => {
      const projectSnap = await tx.get(projectRef);
      if (!projectSnap.exists || !projectSnap.data()) {
        return false;
      }
      const project = projectSnap.data() as unknown as ProjectRecord;
      const metaSnap = await tx.get(metaRef);
      const now = new Date().toISOString();

      tx.delete(projectRef);

      if (metaSnap.exists && metaSnap.data()) {
        const meta = metaSnap.data() as unknown as AppMeta;
        const docsToSubtract = Math.max(
          deletedDocsCount,
          project.stats.documentsCount
        );
        const uploadsToSubtract = Math.max(
          deletedUploadsCount,
          project.stats.uploadsCount
        );
        const uploadBytesToSubtract = Math.max(
          deletedUploadBytes,
          project.stats.uploadBytesTotal
        );
        const nextMeta: AppMeta = {
          ...meta,
          activeProjectCount:
            project.status === "active"
              ? Math.max(0, meta.activeProjectCount - 1)
              : meta.activeProjectCount,
          totalDocumentsCount: Math.max(
            0,
            meta.totalDocumentsCount - docsToSubtract
          ),
          totalUploadsCount: Math.max(
            0,
            meta.totalUploadsCount - uploadsToSubtract
          ),
          totalUploadBytes: Math.max(
            0,
            meta.totalUploadBytes - uploadBytesToSubtract
          ),
          updatedAt: now,
        };
        tx.set(metaRef, nextMeta as unknown as Record<string, unknown>);
      }

      return true;
    });
  }

  async listApiKeys(projectId: string): Promise<ApiKeyRecord[]> {
    const snap = await this.backend
      .collection(this.apiKeysPath(projectId))
      .get();
    return snap.docs
      .map((doc) => doc.data() as unknown as ApiKeyRecord | undefined)
      .filter((k): k is ApiKeyRecord => Boolean(k))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async createApiKey(
    projectId: string,
    input: CreateApiKeyInput
  ): Promise<ApiKeyRecord> {
    const name = input.name?.trim();
    if (!name || name.length > 80) {
      throw new StorageError(
        "VALIDATION_ERROR",
        400,
        "API key name must be between 1 and 80 characters."
      );
    }

    const keyId = input.id || randomId("key_");
    const projectRef = this.backend.doc(this.projectPath(projectId));
    const keyRef = this.backend.doc(`${this.apiKeysPath(projectId)}/${keyId}`);

    return this.backend.runTransaction(async (tx) => {
      const projectSnap = await tx.get(projectRef);
      if (!projectSnap.exists) {
        throw new StorageError("NOT_FOUND", 404, "Project not found.");
      }

      const now = new Date().toISOString();
      const record: ApiKeyRecord = {
        id: keyId,
        projectId,
        name,
        scope: input.scope,
        keyHash: input.keyHash,
        prefix: input.prefix,
        last4: input.last4,
        status: "active",
        createdAt: now,
        lastUsedAt: null,
      };

      tx.set(keyRef, record as unknown as Record<string, unknown>);
      return record;
    });
  }

  async findApiKeyByHash(
    projectId: string,
    keyHash: string
  ): Promise<ApiKeyRecord | null> {
    if (!projectId || !keyHash) return null;
    const snap = await this.backend
      .collection(this.apiKeysPath(projectId))
      .where("keyHash", "==", keyHash)
      .get();

    for (const doc of snap.docs) {
      const record = doc.data() as unknown as ApiKeyRecord | undefined;
      if (
        record &&
        record.projectId === projectId &&
        record.status === "active"
      ) {
        return record;
      }
    }
    return null;
  }

  async revokeApiKey(projectId: string, keyId: string): Promise<boolean> {
    const keyRef = this.backend.doc(`${this.apiKeysPath(projectId)}/${keyId}`);
    return this.backend.runTransaction(async (tx) => {
      const snap = await tx.get(keyRef);
      if (!snap.exists || !snap.data()) {
        return false;
      }
      const existing = snap.data() as unknown as ApiKeyRecord;
      tx.set(keyRef, {
        ...existing,
        status: "revoked",
      } as unknown as Record<string, unknown>);
      return true;
    });
  }

  async touchApiKeyUsage(projectId: string, keyId: string): Promise<void> {
    const keyRef = this.backend.doc(`${this.apiKeysPath(projectId)}/${keyId}`);
    await this.backend.runTransaction(async (tx) => {
      const snap = await tx.get(keyRef);
      if (!snap.exists || !snap.data()) return;
      const existing = snap.data() as unknown as ApiKeyRecord;
      tx.set(keyRef, {
        ...existing,
        lastUsedAt: new Date().toISOString(),
      } as unknown as Record<string, unknown>);
    });
  }

  async listCollections(projectId: string): Promise<CollectionMeta[]> {
    const snap = await this.backend
      .collection(this.collectionsPath(projectId))
      .get();
    return snap.docs
      .map((doc) => doc.data() as unknown as CollectionMeta | undefined)
      .filter((c): c is CollectionMeta => Boolean(c))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async getCollectionMeta(
    projectId: string,
    collection: string
  ): Promise<CollectionMeta | null> {
    const validCollection = validateCollection(collection);
    const snap = await this.backend
      .doc(`${this.collectionsPath(projectId)}/${validCollection}`)
      .get();
    if (!snap.exists || !snap.data()) {
      return null;
    }
    return snap.data() as unknown as CollectionMeta;
  }

  async listDocuments(
    projectId: string,
    collection: string,
    opts: ListDocumentsOptions = {}
  ): Promise<PaginatedDocuments> {
    const validCollection = validateCollection(collection);

    const rawLimit = opts.limit ?? 20;
    if (!Number.isFinite(rawLimit)) {
      throw new StorageError("VALIDATION_ERROR", 400, "Invalid limit.");
    }
    const limit = Math.min(100, Math.max(1, Math.floor(rawLimit)));

    const rawOffset = opts.offset ?? 0;
    if (!Number.isFinite(rawOffset) || rawOffset < 0) {
      throw new StorageError(
        "VALIDATION_ERROR",
        400,
        "Offset must be a non-negative integer."
      );
    }
    const offset = Math.floor(rawOffset);

    const filterField = opts.filterField
      ? assertSafeQueryKey(opts.filterField, "filterField")
      : undefined;
    const orderBy = opts.orderBy
      ? assertSafeQueryKey(opts.orderBy, "orderBy")
      : undefined;
    const orderDir = opts.orderDir === "desc" ? "desc" : "asc";

    const snap = await this.backend
      .collection(this.documentsPath(projectId, validCollection))
      .get();

    let docs = snap.docs
      .map((d) => d.data() as unknown as StoredDocument | undefined)
      .filter(
        (d): d is StoredDocument =>
          d !== undefined &&
          d.projectId === projectId &&
          d.collection === validCollection
      );

    if (filterField !== undefined && opts.filterValue !== undefined) {
      const targetVal = opts.filterValue;
      docs = docs.filter((doc) => {
        const val = getSafeFieldValue(doc, filterField);
        if (val === undefined || val === null) {
          return false;
        }
        return String(val) === targetVal;
      });
    }

    if (orderBy !== undefined) {
      docs.sort((a, b) => {
        const va = getSafeFieldValue(a, orderBy);
        const vb = getSafeFieldValue(b, orderBy);
        const cmp = compareValues(va, vb);
        if (cmp !== 0) {
          return orderDir === "desc" ? -cmp : cmp;
        }
        return a.id.localeCompare(b.id);
      });
    } else {
      docs.sort((a, b) => {
        const cmp = b.createdAt.localeCompare(a.createdAt);
        return cmp !== 0 ? cmp : a.id.localeCompare(b.id);
      });
    }

    const total = docs.length;
    const paged = docs.slice(offset, offset + limit);

    return {
      documents: paged,
      total,
      limit,
      offset,
    };
  }

  async getDocument(
    projectId: string,
    collection: string,
    docId: string
  ): Promise<StoredDocument | null> {
    const validCollection = validateCollection(collection);
    const validDocId = validateDocumentId(docId);
    const snap = await this.backend
      .doc(`${this.documentsPath(projectId, validCollection)}/${validDocId}`)
      .get();
    if (!snap.exists || !snap.data()) {
      return null;
    }
    const doc = snap.data() as unknown as StoredDocument;
    if (doc.projectId !== projectId || doc.collection !== validCollection) {
      return null;
    }
    return doc;
  }

  async createDocument(
    projectId: string,
    collection: string,
    data: Record<string, unknown>,
    customId?: string
  ): Promise<StoredDocument> {
    const validCollection = validateCollection(collection);
    const validData = sanitizeDataRecord(data);
    const docId =
      customId !== undefined ? validateDocumentId(customId) : randomId("doc_");

    const metaRef = this.backend.doc(APP_META_PATH);
    const projectRef = this.backend.doc(this.projectPath(projectId));
    const colRef = this.backend.doc(
      `${this.collectionsPath(projectId)}/${validCollection}`
    );
    const docRef = this.backend.doc(
      `${this.documentsPath(projectId, validCollection)}/${docId}`
    );

    return this.backend.runTransaction(async (tx) => {
      const [metaSnap, projectSnap, colSnap, docSnap] = await Promise.all([
        tx.get(metaRef),
        tx.get(projectRef),
        tx.get(colRef),
        tx.get(docRef),
      ]);

      if (!projectSnap.exists || !projectSnap.data()) {
        throw new StorageError("NOT_FOUND", 404, "Project not found.");
      }

      if (docSnap.exists) {
        throw new ConflictError(
          `Document "${docId}" already exists in collection "${validCollection}".`
        );
      }

      const now = new Date().toISOString();
      const project = projectSnap.data() as unknown as ProjectRecord;
      const isNewCollection = !colSnap.exists || !colSnap.data();

      const existingMeta =
        metaSnap.exists && metaSnap.data()
          ? (metaSnap.data() as unknown as AppMeta)
          : createInitialAppMeta(readOwnerEmailFallback(), now);

      const newDoc: StoredDocument = {
        id: docId,
        projectId,
        collection: validCollection,
        data: validData,
        createdAt: now,
        updatedAt: now,
      };

      const nextCol: CollectionMeta = isNewCollection
        ? {
            name: validCollection,
            projectId,
            documentsCount: 1,
            documentsCreatedTotal: 1,
            createdAt: now,
            updatedAt: now,
          }
        : {
            ...(colSnap.data() as unknown as CollectionMeta),
            documentsCount:
              (colSnap.data() as unknown as CollectionMeta).documentsCount + 1,
            documentsCreatedTotal:
              (colSnap.data() as unknown as CollectionMeta)
                .documentsCreatedTotal + 1,
            updatedAt: now,
          };

      const nextProject: ProjectRecord = {
        ...project,
        stats: {
          ...project.stats,
          collectionsCount:
            project.stats.collectionsCount + (isNewCollection ? 1 : 0),
          documentsCount: project.stats.documentsCount + 1,
          documentsCreatedTotal: project.stats.documentsCreatedTotal + 1,
        },
        updatedAt: now,
      };

      const nextMeta: AppMeta = {
        ...existingMeta,
        totalCollectionsCreated:
          existingMeta.totalCollectionsCreated + (isNewCollection ? 1 : 0),
        totalDocumentsCreated: existingMeta.totalDocumentsCreated + 1,
        totalDocumentsCount: existingMeta.totalDocumentsCount + 1,
        updatedAt: now,
      };

      tx.set(metaRef, nextMeta as unknown as Record<string, unknown>);
      tx.set(projectRef, nextProject as unknown as Record<string, unknown>);
      tx.set(colRef, nextCol as unknown as Record<string, unknown>);
      tx.set(docRef, newDoc as unknown as Record<string, unknown>);

      return newDoc;
    });
  }

  async replaceDocument(
    projectId: string,
    collection: string,
    docId: string,
    data: Record<string, unknown>
  ): Promise<StoredDocument | null> {
    const validCollection = validateCollection(collection);
    const validDocId = validateDocumentId(docId);
    const validData = sanitizeDataRecord(data);

    const projectRef = this.backend.doc(this.projectPath(projectId));
    const colRef = this.backend.doc(
      `${this.collectionsPath(projectId)}/${validCollection}`
    );
    const docRef = this.backend.doc(
      `${this.documentsPath(projectId, validCollection)}/${validDocId}`
    );

    return this.backend.runTransaction(async (tx) => {
      const [projectSnap, colSnap, docSnap] = await Promise.all([
        tx.get(projectRef),
        tx.get(colRef),
        tx.get(docRef),
      ]);

      if (!projectSnap.exists || !docSnap.exists || !docSnap.data()) {
        return null;
      }

      const existing = docSnap.data() as unknown as StoredDocument;
      if (
        existing.projectId !== projectId ||
        existing.collection !== validCollection
      ) {
        return null;
      }

      const now = new Date().toISOString();
      const updatedDoc: StoredDocument = {
        ...existing,
        data: validData,
        updatedAt: now,
      };

      tx.set(docRef, updatedDoc as unknown as Record<string, unknown>);
      if (colSnap.exists && colSnap.data()) {
        tx.set(colRef, {
          ...(colSnap.data() as unknown as CollectionMeta),
          updatedAt: now,
        } as unknown as Record<string, unknown>);
      }
      if (projectSnap.data()) {
        tx.set(projectRef, {
          ...(projectSnap.data() as unknown as ProjectRecord),
          updatedAt: now,
        } as unknown as Record<string, unknown>);
      }

      return updatedDoc;
    });
  }

  async patchDocument(
    projectId: string,
    collection: string,
    docId: string,
    data: Record<string, unknown>
  ): Promise<StoredDocument | null> {
    const validCollection = validateCollection(collection);
    const validDocId = validateDocumentId(docId);
    const validPatch = sanitizeDataRecord(data);

    const projectRef = this.backend.doc(this.projectPath(projectId));
    const colRef = this.backend.doc(
      `${this.collectionsPath(projectId)}/${validCollection}`
    );
    const docRef = this.backend.doc(
      `${this.documentsPath(projectId, validCollection)}/${validDocId}`
    );

    return this.backend.runTransaction(async (tx) => {
      const [projectSnap, colSnap, docSnap] = await Promise.all([
        tx.get(projectRef),
        tx.get(colRef),
        tx.get(docRef),
      ]);

      if (!projectSnap.exists || !docSnap.exists || !docSnap.data()) {
        return null;
      }

      const existing = docSnap.data() as unknown as StoredDocument;
      if (
        existing.projectId !== projectId ||
        existing.collection !== validCollection
      ) {
        return null;
      }

      const now = new Date().toISOString();
      const mergedData = validateDocumentData({
        ...existing.data,
        ...validPatch,
      });

      const updatedDoc: StoredDocument = {
        ...existing,
        data: mergedData,
        updatedAt: now,
      };

      tx.set(docRef, updatedDoc as unknown as Record<string, unknown>);
      if (colSnap.exists && colSnap.data()) {
        tx.set(colRef, {
          ...(colSnap.data() as unknown as CollectionMeta),
          updatedAt: now,
        } as unknown as Record<string, unknown>);
      }
      if (projectSnap.data()) {
        tx.set(projectRef, {
          ...(projectSnap.data() as unknown as ProjectRecord),
          updatedAt: now,
        } as unknown as Record<string, unknown>);
      }

      return updatedDoc;
    });
  }

  async deleteDocument(
    projectId: string,
    collection: string,
    docId: string
  ): Promise<boolean> {
    const validCollection = validateCollection(collection);
    const validDocId = validateDocumentId(docId);

    const metaRef = this.backend.doc(APP_META_PATH);
    const projectRef = this.backend.doc(this.projectPath(projectId));
    const colRef = this.backend.doc(
      `${this.collectionsPath(projectId)}/${validCollection}`
    );
    const docRef = this.backend.doc(
      `${this.documentsPath(projectId, validCollection)}/${validDocId}`
    );

    return this.backend.runTransaction(async (tx) => {
      const [metaSnap, projectSnap, colSnap, docSnap] = await Promise.all([
        tx.get(metaRef),
        tx.get(projectRef),
        tx.get(colRef),
        tx.get(docRef),
      ]);

      if (!docSnap.exists || !docSnap.data()) {
        return false;
      }

      const existing = docSnap.data() as unknown as StoredDocument;
      if (
        existing.projectId !== projectId ||
        existing.collection !== validCollection
      ) {
        return false;
      }

      const now = new Date().toISOString();
      tx.delete(docRef);

      if (colSnap.exists && colSnap.data()) {
        const col = colSnap.data() as unknown as CollectionMeta;
        tx.set(colRef, {
          ...col,
          documentsCount: Math.max(0, col.documentsCount - 1),
          updatedAt: now,
        } as unknown as Record<string, unknown>);
      }

      if (projectSnap.exists && projectSnap.data()) {
        const project = projectSnap.data() as unknown as ProjectRecord;
        tx.set(projectRef, {
          ...project,
          stats: {
            ...project.stats,
            documentsCount: Math.max(0, project.stats.documentsCount - 1),
          },
          updatedAt: now,
        } as unknown as Record<string, unknown>);
      }

      if (metaSnap.exists && metaSnap.data()) {
        const meta = metaSnap.data() as unknown as AppMeta;
        tx.set(metaRef, {
          ...meta,
          totalDocumentsCount: Math.max(0, meta.totalDocumentsCount - 1),
          updatedAt: now,
        } as unknown as Record<string, unknown>);
      }

      return true;
    });
  }

  async recordUpload(
    projectId: string,
    input: CreateUploadRecordInput
  ): Promise<UploadRecord> {
    const uploadId = input.id || randomId("upl_");
    const metaRef = this.backend.doc(APP_META_PATH);
    const projectRef = this.backend.doc(this.projectPath(projectId));
    const uploadRef = this.backend.doc(
      `${this.uploadsPath(projectId)}/${uploadId}`
    );

    return this.backend.runTransaction(async (tx) => {
      const [metaSnap, projectSnap] = await Promise.all([
        tx.get(metaRef),
        tx.get(projectRef),
      ]);

      if (!projectSnap.exists || !projectSnap.data()) {
        throw new StorageError("NOT_FOUND", 404, "Project not found.");
      }

      const now = new Date().toISOString();
      const project = projectSnap.data() as unknown as ProjectRecord;
      const existingMeta =
        metaSnap.exists && metaSnap.data()
          ? (metaSnap.data() as unknown as AppMeta)
          : createInitialAppMeta(readOwnerEmailFallback(), now);

      const record: UploadRecord = {
        id: uploadId,
        projectId,
        publicId: input.publicId,
        url: input.url,
        format: input.format,
        mimeType: input.mimeType,
        bytes: input.bytes,
        width: input.width,
        height: input.height,
        folder: input.folder,
        createdAt: now,
      };

      const nextProject: ProjectRecord = {
        ...project,
        stats: {
          ...project.stats,
          uploadsCount: project.stats.uploadsCount + 1,
          uploadBytesTotal: project.stats.uploadBytesTotal + input.bytes,
        },
        updatedAt: now,
      };

      const nextMeta: AppMeta = {
        ...existingMeta,
        totalUploadsCount: existingMeta.totalUploadsCount + 1,
        totalUploadBytes: existingMeta.totalUploadBytes + input.bytes,
        updatedAt: now,
      };

      tx.set(metaRef, nextMeta as unknown as Record<string, unknown>);
      tx.set(projectRef, nextProject as unknown as Record<string, unknown>);
      tx.set(uploadRef, record as unknown as Record<string, unknown>);

      return record;
    });
  }

  async listUploads(projectId: string, limit = 50): Promise<UploadRecord[]> {
    const clampedLimit = Math.min(100, Math.max(1, Math.floor(limit)));
    const snap = await this.backend
      .collection(this.uploadsPath(projectId))
      .get();
    return snap.docs
      .map((doc) => doc.data() as unknown as UploadRecord | undefined)
      .filter(
        (u): u is UploadRecord => u !== undefined && u.projectId === projectId
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, clampedLimit);
  }

  async getUpload(
    projectId: string,
    uploadId: string
  ): Promise<UploadRecord | null> {
    if (!uploadId) return null;
    const snap = await this.backend
      .doc(`${this.uploadsPath(projectId)}/${uploadId}`)
      .get();
    if (!snap.exists || !snap.data()) {
      return null;
    }
    const record = snap.data() as unknown as UploadRecord;
    return record.projectId === projectId ? record : null;
  }

  async deleteUpload(projectId: string, uploadId: string): Promise<boolean> {
    const metaRef = this.backend.doc(APP_META_PATH);
    const projectRef = this.backend.doc(this.projectPath(projectId));
    const uploadRef = this.backend.doc(
      `${this.uploadsPath(projectId)}/${uploadId}`
    );

    return this.backend.runTransaction(async (tx) => {
      const [metaSnap, projectSnap, uploadSnap] = await Promise.all([
        tx.get(metaRef),
        tx.get(projectRef),
        tx.get(uploadRef),
      ]);

      if (!uploadSnap.exists || !uploadSnap.data()) {
        return false;
      }

      const upload = uploadSnap.data() as unknown as UploadRecord;
      if (upload.projectId !== projectId) {
        return false;
      }

      const now = new Date().toISOString();
      tx.delete(uploadRef);

      if (projectSnap.exists && projectSnap.data()) {
        const project = projectSnap.data() as unknown as ProjectRecord;
        tx.set(projectRef, {
          ...project,
          stats: {
            ...project.stats,
            uploadsCount: Math.max(0, project.stats.uploadsCount - 1),
            uploadBytesTotal: Math.max(
              0,
              project.stats.uploadBytesTotal - upload.bytes
            ),
          },
          updatedAt: now,
        } as unknown as Record<string, unknown>);
      }

      if (metaSnap.exists && metaSnap.data()) {
        const meta = metaSnap.data() as unknown as AppMeta;
        tx.set(metaRef, {
          ...meta,
          totalUploadsCount: Math.max(0, meta.totalUploadsCount - 1),
          totalUploadBytes: Math.max(0, meta.totalUploadBytes - upload.bytes),
          updatedAt: now,
        } as unknown as Record<string, unknown>);
      }

      return true;
    });
  }

  async recordApiRequest(projectId: string): Promise<void> {
    const metaRef = this.backend.doc(APP_META_PATH);
    const projectRef = this.backend.doc(this.projectPath(projectId));

    await this.backend.runTransaction(async (tx) => {
      const [metaSnap, projectSnap] = await Promise.all([
        tx.get(metaRef),
        tx.get(projectRef),
      ]);

      const now = new Date().toISOString();

      if (projectSnap.exists && projectSnap.data()) {
        const project = projectSnap.data() as unknown as ProjectRecord;
        tx.set(projectRef, {
          ...project,
          stats: {
            ...project.stats,
            apiRequestsTotal: project.stats.apiRequestsTotal + 1,
            lastRequestAt: now,
          },
          updatedAt: now,
        } as unknown as Record<string, unknown>);
      }

      if (metaSnap.exists && metaSnap.data()) {
        const meta = metaSnap.data() as unknown as AppMeta;
        tx.set(metaRef, {
          ...meta,
          totalApiRequests: meta.totalApiRequests + 1,
          updatedAt: now,
        } as unknown as Record<string, unknown>);
      }
    });
  }

  async listUsers(
    projectId: string,
    limit = 100
  ): Promise<PublicProjectUser[]> {
    const clampedLimit = Math.min(200, Math.max(1, Math.floor(limit)));
    const snap = await this.backend
      .collection(this.usersPath(projectId))
      .get();
    return snap.docs
      .map((doc) => doc.data() as unknown as ProjectUserRecord | undefined)
      .filter(
        (u): u is ProjectUserRecord =>
          u !== undefined && u.projectId === projectId
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, clampedLimit)
      .map(({ passwordHash: _omitted, ...publicUser }) => {
        void _omitted;
        return publicUser;
      });
  }

  async getUserById(
    projectId: string,
    userId: string
  ): Promise<ProjectUserRecord | null> {
    if (!userId) return null;
    const snap = await this.backend
      .doc(`${this.usersPath(projectId)}/${userId}`)
      .get();
    if (!snap.exists || !snap.data()) {
      return null;
    }
    const record = snap.data() as unknown as ProjectUserRecord;
    return record.projectId === projectId ? record : null;
  }

  async getUserByEmail(
    projectId: string,
    email: string
  ): Promise<ProjectUserRecord | null> {
    const normalized = email.trim().toLowerCase();
    if (!normalized) return null;
    const snap = await this.backend
      .collection(this.usersPath(projectId))
      .where("email", "==", normalized)
      .get();
    for (const doc of snap.docs) {
      const record = doc.data() as unknown as ProjectUserRecord | undefined;
      if (record && record.projectId === projectId) {
        return record;
      }
    }
    return null;
  }

  async createUser(
    projectId: string,
    input: CreateProjectUserInput
  ): Promise<ProjectUserRecord> {
    const normalizedEmail = input.email.trim().toLowerCase();
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      throw new StorageError(
        "VALIDATION_ERROR",
        400,
        "A valid email address is required."
      );
    }

    const existing = await this.getUserByEmail(projectId, normalizedEmail);
    if (existing) {
      throw new ConflictError(
        `A user with email "${normalizedEmail}" already exists in this project.`
      );
    }

    const project = await this.getProject(projectId);
    if (!project) {
      throw new StorageError(
        "NOT_FOUND",
        404,
        `Project "${projectId}" does not exist.`
      );
    }

    const userId = randomId("usr_", 10);
    const now = new Date().toISOString();
    const record: ProjectUserRecord = {
      id: userId,
      projectId,
      email: normalizedEmail,
      displayName: input.displayName?.trim() || null,
      photoUrl: input.photoUrl?.trim() || null,
      provider: input.provider,
      emailVerified: Boolean(input.emailVerified),
      passwordHash: input.passwordHash ?? null,
      disabled: false,
      createdAt: now,
      lastLoginAt: now,
    };

    await this.backend
      .doc(`${this.usersPath(projectId)}/${userId}`)
      .set(record as unknown as Record<string, unknown>);

    return record;
  }

  async touchUserLogin(
    projectId: string,
    userId: string,
    updates?: {
      displayName?: string | null;
      photoUrl?: string | null;
      emailVerified?: boolean;
    }
  ): Promise<ProjectUserRecord | null> {
    const userRef = this.backend.doc(`${this.usersPath(projectId)}/${userId}`);
    const snap = await userRef.get();
    if (!snap.exists || !snap.data()) {
      return null;
    }
    const existing = snap.data() as unknown as ProjectUserRecord;
    if (existing.projectId !== projectId) {
      return null;
    }

    const now = new Date().toISOString();
    const updated: ProjectUserRecord = {
      ...existing,
      displayName:
        updates?.displayName !== undefined
          ? updates.displayName
          : existing.displayName,
      photoUrl:
        updates?.photoUrl !== undefined ? updates.photoUrl : existing.photoUrl,
      emailVerified:
        updates?.emailVerified !== undefined
          ? updates.emailVerified
          : existing.emailVerified,
      lastLoginAt: now,
    };

    await userRef.set(updated as unknown as Record<string, unknown>);
    return updated;
  }

  async deleteUser(projectId: string, userId: string): Promise<boolean> {
    const userRef = this.backend.doc(`${this.usersPath(projectId)}/${userId}`);
    const snap = await userRef.get();
    if (!snap.exists || !snap.data()) {
      return false;
    }
    const existing = snap.data() as unknown as ProjectUserRecord;
    if (existing.projectId !== projectId) {
      return false;
    }
    await userRef.delete();
    return true;
  }
}
