import { NextResponse } from "next/server";
import { EnvConfigError } from "@/lib/env";
import { requireOwnerAuth } from "@/lib/auth/guard";
import { AuthError } from "@/lib/auth/types";
import { toPublicApiKey } from "@/lib/security/api-keys";
import { normalizeOrigin } from "@/lib/security/origin-guard";
import { validateProjectId } from "@/lib/security/payload-validator";
import { SecurityError } from "@/lib/security/types";
import { getStorageProvider } from "@/lib/storage";
import { StorageError, type UpdateProjectInput } from "@/lib/storage/types";

function errorResponse(error: unknown): NextResponse {
  if (error instanceof AuthError) {
    return NextResponse.json(
      { error: { code: error.code, message: error.message } },
      { status: error.status }
    );
  }
  if (error instanceof SecurityError) {
    return NextResponse.json(
      { error: { code: error.code, message: error.message } },
      { status: error.status }
    );
  }
  if (error instanceof StorageError) {
    return NextResponse.json(
      { error: { code: error.code, message: error.message } },
      { status: error.status }
    );
  }
  if (error instanceof EnvConfigError) {
    return NextResponse.json(
      { error: { code: "CONFIG_ERROR", message: error.message } },
      { status: 500 }
    );
  }
  return NextResponse.json(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected internal error occurred.",
      },
    },
    { status: 500 }
  );
}

function normalizeOriginArray(value: unknown): string[] {
  if (!Array.isArray(value) || value.some((v) => typeof v !== "string")) {
    throw new StorageError(
      "VALIDATION_ERROR",
      400,
      "allowedOrigins must be an array of strings."
    );
  }
  const normalized: string[] = [];
  for (const entry of value as string[]) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const clean = normalizeOrigin(trimmed);
    if (!clean) {
      throw new StorageError(
        "VALIDATION_ERROR",
        400,
        `Invalid origin "${entry}". Must be an http/https origin without wildcards.`
      );
    }
    if (!normalized.includes(clean)) {
      normalized.push(clean);
    }
  }
  return normalized;
}

function readStringArray(value: unknown, fieldName: string): string[] {
  if (!Array.isArray(value) || value.some((v) => typeof v !== "string")) {
    throw new StorageError(
      "VALIDATION_ERROR",
      400,
      `${fieldName} must be an array of strings.`
    );
  }
  return value as string[];
}

export async function GET(
  req: Request,
  { params }: { params: Promise<{ projectId: string }> }
): Promise<NextResponse> {
  try {
    await requireOwnerAuth(req);
    const { projectId } = await params;
    validateProjectId(projectId);

    const storage = getStorageProvider();
    const project = await storage.getProject(projectId);
    if (!project) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Project not found." } },
        { status: 404 }
      );
    }

    const [rawApiKeys, collections, recentUploads, users] = await Promise.all([
      storage.listApiKeys(projectId),
      storage.listCollections(projectId),
      storage.listUploads(projectId, 20),
      storage.listUsers(projectId, 100),
    ]);

    const apiKeys = rawApiKeys.map(toPublicApiKey);

    return NextResponse.json(
      { project, apiKeys, collections, recentUploads, users },
      { status: 200 }
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ projectId: string }> }
): Promise<NextResponse> {
  try {
    await requireOwnerAuth(req);
    const { projectId } = await params;
    validateProjectId(projectId);

    let body: unknown;
    try {
      body = await req.json();
    } catch (error) {
      if (error instanceof SyntaxError) {
        return NextResponse.json(
          {
            error: {
              code: "INVALID_JSON",
              message: "Malformed JSON request body.",
            },
          },
          { status: 400 }
        );
      }
      throw error;
    }

    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      throw new StorageError(
        "VALIDATION_ERROR",
        400,
        "Request body must be a JSON object."
      );
    }

    const input = body as Record<string, unknown>;
    const patch: UpdateProjectInput = {};

    if (input.name !== undefined) {
      if (typeof input.name !== "string") {
        throw new StorageError(
          "VALIDATION_ERROR",
          400,
          "Project name must be a string."
        );
      }
      patch.name = input.name;
    }

    if (input.description !== undefined) {
      if (typeof input.description !== "string") {
        throw new StorageError(
          "VALIDATION_ERROR",
          400,
          "Project description must be a string."
        );
      }
      patch.description = input.description;
    }

    if (input.status !== undefined) {
      if (input.status !== "active" && input.status !== "disabled") {
        throw new StorageError(
          "VALIDATION_ERROR",
          400,
          "Project status must be 'active' or 'disabled'."
        );
      }
      patch.status = input.status;
    }

    if (input.security !== undefined) {
      if (
        typeof input.security !== "object" ||
        input.security === null ||
        Array.isArray(input.security)
      ) {
        throw new StorageError(
          "VALIDATION_ERROR",
          400,
          "security must be an object."
        );
      }
      const sec = input.security as Record<string, unknown>;
      patch.security = {};

      if (sec.web !== undefined) {
        if (
          typeof sec.web !== "object" ||
          sec.web === null ||
          Array.isArray(sec.web)
        ) {
          throw new StorageError(
            "VALIDATION_ERROR",
            400,
            "security.web must be an object."
          );
        }
        const web = sec.web as Record<string, unknown>;
        patch.security.web = {};
        if (web.enabled !== undefined) {
          if (typeof web.enabled !== "boolean") {
            throw new StorageError(
              "VALIDATION_ERROR",
              400,
              "security.web.enabled must be a boolean."
            );
          }
          patch.security.web.enabled = web.enabled;
        }
        if (web.enforceOrigin !== undefined) {
          if (typeof web.enforceOrigin !== "boolean") {
            throw new StorageError(
              "VALIDATION_ERROR",
              400,
              "security.web.enforceOrigin must be a boolean."
            );
          }
          patch.security.web.enforceOrigin = web.enforceOrigin;
        }
        if (web.allowedOrigins !== undefined) {
          patch.security.web.allowedOrigins = normalizeOriginArray(
            web.allowedOrigins
          );
        }
      }

      if (sec.mobile !== undefined) {
        if (
          typeof sec.mobile !== "object" ||
          sec.mobile === null ||
          Array.isArray(sec.mobile)
        ) {
          throw new StorageError(
            "VALIDATION_ERROR",
            400,
            "security.mobile must be an object."
          );
        }
        const mobile = sec.mobile as Record<string, unknown>;
        patch.security.mobile = {};
        if (mobile.enabled !== undefined) {
          if (typeof mobile.enabled !== "boolean") {
            throw new StorageError(
              "VALIDATION_ERROR",
              400,
              "security.mobile.enabled must be a boolean."
            );
          }
          patch.security.mobile.enabled = mobile.enabled;
        }
        if (mobile.requireAppId !== undefined) {
          if (typeof mobile.requireAppId !== "boolean") {
            throw new StorageError(
              "VALIDATION_ERROR",
              400,
              "security.mobile.requireAppId must be a boolean."
            );
          }
          patch.security.mobile.requireAppId = mobile.requireAppId;
        }
        if (mobile.allowedAppIds !== undefined) {
          patch.security.mobile.allowedAppIds = readStringArray(
            mobile.allowedAppIds,
            "security.mobile.allowedAppIds"
          );
        }
      }
    }

    const updated = await getStorageProvider().updateProject(projectId, patch);
    if (!updated) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Project not found." } },
        { status: 404 }
      );
    }

    return NextResponse.json({ project: updated }, { status: 200 });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ projectId: string }> }
): Promise<NextResponse> {
  try {
    await requireOwnerAuth(req);
    const { projectId } = await params;
    validateProjectId(projectId);

    const deleted = await getStorageProvider().deleteProject(projectId);
    if (!deleted) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Project not found." } },
        { status: 404 }
      );
    }

    return NextResponse.json({ deleted: true }, { status: 200 });
  } catch (error) {
    return errorResponse(error);
  }
}
