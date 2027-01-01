import { createRemoteJWKSet, jwtVerify } from "jose";
import { EnvConfigError, getAllowedEmail, getFirebaseProjectId } from "@/lib/env";
import {
  AuthError,
  type TokenVerifier,
  type VerifiedFirebaseToken,
} from "@/lib/auth/types";

const FIREBASE_JWKS_URL = new URL(
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"
);

const MAX_IAT_FUTURE_SKEW_SECONDS = 300;

let cachedJwks: ReturnType<typeof createRemoteJWKSet> | null = null;
let overrideVerifier: TokenVerifier | null = null;

function getJwks(): ReturnType<typeof createRemoteJWKSet> {
  if (!cachedJwks) {
    cachedJwks = createRemoteJWKSet(FIREBASE_JWKS_URL);
  }
  return cachedJwks;
}

class RemoteFirebaseTokenVerifier implements TokenVerifier {
  async verifyIdToken(idToken: string): Promise<VerifiedFirebaseToken> {
    let projectId: string;
    try {
      projectId = getFirebaseProjectId();
    } catch (error) {
      if (error instanceof EnvConfigError) {
        throw new AuthError("AUTH_CONFIG_ERROR", 500, error.message);
      }
      throw error;
    }

    let payload: Record<string, unknown>;
    try {
      const result = await jwtVerify(idToken, getJwks(), {
        issuer: `https://securetoken.google.com/${projectId}`,
        audience: projectId,
        algorithms: ["RS256"],
      });
      payload = result.payload as Record<string, unknown>;
    } catch {
      throw new AuthError(
        "INVALID_TOKEN",
        401,
        "Invalid or expired Firebase ID token."
      );
    }

    const sub = typeof payload.sub === "string" ? payload.sub.trim() : "";
    const email = typeof payload.email === "string" ? payload.email.trim() : "";
    const iat = typeof payload.iat === "number" ? payload.iat : NaN;
    const nowSeconds = Math.floor(Date.now() / 1000);

    if (
      !sub ||
      !email ||
      !Number.isFinite(iat) ||
      iat > nowSeconds + MAX_IAT_FUTURE_SKEW_SECONDS
    ) {
      throw new AuthError(
        "INVALID_TOKEN",
        401,
        "Firebase ID token is missing required claims."
      );
    }

    const emailVerified = payload.email_verified === true;
    const name = typeof payload.name === "string" ? payload.name : undefined;
    const picture =
      typeof payload.picture === "string" ? payload.picture : undefined;

    return {
      uid: sub,
      email: email.toLowerCase(),
      emailVerified,
      ...(name ? { name } : {}),
      ...(picture ? { picture } : {}),
    };
  }
}

const defaultTokenVerifier = new RemoteFirebaseTokenVerifier();

export function setTokenVerifierForTests(verifier: TokenVerifier | null): void {
  overrideVerifier = verifier;
}

export async function verifyFirebaseIdToken(
  idToken: string
): Promise<VerifiedFirebaseToken> {
  const token = typeof idToken === "string" ? idToken.trim() : "";
  if (!token) {
    throw new AuthError("UNAUTHENTICATED", 401, "Missing Firebase ID token.");
  }

  let allowedEmail: string;
  try {
    allowedEmail = getAllowedEmail();
  } catch (error) {
    if (error instanceof EnvConfigError) {
      throw new AuthError("AUTH_CONFIG_ERROR", 500, error.message);
    }
    throw error;
  }

  const verifier = overrideVerifier ?? defaultTokenVerifier;
  const verified = await verifier.verifyIdToken(token);

  if (!verified.emailVerified) {
    throw new AuthError(
      "FORBIDDEN_EMAIL",
      403,
      "Google account email must be verified."
    );
  }

  const normalizedEmail = verified.email.trim().toLowerCase();
  if (!normalizedEmail || normalizedEmail !== allowedEmail) {
    throw new AuthError(
      "FORBIDDEN_EMAIL",
      403,
      "This Google account is not authorized to access EasyDB."
    );
  }

  return {
    ...verified,
    email: normalizedEmail,
  };
}
