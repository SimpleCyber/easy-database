import { AuthError, type OwnerSession } from "@/lib/auth/types";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/auth/session";
import { verifyFirebaseIdToken } from "@/lib/auth/token-verifier";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function parseCookieValue(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) {
    return null;
  }
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const eqIndex = part.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    if (key === name) {
      const rawVal = part.slice(eqIndex + 1).trim();
      try {
        return decodeURIComponent(rawVal);
      } catch {
        return rawVal;
      }
    }
  }
  return null;
}

function resolveRequestHost(request: Request): string {
  const forwardedHost = request.headers.get("x-forwarded-host");
  const rawHost = forwardedHost || request.headers.get("host");
  if (rawHost) {
    const firstHost = rawHost.split(",")[0]?.trim().toLowerCase();
    if (firstHost) {
      return firstHost;
    }
  }
  try {
    return new URL(request.url).host.toLowerCase();
  } catch {
    return "";
  }
}

function verifySameOriginCsrf(request: Request): void {
  const method = request.method.toUpperCase();
  if (!MUTATING_METHODS.has(method)) {
    return;
  }

  const originHeader = request.headers.get("origin");
  const refererHeader = request.headers.get("referer");
  const sourceHeader = originHeader !== null ? originHeader : refererHeader;

  if (sourceHeader === null) {
    return;
  }

  const trimmed = sourceHeader.trim();
  if (!trimmed || trimmed.toLowerCase() === "null") {
    throw new AuthError(
      "CSRF_ORIGIN_MISMATCH",
      403,
      "Cross-origin cookie mutation is forbidden."
    );
  }

  let parsedHost: string;
  try {
    parsedHost = new URL(trimmed).host.toLowerCase();
  } catch {
    throw new AuthError(
      "CSRF_ORIGIN_MISMATCH",
      403,
      "Invalid Origin/Referer header on cookie-authenticated mutation."
    );
  }

  const expectedHost = resolveRequestHost(request);
  if (!expectedHost || parsedHost !== expectedHost) {
    throw new AuthError(
      "CSRF_ORIGIN_MISMATCH",
      403,
      "Origin/Referer host does not match request host."
    );
  }
}

export async function requireOwnerAuth(request: Request): Promise<OwnerSession> {
  const authHeader = request.headers.get("authorization");
  if (authHeader !== null) {
    const trimmed = authHeader.trim();
    const match = /^Bearer\s+(.+)$/i.exec(trimmed);
    if (!match || !match[1]?.trim()) {
      throw new AuthError(
        "UNAUTHENTICATED",
        401,
        "Invalid Authorization header. Expected Bearer token."
      );
    }
    const verified = await verifyFirebaseIdToken(match[1].trim());
    return {
      sub: verified.uid,
      email: verified.email,
      kind: "owner_session",
      ...(verified.name ? { name: verified.name } : {}),
      ...(verified.picture ? { picture: verified.picture } : {}),
    };
  }

  const cookieToken = parseCookieValue(
    request.headers.get("cookie"),
    SESSION_COOKIE_NAME
  );
  if (!cookieToken) {
    throw new AuthError(
      "UNAUTHENTICATED",
      401,
      "Owner authentication is required."
    );
  }

  const session = await verifySessionToken(cookieToken);
  verifySameOriginCsrf(request);
  return session;
}
