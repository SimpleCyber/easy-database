import { cookies } from "next/headers";
import { SignJWT, jwtVerify } from "jose";
import { EnvConfigError, getAllowedEmail, getSessionSecret } from "@/lib/env";
import { AuthError, type OwnerSession, type OwnerUser } from "@/lib/auth/types";

export const SESSION_COOKIE_NAME = "ed_session";
export const SESSION_MAX_AGE_SECONDS = 28_800; // 8 hours

function getSecretKey(): Uint8Array {
  try {
    return new TextEncoder().encode(getSessionSecret());
  } catch (error) {
    if (error instanceof EnvConfigError) {
      throw new AuthError("AUTH_CONFIG_ERROR", 500, error.message);
    }
    throw error;
  }
}

export async function createSessionToken(user: OwnerUser): Promise<string> {
  const secretKey = getSecretKey();
  const normalizedEmail = user.email.trim().toLowerCase();

  return new SignJWT({
    email: normalizedEmail,
    ...(user.name ? { name: user.name } : {}),
    ...(user.picture ? { picture: user.picture } : {}),
    kind: "owner_session",
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.uid)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE_SECONDS}s`)
    .sign(secretKey);
}

export async function verifySessionToken(token: string): Promise<OwnerSession> {
  const raw = typeof token === "string" ? token.trim() : "";
  if (!raw) {
    throw new AuthError("UNAUTHENTICATED", 401, "Missing session cookie.");
  }

  const secretKey = getSecretKey();

  let payload: Record<string, unknown>;
  try {
    const verified = await jwtVerify(raw, secretKey, {
      algorithms: ["HS256"],
    });
    payload = verified.payload as Record<string, unknown>;
  } catch {
    throw new AuthError(
      "INVALID_TOKEN",
      401,
      "Invalid or expired session cookie."
    );
  }

  const sub = typeof payload.sub === "string" ? payload.sub.trim() : "";
  const email =
    typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  const kind = payload.kind;

  if (!sub || !email || kind !== "owner_session") {
    throw new AuthError(
      "INVALID_TOKEN",
      401,
      "Malformed session token payload."
    );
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

  if (email !== allowedEmail) {
    throw new AuthError(
      "FORBIDDEN_EMAIL",
      403,
      "Session belongs to an unauthorized email address."
    );
  }

  const name = typeof payload.name === "string" ? payload.name : undefined;
  const picture =
    typeof payload.picture === "string" ? payload.picture : undefined;
  const iat = typeof payload.iat === "number" ? payload.iat : undefined;
  const exp = typeof payload.exp === "number" ? payload.exp : undefined;

  return {
    sub,
    email,
    kind: "owner_session",
    ...(name ? { name } : {}),
    ...(picture ? { picture } : {}),
    ...(iat !== undefined ? { iat } : {}),
    ...(exp !== undefined ? { exp } : {}),
  };
}

export function getSessionCookieOptions(maxAge = SESSION_MAX_AGE_SECONDS) {
  return {
    name: SESSION_COOKIE_NAME,
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge,
  };
}

export function getClearedSessionCookieOptions() {
  return getSessionCookieOptions(0);
}

export type ServerAuthState =
  | { status: "authenticated"; session: OwnerSession }
  | { status: "unauthenticated" }
  | { status: "forbidden"; message: string };

export async function getServerAuthState(): Promise<ServerAuthState> {
  const cookieStore = await cookies();
  const raw = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!raw) {
    return { status: "unauthenticated" };
  }

  try {
    const session = await verifySessionToken(raw);
    return { status: "authenticated", session };
  } catch (error) {
    if (error instanceof AuthError && error.code === "FORBIDDEN_EMAIL") {
      return { status: "forbidden", message: error.message };
    }
    return { status: "unauthenticated" };
  }
}

export async function getOwnerSessionFromCookies(): Promise<OwnerSession | null> {
  const state = await getServerAuthState();
  return state.status === "authenticated" ? state.session : null;
}
