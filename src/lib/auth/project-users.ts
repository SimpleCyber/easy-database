import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { createRemoteJWKSet, jwtVerify, SignJWT } from "jose";
import { EnvConfigError, getFirebaseProjectId, getSessionSecret } from "@/lib/env";
import { AuthError } from "@/lib/auth/types";
import type { ProjectUserRecord, PublicProjectUser } from "@/lib/types";

const scrypt = promisify(scryptCb);
const PROJECT_USER_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

const GOOGLE_OAUTH_JWKS = createRemoteJWKSet(
  new URL("https://www.googleapis.com/oauth2/v3/certs")
);
const FIREBASE_JWKS = createRemoteJWKSet(
  new URL(
    "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"
  )
);

export interface VerifiedExternalGoogleUser {
  email: string;
  emailVerified: boolean;
  displayName?: string;
  photoUrl?: string;
}

export type ProjectGoogleTokenVerifier = (
  idToken: string
) => Promise<VerifiedExternalGoogleUser>;

let customGoogleVerifier: ProjectGoogleTokenVerifier | null = null;

export function setProjectGoogleTokenVerifierForTests(
  verifier: ProjectGoogleTokenVerifier | null
): void {
  customGoogleVerifier = verifier;
}

export function toPublicProjectUser(
  user: ProjectUserRecord
): PublicProjectUser {
  const { passwordHash: _omitted, ...rest } = user;
  void _omitted;
  return rest;
}

export async function hashUserPassword(password: string): Promise<string> {
  if (typeof password !== "string" || password.length < 6 || password.length > 128) {
    throw new AuthError(
      "INVALID_PASSWORD",
      400,
      "Password must be between 6 and 128 characters."
    );
  }
  const salt = randomBytes(16).toString("hex");
  const derived = (await scrypt(password, salt, 64)) as Buffer;
  return `scrypt$${salt}$${derived.toString("hex")}`;
}

export async function verifyUserPassword(
  password: string,
  storedHash: string | null
): Promise<boolean> {
  if (!storedHash || typeof password !== "string") {
    return false;
  }
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") {
    return false;
  }
  const salt = parts[1];
  const expectedHex = parts[2];
  if (!salt || !expectedHex) {
    return false;
  }
  const expectedBuf = Buffer.from(expectedHex, "hex");
  const derived = (await scrypt(password, salt, 64)) as Buffer;
  if (derived.length !== expectedBuf.length) {
    return false;
  }
  return timingSafeEqual(derived, expectedBuf);
}

function getSigningKey(): Uint8Array {
  try {
    return new TextEncoder().encode(getSessionSecret());
  } catch (error) {
    if (error instanceof EnvConfigError) {
      throw new AuthError("AUTH_CONFIG_ERROR", 500, error.message);
    }
    throw error;
  }
}

export async function createProjectUserToken(
  user: ProjectUserRecord
): Promise<string> {
  const key = getSigningKey();
  return new SignJWT({
    kind: "project_user",
    projectId: user.projectId,
    email: user.email,
    provider: user.provider,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(`${PROJECT_USER_TOKEN_TTL_SECONDS}s`)
    .sign(key);
}

export interface VerifiedProjectUserToken {
  userId: string;
  projectId: string;
  email: string;
}

export async function verifyProjectUserToken(
  token: string,
  expectedProjectId: string
): Promise<VerifiedProjectUserToken> {
  const raw = token.trim();
  if (!raw) {
    throw new AuthError("UNAUTHENTICATED", 401, "Missing user Bearer token.");
  }

  const key = getSigningKey();
  let payload: Record<string, unknown>;
  try {
    const result = await jwtVerify(raw, key, { algorithms: ["HS256"] });
    payload = result.payload as Record<string, unknown>;
  } catch {
    throw new AuthError(
      "INVALID_TOKEN",
      401,
      "Invalid or expired user token."
    );
  }

  const sub = typeof payload.sub === "string" ? payload.sub.trim() : "";
  const projectId =
    typeof payload.projectId === "string" ? payload.projectId.trim() : "";
  const email =
    typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";

  if (
    payload.kind !== "project_user" ||
    !sub ||
    !projectId ||
    !email ||
    projectId !== expectedProjectId
  ) {
    throw new AuthError(
      "INVALID_TOKEN",
      401,
      "User token is not valid for this project."
    );
  }

  return { userId: sub, projectId, email };
}

/**
 * Verifies either a Firebase Auth ID token (from Google Sign-In) or a Google OAuth ID token.
 */
export async function verifyExternalGoogleIdToken(
  idToken: string
): Promise<VerifiedExternalGoogleUser> {
  const trimmed = typeof idToken === "string" ? idToken.trim() : "";
  if (!trimmed) {
    throw new AuthError("INVALID_TOKEN", 401, "Missing Google idToken.");
  }

  if (customGoogleVerifier) {
    return customGoogleVerifier(trimmed);
  }

  // Try Firebase ID token first if FIREBASE_PROJECT_ID is configured
  let firebaseProjectId: string | null = null;
  try {
    firebaseProjectId = getFirebaseProjectId();
  } catch {
    firebaseProjectId = null;
  }

  if (firebaseProjectId) {
    try {
      const { payload } = await jwtVerify(trimmed, FIREBASE_JWKS, {
        algorithms: ["RS256"],
        issuer: `https://securetoken.google.com/${firebaseProjectId}`,
        audience: firebaseProjectId,
      });
      const email =
        typeof payload.email === "string"
          ? payload.email.trim().toLowerCase()
          : "";
      if (email && payload.email_verified === true) {
        return {
          email,
          emailVerified: true,
          ...(typeof payload.name === "string"
            ? { displayName: payload.name }
            : {}),
          ...(typeof payload.picture === "string"
            ? { photoUrl: payload.picture }
            : {}),
        };
      }
    } catch {
      // Fall through to standard Google OAuth ID token verification
    }
  }

  try {
    const { payload } = await jwtVerify(trimmed, GOOGLE_OAUTH_JWKS, {
      algorithms: ["RS256"],
      issuer: ["https://accounts.google.com", "accounts.google.com"],
    });
    const email =
      typeof payload.email === "string"
        ? payload.email.trim().toLowerCase()
        : "";
    if (!email || payload.email_verified !== true) {
      throw new AuthError(
        "INVALID_TOKEN",
        401,
        "Google token must include a verified email address."
      );
    }
    return {
      email,
      emailVerified: true,
      ...(typeof payload.name === "string"
        ? { displayName: payload.name }
        : {}),
      ...(typeof payload.picture === "string"
        ? { photoUrl: payload.picture }
        : {}),
    };
  } catch (error) {
    if (error instanceof AuthError) {
      throw error;
    }
    throw new AuthError(
      "INVALID_TOKEN",
      401,
      "Invalid or expired Google ID token."
    );
  }
}
