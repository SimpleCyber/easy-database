import { getStorageProvider } from "@/lib/storage";
import {
  extractApiKeyFromRequest,
  hashApiKey,
  verifyApiKeyHash,
} from "@/lib/security/api-keys";
import { evaluateMobileAccess } from "@/lib/security/mobile-guard";
import {
  buildCorsHeaders,
  evaluateWebOrigin,
  resolvePermittedCorsHeaders,
} from "@/lib/security/origin-guard";
import { validateProjectId } from "@/lib/security/payload-validator";
import {
  buildRateLimitHeaders,
  CRUD_RATE_LIMIT,
  getClientIp,
  getRateLimiter,
  RATE_LIMIT_WINDOW_MS,
  UPLOAD_RATE_LIMIT,
} from "@/lib/security/rate-limiter";
import {
  SecurityError,
  type GuardedProjectContext,
  type ProjectRequestKind,
} from "@/lib/security/types";

export async function guardProjectRequest(
  req: Request,
  projectId: string,
  kind: ProjectRequestKind
): Promise<GuardedProjectContext> {
  // 1. Extract API key header
  const rawKey = extractApiKeyFromRequest(req);
  if (!rawKey) {
    throw new SecurityError(
      "MISSING_API_KEY",
      401,
      "Missing project API key. Provide X-API-Key or Authorization: Bearer <key>."
    );
  }

  // 2. Validate projectId, load project, and verify key hash scoped to projectId
  validateProjectId(projectId);
  const storage = getStorageProvider();
  const project = await storage.getProject(projectId);
  if (!project) {
    throw new SecurityError(
      "INVALID_API_KEY",
      401,
      "Invalid project or API key."
    );
  }

  const permittedCors = resolvePermittedCorsHeaders(project, req);

  const keyHash = hashApiKey(rawKey);
  const apiKey = await storage.findApiKeyByHash(projectId, keyHash);
  if (
    !apiKey ||
    apiKey.projectId !== projectId ||
    apiKey.status !== "active" ||
    !verifyApiKeyHash(apiKey.keyHash, rawKey)
  ) {
    throw new SecurityError(
      "INVALID_API_KEY",
      401,
      "Invalid or revoked project API key.",
      permittedCors
    );
  }

  // 3. Verify project is active
  if (project.status !== "active") {
    throw new SecurityError(
      "PROJECT_DISABLED",
      403,
      "This project is currently disabled.",
      permittedCors
    );
  }

  // 4. Enforce scope-specific restrictions (web origin vs mobile app ID)
  let corsHeaders: Record<string, string> = {};
  if (apiKey.scope === "web") {
    const allowedOrigin = evaluateWebOrigin(project, req);
    corsHeaders = buildCorsHeaders(project, allowedOrigin);
  } else {
    evaluateMobileAccess(project, req);
  }

  // 5. Enforce sliding-window rate limit
  const limit = kind === "upload" ? UPLOAD_RATE_LIMIT : CRUD_RATE_LIMIT;
  const bucketKey = `${projectId}:${apiKey.id}:${getClientIp(req)}`;
  const rateResult = getRateLimiter().consume(
    bucketKey,
    limit,
    RATE_LIMIT_WINDOW_MS
  );
  const rateLimitHeaders = buildRateLimitHeaders(rateResult);

  if (!rateResult.allowed) {
    throw new SecurityError(
      "RATE_LIMITED",
      429,
      "Rate limit exceeded. Please retry later.",
      {
        ...corsHeaders,
        ...rateLimitHeaders,
      }
    );
  }

  await Promise.all([
    storage.touchApiKeyUsage(projectId, apiKey.id),
    storage.recordApiRequest(projectId),
  ]);

  return {
    project,
    apiKey,
    corsHeaders,
    rateLimitHeaders,
  };
}
