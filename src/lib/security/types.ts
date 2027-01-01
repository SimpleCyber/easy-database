import type { ApiKeyRecord, ProjectRecord } from "@/lib/types";

export type ProjectRequestKind = "crud" | "upload";

export type SecurityErrorCode =
  | "MISSING_API_KEY"
  | "INVALID_API_KEY"
  | "PROJECT_NOT_FOUND"
  | "PROJECT_DISABLED"
  | "WEB_ACCESS_DISABLED"
  | "ORIGIN_NOT_ALLOWED"
  | "MOBILE_ACCESS_DISABLED"
  | "MOBILE_APP_NOT_ALLOWED"
  | "RATE_LIMITED"
  | "INVALID_PROJECT_ID"
  | "INVALID_COLLECTION"
  | "INVALID_DOCUMENT_ID"
  | "INVALID_QUERY"
  | "INVALID_PAYLOAD"
  | "PAYLOAD_TOO_LARGE";

export class SecurityError extends Error {
  readonly code: SecurityErrorCode;
  readonly status: 400 | 401 | 403 | 404 | 413 | 429;
  readonly headers: Record<string, string>;

  constructor(
    code: SecurityErrorCode,
    status: 400 | 401 | 403 | 404 | 413 | 429,
    message: string,
    headers: Record<string, string> = {}
  ) {
    super(message);
    this.name = "SecurityError";
    this.code = code;
    this.status = status;
    this.headers = headers;
  }
}

export interface GeneratedApiKey {
  rawKey: string;
  keyHash: string;
  prefix: string;
  last4: string;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAtMs: number;
  retryAfterSeconds: number;
}

export interface RateLimiter {
  consume(
    bucketKey: string,
    limit: number,
    windowMs: number,
    nowMs?: number
  ): RateLimitResult;
  reset(): void;
}

export interface GuardedProjectContext {
  project: ProjectRecord;
  apiKey: ApiKeyRecord;
  corsHeaders: Record<string, string>;
  rateLimitHeaders: Record<string, string>;
}
