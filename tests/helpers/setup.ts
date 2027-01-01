import { vi } from "vitest";
import { setTokenVerifierForTests } from "@/lib/auth/token-verifier";
import type { TokenVerifier, VerifiedFirebaseToken } from "@/lib/auth/types";
import { setCloudinaryClientForTests } from "@/lib/cloudinary";
import type {
  CloudinaryClient,
  CloudinaryUploadParams,
  CloudinaryUploadResult,
} from "@/lib/cloudinary/types";
import { generateApiKey } from "@/lib/security/api-keys";
import { setRateLimiterForTests } from "@/lib/security/rate-limiter";
import { setStorageProviderForTests } from "@/lib/storage";
import { FirestoreStorageProvider } from "@/lib/storage/firestore-provider";
import { InMemoryFirestoreAdapter } from "@/lib/storage/in-memory-firestore";
import type { CreateProjectInput } from "@/lib/storage/types";
import type { ApiKeyScope, ProjectRecord } from "@/lib/types";

export const TEST_OWNER_EMAIL = "owner@example.com";
export const TEST_OTHER_EMAIL = "intruder@example.com";
export const TEST_FIREBASE_PROJECT_ID = "test-easydb-project";
export const TEST_SESSION_SECRET =
  "test-only-session-secret-with-at-least-32-chars";

const TRACKED_ENV_KEYS = [
  "ALLOWED_EMAIL",
  "SESSION_SECRET",
  "FIREBASE_PROJECT_ID",
  "NEXT_PUBLIC_FIREBASE_PROJECT_ID",
  "STORAGE_DRIVER",
  "CLOUDINARY_CLOUD_NAME",
  "CLOUDINARY_API_KEY",
  "CLOUDINARY_API_SECRET",
  "CLOUDINARY_UPLOAD_FOLDER",
] as const;

export function snapshotEnv(): Record<string, string | undefined> {
  const snapshot: Record<string, string | undefined> = {};
  for (const key of TRACKED_ENV_KEYS) {
    snapshot[key] = process.env[key];
  }
  return snapshot;
}

export function restoreEnv(snapshot: Record<string, string | undefined>): void {
  for (const key of TRACKED_ENV_KEYS) {
    const val = snapshot[key];
    if (val === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = val;
    }
  }
}

export function applyDefaultTestEnv(): void {
  process.env.ALLOWED_EMAIL = TEST_OWNER_EMAIL;
  process.env.SESSION_SECRET = TEST_SESSION_SECRET;
  process.env.FIREBASE_PROJECT_ID = TEST_FIREBASE_PROJECT_ID;
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = TEST_FIREBASE_PROJECT_ID;
  process.env.STORAGE_DRIVER = "memory";
}

export function createIsolatedStorage(): {
  adapter: InMemoryFirestoreAdapter;
  provider: FirestoreStorageProvider;
} {
  const adapter = new InMemoryFirestoreAdapter();
  const provider = new FirestoreStorageProvider(adapter);
  setStorageProviderForTests(provider);
  return { adapter, provider };
}

export function resetAllTestHooks(): void {
  setStorageProviderForTests(null);
  setTokenVerifierForTests(null);
  setRateLimiterForTests(null);
  setCloudinaryClientForTests(null);
  vi.restoreAllMocks();
}

export function createMockTokenVerifier(
  tokens: Record<string, VerifiedFirebaseToken | Error>
): TokenVerifier {
  return {
    async verifyIdToken(idToken: string): Promise<VerifiedFirebaseToken> {
      const entry = tokens[idToken];
      if (!entry) {
        throw new Error("Invalid token");
      }
      if (entry instanceof Error) {
        throw entry;
      }
      return entry;
    },
  };
}

export interface CreatedProjectFixture {
  project: ProjectRecord;
  webKey?: string;
  webKeyId?: string;
  mobileKey?: string;
  mobileKeyId?: string;
}

export async function createProjectFixture(
  provider: FirestoreStorageProvider,
  input: CreateProjectInput & {
    createWebKey?: boolean;
    createMobileKey?: boolean;
  } = { name: "Fixture Project" }
): Promise<CreatedProjectFixture> {
  const { createWebKey = true, createMobileKey = false, ...projectInput } = input;
  const project = await provider.createProject(projectInput);
  const result: CreatedProjectFixture = { project };

  const issueKey = async (scope: ApiKeyScope, label: string) => {
    const generated = generateApiKey(scope);
    const record = await provider.createApiKey(project.id, {
      name: label,
      scope,
      keyHash: generated.keyHash,
      prefix: generated.prefix,
      last4: generated.last4,
    });
    return { rawKey: generated.rawKey, keyId: record.id };
  };

  if (createWebKey) {
    const web = await issueKey("web", "Default Web Key");
    result.webKey = web.rawKey;
    result.webKeyId = web.keyId;
  }

  if (createMobileKey) {
    const mob = await issueKey("mobile", "Default Mobile Key");
    result.mobileKey = mob.rawKey;
    result.mobileKeyId = mob.keyId;
  }

  return result;
}

export function createMockCloudinaryClient(
  onUpload?: (params: CloudinaryUploadParams) => void
): CloudinaryClient & { calls: CloudinaryUploadParams[] } {
  const calls: CloudinaryUploadParams[] = [];
  return {
    calls,
    async uploadImage(
      params: CloudinaryUploadParams
    ): Promise<CloudinaryUploadResult> {
      calls.push(params);
      onUpload?.(params);
      const ext = params.mimeType.split("/")[1] || "png";
      return {
        publicId: `${params.folder}/mock_${calls.length}`,
        url: `https://res.cloudinary.com/demo/image/upload/v1/${params.folder}/mock_${calls.length}.${ext}`,
        format: ext === "jpeg" ? "jpg" : ext,
        bytes: params.buffer.length,
        width: 120,
        height: 80,
        folder: params.folder,
      };
    },
  };
}

export const SAMPLE_PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52,
]);

export const SAMPLE_JPEG_BYTES = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
]);

export const SAMPLE_GIF_BYTES = Buffer.from("GIF89a\x01\x00\x01\x00\x00\x00\x00;", "binary");

export const SAMPLE_WEBP_BYTES = Buffer.concat([
  Buffer.from("RIFF", "ascii"),
  Buffer.from([0x14, 0x00, 0x00, 0x00]),
  Buffer.from("WEBP", "ascii"),
  Buffer.from("VP8 ", "ascii"),
]);
