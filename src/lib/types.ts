export interface AppMeta {
  schemaVersion: 1;
  ownerEmail: string;
  totalProjectsCreated: number;
  activeProjectCount: number;
  totalCollectionsCreated: number;
  totalDocumentsCreated: number;
  totalDocumentsCount: number;
  totalUploadsCount: number;
  totalUploadBytes: number;
  totalApiRequests: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectWebSecurityConfig {
  enabled: boolean;
  enforceOrigin: boolean;
  allowedOrigins: string[];
}

export interface ProjectMobileSecurityConfig {
  enabled: boolean;
  requireAppId: boolean;
  allowedAppIds: string[];
}

export interface ProjectSecurityConfig {
  web: ProjectWebSecurityConfig;
  mobile: ProjectMobileSecurityConfig;
}

export interface ProjectStats {
  collectionsCount: number;
  documentsCount: number;
  documentsCreatedTotal: number;
  uploadsCount: number;
  uploadBytesTotal: number;
  apiRequestsTotal: number;
  lastRequestAt: string | null;
}

export type ProjectStatus = "active" | "disabled";

/**
 * Storage backend identifier for a project.
 * Designed so additional providers (e.g. 'supabase' | 'mongodb') can be added later.
 */
export type StorageProviderKind = "firestore";

export interface ProjectRecord {
  id: string;
  name: string;
  slug: string;
  description: string;
  status: ProjectStatus;
  provider: StorageProviderKind;
  security: ProjectSecurityConfig;
  stats: ProjectStats;
  createdAt: string;
  updatedAt: string;
}

export type ApiKeyScope = "web" | "mobile";
export type ApiKeyStatus = "active" | "revoked";

export interface ApiKeyRecord {
  id: string;
  projectId: string;
  name: string;
  scope: ApiKeyScope;
  keyHash: string;
  prefix: string;
  last4: string;
  status: ApiKeyStatus;
  createdAt: string;
  lastUsedAt: string | null;
}

export type PublicApiKey = Omit<ApiKeyRecord, "keyHash">;

export interface CollectionMeta {
  name: string;
  projectId: string;
  documentsCount: number;
  documentsCreatedTotal: number;
  createdAt: string;
  updatedAt: string;
}

export interface StoredDocument {
  id: string;
  projectId: string;
  collection: string;
  data: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface UploadRecord {
  id: string;
  projectId: string;
  publicId: string;
  url: string;
  format: string;
  mimeType: string;
  bytes: number;
  width: number | null;
  height: number | null;
  folder: string;
  createdAt: string;
}

export type ProjectUserProvider = "password" | "google";

export interface ProjectUserRecord {
  id: string;
  projectId: string;
  email: string;
  displayName: string | null;
  photoUrl: string | null;
  provider: ProjectUserProvider;
  emailVerified: boolean;
  passwordHash: string | null;
  disabled: boolean;
  createdAt: string;
  lastLoginAt: string;
}

export type PublicProjectUser = Omit<ProjectUserRecord, "passwordHash">;

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
  };
}
