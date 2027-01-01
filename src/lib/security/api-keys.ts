import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { ApiKeyRecord, ApiKeyScope, PublicApiKey } from "@/lib/types";
import type { GeneratedApiKey } from "@/lib/security/types";

export function hashApiKey(rawKey: string): string {
  return createHash("sha256").update(rawKey, "utf8").digest("hex");
}

export function generateApiKey(scope: ApiKeyScope): GeneratedApiKey {
  const prefix = scope === "web" ? "ed_web_" : "ed_mob_";
  const token = randomBytes(24).toString("base64url");
  const rawKey = `${prefix}${token}`;
  const keyHash = hashApiKey(rawKey);
  const last4 = rawKey.slice(-4);

  return {
    rawKey,
    keyHash,
    prefix,
    last4,
  };
}

export function verifyApiKeyHash(storedHash: string, rawKey: string): boolean {
  if (!storedHash || !rawKey) {
    return false;
  }
  const computedHash = hashApiKey(rawKey);
  if (storedHash.length !== computedHash.length) {
    return false;
  }
  if (!/^[a-f0-9]+$/i.test(storedHash)) {
    return false;
  }

  const storedBuf = Buffer.from(storedHash, "hex");
  const computedBuf = Buffer.from(computedHash, "hex");
  if (storedBuf.length === 0 || storedBuf.length !== computedBuf.length) {
    return false;
  }
  return timingSafeEqual(storedBuf, computedBuf);
}

export function extractApiKeyFromRequest(req: Request): string | null {
  const headerKey = req.headers.get("x-api-key");
  if (headerKey && headerKey.trim().length > 0) {
    return headerKey.trim();
  }

  const authHeader = req.headers.get("authorization");
  if (authHeader) {
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (match && match[1] && match[1].trim().length > 0) {
      return match[1].trim();
    }
  }

  return null;
}

export function toPublicApiKey(record: ApiKeyRecord): PublicApiKey {
  const { keyHash: _omitted, ...publicRecord } = record;
  void _omitted;
  return publicRecord;
}
