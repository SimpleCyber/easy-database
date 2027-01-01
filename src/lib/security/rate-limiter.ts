import type { RateLimiter, RateLimitResult } from "@/lib/security/types";

export const CRUD_RATE_LIMIT = 120;
export const UPLOAD_RATE_LIMIT = 20;
export const RATE_LIMIT_WINDOW_MS = 60_000;

const MAX_TRACKED_BUCKETS = 10_000;

export class InMemorySlidingWindowRateLimiter implements RateLimiter {
  private readonly buckets = new Map<string, number[]>();

  consume(
    bucketKey: string,
    limit: number,
    windowMs: number,
    nowMs = Date.now()
  ): RateLimitResult {
    const cutoff = nowMs - windowMs;
    const existing = this.buckets.get(bucketKey);
    const active = existing ? existing.filter((ts) => ts > cutoff) : [];

    if (active.length >= limit) {
      this.buckets.set(bucketKey, active);
      const oldest = active[0] ?? nowMs;
      const resetAtMs = oldest + windowMs;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((resetAtMs - nowMs) / 1000)
      );
      return {
        allowed: false,
        limit,
        remaining: 0,
        resetAtMs,
        retryAfterSeconds,
      };
    }

    active.push(nowMs);
    this.buckets.set(bucketKey, active);

    if (this.buckets.size > MAX_TRACKED_BUCKETS) {
      this.pruneStaleBuckets(cutoff);
    }

    return {
      allowed: true,
      limit,
      remaining: Math.max(0, limit - active.length),
      resetAtMs: nowMs + windowMs,
      retryAfterSeconds: 0,
    };
  }

  reset(): void {
    this.buckets.clear();
  }

  private pruneStaleBuckets(cutoff: number): void {
    for (const [key, timestamps] of this.buckets.entries()) {
      const fresh = timestamps.filter((ts) => ts > cutoff);
      if (fresh.length === 0) {
        this.buckets.delete(key);
      } else {
        this.buckets.set(key, fresh);
      }
    }
  }
}

export function getClientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get("x-real-ip");
  if (realIp && realIp.trim()) {
    return realIp.trim();
  }
  return "unknown";
}

export function buildRateLimitHeaders(
  result: RateLimitResult
): Record<string, string> {
  const headers: Record<string, string> = {
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": String(result.remaining),
    "X-RateLimit-Reset": String(Math.ceil(result.resetAtMs / 1000)),
  };
  if (!result.allowed) {
    headers["Retry-After"] = String(result.retryAfterSeconds);
  }
  return headers;
}

const defaultRateLimiter = new InMemorySlidingWindowRateLimiter();
let activeRateLimiter: RateLimiter | null = null;

export function getRateLimiter(): RateLimiter {
  return activeRateLimiter ?? defaultRateLimiter;
}

export function setRateLimiterForTests(limiter: RateLimiter | null): void {
  activeRateLimiter = limiter;
  if (limiter === null) {
    defaultRateLimiter.reset();
  }
}
