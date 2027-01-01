import type {
  ApiKeyRecord,
  ApiKeyScope,
  AppMeta,
  CollectionMeta,
  ProjectRecord,
  ProjectSecurityConfig,
  ProjectStatus,
  ProjectUserProvider,
  ProjectUserRecord,
  PublicProjectUser,
  StoredDocument,
  UploadRecord,
} from "@/lib/types";

export type StorageDriver = "firestore" | "memory";

export interface CreateProjectInput {
  name: string;
  slug?: string;
  description?: string;
  security?: {
    web?: Partial<ProjectSecurityConfig["web"]>;
    mobile?: Partial<ProjectSecurityConfig["mobile"]>;
  };
}

export interface UpdateProjectInput {
  name?: string;
  description?: string;
  status?: ProjectStatus;
  security?: {
    web?: Partial<ProjectSecurityConfig["web"]>;
    mobile?: Partial<ProjectSecurityConfig["mobile"]>;
  };
}

export interface CreateApiKeyInput {
  id?: string;
  name: string;
  scope: ApiKeyScope;
  keyHash: string;
  prefix: string;
  last4: string;
}

export interface ListDocumentsOptions {
  limit?: number;
  offset?: number;
  filterField?: string;
  filterValue?: string;
  orderBy?: string;
  orderDir?: "asc" | "desc";
}

export interface PaginatedDocuments {
  documents: StoredDocument[];
  total: number;
  limit: number;
  offset: number;
}

export interface CreateUploadRecordInput {
  id?: string;
  publicId: string;
  url: string;
  format: string;
  mimeType: string;
  bytes: number;
  width: number | null;
  height: number | null;
  folder: string;
}

export interface CreateProjectUserInput {
  email: string;
  displayName?: string | null;
  photoUrl?: string | null;
  provider: ProjectUserProvider;
  emailVerified?: boolean;
  passwordHash?: string | null;
}

export type StorageErrorCode =
  | "CONFLICT"
  | "NOT_FOUND"
  | "VALIDATION_ERROR"
  | "STORAGE_CONFIG_ERROR";

export class StorageError extends Error {
  readonly code: StorageErrorCode;
  readonly status: 400 | 404 | 409 | 500;

  constructor(
    code: StorageErrorCode,
    status: 400 | 404 | 409 | 500,
    message: string
  ) {
    super(message);
    this.name = "StorageError";
    this.code = code;
    this.status = status;
  }
}

export class ConflictError extends StorageError {
  constructor(message: string) {
    super("CONFLICT", 409, message);
    this.name = "ConflictError";
  }
}

export interface FirestoreDocSnapshot {
  id: string;
  path: string;
  exists: boolean;
  data(): Record<string, unknown> | undefined;
}

export interface FirestoreQuerySnapshot {
  docs: FirestoreDocSnapshot[];
  empty: boolean;
  size: number;
}

export interface FirestoreDocRef {
  id: string;
  path: string;
  get(): Promise<FirestoreDocSnapshot>;
  set(
    data: Record<string, unknown>,
    options?: { merge?: boolean }
  ): Promise<void>;
  update(data: Record<string, unknown>): Promise<void>;
  delete(): Promise<void>;
  collection(name: string): FirestoreCollectionRef;
}

export interface FirestoreCollectionRef {
  id: string;
  path: string;
  doc(id?: string): FirestoreDocRef;
  get(): Promise<FirestoreQuerySnapshot>;
  where(
    field: string,
    op: "==",
    value: unknown
  ): {
    get(): Promise<FirestoreQuerySnapshot>;
  };
}

export interface FirestoreTransaction {
  get(ref: FirestoreDocRef): Promise<FirestoreDocSnapshot>;
  set(
    ref: FirestoreDocRef,
    data: Record<string, unknown>,
    options?: { merge?: boolean }
  ): void;
  update(ref: FirestoreDocRef, data: Record<string, unknown>): void;
  delete(ref: FirestoreDocRef): void;
}

export interface FirestoreBackend {
  doc(path: string): FirestoreDocRef;
  collection(path: string): FirestoreCollectionRef;
  runTransaction<T>(fn: (tx: FirestoreTransaction) => Promise<T>): Promise<T>;
}

export interface StorageProvider {
  ensureAppMeta(ownerEmail: string): Promise<AppMeta>;
  getAppMeta(): Promise<AppMeta>;

  listProjects(): Promise<ProjectRecord[]>;
  getProject(projectId: string): Promise<ProjectRecord | null>;
  createProject(input: CreateProjectInput): Promise<ProjectRecord>;
  updateProject(
    projectId: string,
    patch: UpdateProjectInput
  ): Promise<ProjectRecord | null>;
  deleteProject(projectId: string): Promise<boolean>;

  listApiKeys(projectId: string): Promise<ApiKeyRecord[]>;
  createApiKey(
    projectId: string,
    input: CreateApiKeyInput
  ): Promise<ApiKeyRecord>;
  findApiKeyByHash(
    projectId: string,
    keyHash: string
  ): Promise<ApiKeyRecord | null>;
  revokeApiKey(projectId: string, keyId: string): Promise<boolean>;
  touchApiKeyUsage(projectId: string, keyId: string): Promise<void>;

  listCollections(projectId: string): Promise<CollectionMeta[]>;
  getCollectionMeta(
    projectId: string,
    collection: string
  ): Promise<CollectionMeta | null>;

  listDocuments(
    projectId: string,
    collection: string,
    opts?: ListDocumentsOptions
  ): Promise<PaginatedDocuments>;
  getDocument(
    projectId: string,
    collection: string,
    docId: string
  ): Promise<StoredDocument | null>;
  createDocument(
    projectId: string,
    collection: string,
    data: Record<string, unknown>,
    customId?: string
  ): Promise<StoredDocument>;
  replaceDocument(
    projectId: string,
    collection: string,
    docId: string,
    data: Record<string, unknown>
  ): Promise<StoredDocument | null>;
  patchDocument(
    projectId: string,
    collection: string,
    docId: string,
    data: Record<string, unknown>
  ): Promise<StoredDocument | null>;
  deleteDocument(
    projectId: string,
    collection: string,
    docId: string
  ): Promise<boolean>;

  recordUpload(
    projectId: string,
    input: CreateUploadRecordInput
  ): Promise<UploadRecord>;
  listUploads(projectId: string, limit?: number): Promise<UploadRecord[]>;
  getUpload(projectId: string, uploadId: string): Promise<UploadRecord | null>;
  deleteUpload(projectId: string, uploadId: string): Promise<boolean>;

  listUsers(projectId: string, limit?: number): Promise<PublicProjectUser[]>;
  getUserById(projectId: string, userId: string): Promise<ProjectUserRecord | null>;
  getUserByEmail(
    projectId: string,
    email: string
  ): Promise<ProjectUserRecord | null>;
  createUser(
    projectId: string,
    input: CreateProjectUserInput
  ): Promise<ProjectUserRecord>;
  touchUserLogin(
    projectId: string,
    userId: string,
    updates?: {
      displayName?: string | null;
      photoUrl?: string | null;
      emailVerified?: boolean;
    }
  ): Promise<ProjectUserRecord | null>;
  deleteUser(projectId: string, userId: string): Promise<boolean>;

  recordApiRequest(projectId: string): Promise<void>;
}
