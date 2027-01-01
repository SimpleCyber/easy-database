import type { StorageDriver } from "@/lib/storage/types";

export interface FirebaseClientConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  measurementId?: string;
}

export interface FirebaseAdminCredentials {
  projectId: string;
  serviceAccountJson?: string;
  clientEmail?: string;
  privateKey?: string;
  emulatorHost?: string;
}


export interface CloudinaryEnvConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
  uploadFolder: string;
}

const DEV_FALLBACK_SESSION_SECRET =
  "easydb-local-dev-only-session-secret-do-not-use-in-prod-32c";

export class EnvConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EnvConfigError";
  }
}

function readTrimmedEnv(value: string | undefined): string {
  return value ? value.trim() : "";
}

export function getAllowedEmail(): string {
  const email = readTrimmedEnv(process.env.ALLOWED_EMAIL).toLowerCase();
  if (!email) {
    throw new EnvConfigError(
      "ALLOWED_EMAIL is not configured. Set ALLOWED_EMAIL in environment variables."
    );
  }
  return email;
}

export function getSessionSecret(): string {
  const raw = readTrimmedEnv(process.env.SESSION_SECRET);
  if (process.env.NODE_ENV === "production") {
    if (raw.length < 32) {
      throw new EnvConfigError(
        "SESSION_SECRET must be at least 32 characters in production."
      );
    }
    return raw;
  }
  if (raw.length >= 32) {
    return raw;
  }
  return DEV_FALLBACK_SESSION_SECRET;
}

export function getFirebaseClientConfig(): FirebaseClientConfig {
  const apiKey = readTrimmedEnv(process.env.NEXT_PUBLIC_FIREBASE_API_KEY);
  const authDomain = readTrimmedEnv(
    process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN
  );
  const projectId = readTrimmedEnv(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID);
  const storageBucket = readTrimmedEnv(
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET
  );
  const messagingSenderId = readTrimmedEnv(
    process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID
  );
  const appId = readTrimmedEnv(process.env.NEXT_PUBLIC_FIREBASE_APP_ID);
  const measurementId = readTrimmedEnv(
    process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID
  );

  if (!apiKey || !authDomain || !projectId || !appId) {
    throw new EnvConfigError(
      "Firebase Web SDK environment variables (NEXT_PUBLIC_FIREBASE_API_KEY, AUTH_DOMAIN, PROJECT_ID, APP_ID) are required."
    );
  }

  return {
    apiKey,
    authDomain,
    projectId,
    storageBucket,
    messagingSenderId,
    appId,
    ...(measurementId ? { measurementId } : {}),
  };
}

export function isFirebaseClientConfigured(): boolean {
  return Boolean(
    readTrimmedEnv(process.env.NEXT_PUBLIC_FIREBASE_API_KEY) &&
      readTrimmedEnv(process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN) &&
      readTrimmedEnv(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID) &&
      readTrimmedEnv(process.env.NEXT_PUBLIC_FIREBASE_APP_ID)
  );
}

export function getFirebaseProjectId(): string {
  const projectId =
    readTrimmedEnv(process.env.FIREBASE_PROJECT_ID) ||
    readTrimmedEnv(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID);
  if (!projectId) {
    throw new EnvConfigError(
      "FIREBASE_PROJECT_ID (or NEXT_PUBLIC_FIREBASE_PROJECT_ID) is not configured."
    );
  }
  return projectId;
}

export function getFirebaseAdminCredentials(): FirebaseAdminCredentials {
  const projectId = getFirebaseProjectId();
  const serviceAccountJson = readTrimmedEnv(
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON
  );
  const clientEmail = readTrimmedEnv(process.env.FIREBASE_CLIENT_EMAIL);
  let rawPrivateKey = process.env.FIREBASE_PRIVATE_KEY
    ? process.env.FIREBASE_PRIVATE_KEY.trim()
    : "";
  if (
    (rawPrivateKey.startsWith('"') && rawPrivateKey.endsWith('"')) ||
    (rawPrivateKey.startsWith("'") && rawPrivateKey.endsWith("'"))
  ) {
    rawPrivateKey = rawPrivateKey.slice(1, -1).trim();
  }
  const privateKey = rawPrivateKey
    ? rawPrivateKey.replace(/\\n/g, "\n")
    : undefined;
  const emulatorHost = readTrimmedEnv(process.env.FIRESTORE_EMULATOR_HOST);

  return {
    projectId,
    ...(serviceAccountJson ? { serviceAccountJson } : {}),
    ...(clientEmail ? { clientEmail } : {}),
    ...(privateKey ? { privateKey } : {}),
    ...(emulatorHost ? { emulatorHost } : {}),
  };
}

export function hasFirestoreAdminConfig(): boolean {
  const hasJson = Boolean(
    readTrimmedEnv(process.env.FIREBASE_SERVICE_ACCOUNT_JSON)
  );
  const hasPair = Boolean(
    readTrimmedEnv(process.env.FIREBASE_CLIENT_EMAIL) &&
      readTrimmedEnv(process.env.FIREBASE_PRIVATE_KEY)
  );
  const hasEmulator = Boolean(
    readTrimmedEnv(process.env.FIRESTORE_EMULATOR_HOST)
  );
  return hasJson || hasPair || hasEmulator;
}

export function getStorageDriver(): StorageDriver {
  const explicit = readTrimmedEnv(process.env.STORAGE_DRIVER).toLowerCase();
  if (explicit === "memory" || explicit === "firestore") {
    if (
      explicit === "firestore" &&
      process.env.NODE_ENV === "production" &&
      !hasFirestoreAdminConfig()
    ) {
      throw new EnvConfigError(
        "STORAGE_DRIVER=firestore requires Firebase Admin credentials or FIRESTORE_EMULATOR_HOST in production."
      );
    }
    return explicit;
  }

  if (explicit !== "") {
    throw new EnvConfigError(
      `Unsupported STORAGE_DRIVER "${explicit}". Expected "firestore" or "memory".`
    );
  }

  if (hasFirestoreAdminConfig()) {
    return "firestore";
  }

  if (process.env.NODE_ENV !== "production") {
    return "memory";
  }

  throw new EnvConfigError(
    "No Firestore Admin credentials or FIRESTORE_EMULATOR_HOST configured in production, and STORAGE_DRIVER is not set to 'memory'."
  );
}

export function isCloudinaryConfigured(): boolean {
  return Boolean(
    readTrimmedEnv(process.env.CLOUDINARY_CLOUD_NAME) &&
      readTrimmedEnv(process.env.CLOUDINARY_API_KEY) &&
      readTrimmedEnv(process.env.CLOUDINARY_API_SECRET)
  );
}

export function getCloudinaryConfig(): CloudinaryEnvConfig {
  const cloudName = readTrimmedEnv(process.env.CLOUDINARY_CLOUD_NAME);
  const apiKey = readTrimmedEnv(process.env.CLOUDINARY_API_KEY);
  const apiSecret = readTrimmedEnv(process.env.CLOUDINARY_API_SECRET);
  const uploadFolder =
    readTrimmedEnv(process.env.CLOUDINARY_UPLOAD_FOLDER) || "easydb";

  if (!cloudName || !apiKey || !apiSecret) {
    throw new EnvConfigError(
      "Cloudinary environment variables (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET) are not configured."
    );
  }

  return {
    cloudName,
    apiKey,
    apiSecret,
    uploadFolder,
  };
}
