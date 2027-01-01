import type { ProjectRecord } from "@/lib/types";
import { SecurityError } from "@/lib/security/types";

const ALLOWED_METHODS = "GET, POST, PUT, PATCH, DELETE, OPTIONS";
const ALLOWED_HEADERS =
  "Content-Type, X-API-Key, Authorization, X-Mobile-App-Id, X-App-Id";

export interface ExtractedOrigin {
  origin: string | null;
  source: "origin" | "referer" | "none";
  invalid: boolean;
}

export function normalizeOrigin(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed || trimmed.toLowerCase() === "null" || trimmed.includes("*")) {
    return null;
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return null;
  }

  if (!url.host) {
    return null;
  }

  return url.origin.toLowerCase();
}

export function extractRequestOrigin(req: Request): ExtractedOrigin {
  const originHeader = req.headers.get("origin");
  if (originHeader !== null) {
    const normalized = normalizeOrigin(originHeader);
    return {
      origin: normalized,
      source: "origin",
      invalid: normalized === null,
    };
  }

  const refererHeader = req.headers.get("referer");
  if (refererHeader !== null) {
    const normalized = normalizeOrigin(refererHeader);
    return {
      origin: normalized,
      source: "referer",
      invalid: normalized === null,
    };
  }

  return {
    origin: null,
    source: "none",
    invalid: false,
  };
}

function getAllowedOriginsSet(project: ProjectRecord): Set<string> {
  const set = new Set<string>();
  for (const entry of project.security.web.allowedOrigins) {
    const normalized = normalizeOrigin(entry);
    if (normalized) {
      set.add(normalized);
    }
  }
  return set;
}

export function buildCorsHeaders(
  project: ProjectRecord,
  requestOrigin: string | null,
  options?: { allowWildcardWhenUnrestricted?: boolean }
): Record<string, string> {
  if (!project.security.web.enabled) {
    return {};
  }

  const normalized = requestOrigin ? normalizeOrigin(requestOrigin) : null;

  if (project.security.web.enforceOrigin) {
    if (!normalized) {
      return {};
    }
    const allowedSet = getAllowedOriginsSet(project);
    if (!allowedSet.has(normalized)) {
      return {};
    }
    return {
      "Access-Control-Allow-Origin": normalized,
      Vary: "Origin",
      "Access-Control-Allow-Methods": ALLOWED_METHODS,
      "Access-Control-Allow-Headers": ALLOWED_HEADERS,
    };
  }

  if (normalized) {
    return {
      "Access-Control-Allow-Origin": normalized,
      Vary: "Origin",
      "Access-Control-Allow-Methods": ALLOWED_METHODS,
      "Access-Control-Allow-Headers": ALLOWED_HEADERS,
    };
  }

  if (options?.allowWildcardWhenUnrestricted) {
    return {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": ALLOWED_METHODS,
      "Access-Control-Allow-Headers": ALLOWED_HEADERS,
    };
  }

  return {};
}

export function resolvePermittedCorsHeaders(
  project: ProjectRecord,
  req: Request
): Record<string, string> {
  const { origin, invalid } = extractRequestOrigin(req);
  if (invalid || !origin) {
    return {};
  }
  return buildCorsHeaders(project, origin);
}

export function evaluateWebOrigin(
  project: ProjectRecord,
  req: Request
): string | null {
  if (!project.security.web.enabled) {
    throw new SecurityError(
      "WEB_ACCESS_DISABLED",
      403,
      "Web API access is disabled for this project."
    );
  }

  const { origin, invalid } = extractRequestOrigin(req);

  if (project.security.web.enforceOrigin) {
    const allowedSet = getAllowedOriginsSet(project);
    if (invalid || !origin || !allowedSet.has(origin)) {
      throw new SecurityError(
        "ORIGIN_NOT_ALLOWED",
        403,
        "Request origin is missing or not permitted for this project."
      );
    }
    return origin;
  }

  return origin && !invalid ? origin : null;
}

export function handleProjectCorsPreflight(
  project: ProjectRecord | null,
  req: Request
): Response {
  if (!project) {
    return Response.json(
      {
        error: {
          code: "PROJECT_NOT_FOUND",
          message: "Project not found.",
        },
      },
      { status: 404 }
    );
  }

  if (!project.security.web.enabled) {
    return Response.json(
      {
        error: {
          code: "WEB_ACCESS_DISABLED",
          message: "Web API access is disabled for this project.",
        },
      },
      { status: 403 }
    );
  }

  const rawOrigin = req.headers.get("origin");
  const normalizedOrigin = rawOrigin ? normalizeOrigin(rawOrigin) : null;

  if (project.security.web.enforceOrigin) {
    const allowedSet = getAllowedOriginsSet(project);
    if (!normalizedOrigin || !allowedSet.has(normalizedOrigin)) {
      return Response.json(
        {
          error: {
            code: "ORIGIN_NOT_ALLOWED",
            message: "Origin is not allowed for this project.",
          },
        },
        { status: 403 }
      );
    }

    return new Response(null, {
      status: 204,
      headers: buildCorsHeaders(project, normalizedOrigin),
    });
  }

  return new Response(null, {
    status: 204,
    headers: buildCorsHeaders(project, normalizedOrigin, {
      allowWildcardWhenUnrestricted: true,
    }),
  });
}
