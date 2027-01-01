import { NextResponse } from "next/server";
import { EnvConfigError } from "@/lib/env";
import { requireOwnerAuth } from "@/lib/auth/guard";
import { AuthError } from "@/lib/auth/types";
import { generateApiKey, toPublicApiKey } from "@/lib/security/api-keys";
import { getStorageProvider } from "@/lib/storage";
import { StorageError } from "@/lib/storage/types";
import type { PublicApiKey } from "@/lib/types";

function errorResponse(error: unknown): NextResponse {
  if (error instanceof AuthError) {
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

function readStringArray(
  value: unknown,
  fieldName: string
): string[] | undefined {
  if (value === undefined) return undefined;
  if (
    !Array.isArray(value) ||
    value.some((item) => typeof item !== "string")
  ) {
    throw new StorageError(
      "VALIDATION_ERROR",
      400,
      `${fieldName} must be an array of strings.`
    );
  }
  return value;
}

export async function GET(req: Request): Promise<NextResponse> {
  try {
    await requireOwnerAuth(req);
    const projects = await getStorageProvider().listProjects();
    return NextResponse.json({ projects }, { status: 200 });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const session = await requireOwnerAuth(req);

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
    if (typeof input.name !== "string") {
      throw new StorageError(
        "VALIDATION_ERROR",
        400,
        "Project name is required and must be a string."
      );
    }

    if (input.description !== undefined && typeof input.description !== "string") {
      throw new StorageError(
        "VALIDATION_ERROR",
        400,
        "Project description must be a string."
      );
    }

    if (input.slug !== undefined && typeof input.slug !== "string") {
      throw new StorageError(
        "VALIDATION_ERROR",
        400,
        "Project slug must be a string."
      );
    }

    if (
      input.enforceOrigin !== undefined &&
      typeof input.enforceOrigin !== "boolean"
    ) {
      throw new StorageError(
        "VALIDATION_ERROR",
        400,
        "enforceOrigin must be a boolean."
      );
    }

    if (
      input.mobileEnabled !== undefined &&
      typeof input.mobileEnabled !== "boolean"
    ) {
      throw new StorageError(
        "VALIDATION_ERROR",
        400,
        "mobileEnabled must be a boolean."
      );
    }

    const allowedOrigins = readStringArray(
      input.allowedOrigins,
      "allowedOrigins"
    );
    const allowedAppIds = readStringArray(
      input.allowedAppIds,
      "allowedAppIds"
    );

    const storage = getStorageProvider();
    await storage.ensureAppMeta(session.email);

    const project = await storage.createProject({
      name: input.name,
      ...(input.slug !== undefined ? { slug: input.slug } : {}),
      ...(input.description !== undefined
        ? { description: input.description }
        : {}),
      security: {
        web: {
          enabled: true,
          enforceOrigin:
            input.enforceOrigin !== undefined ? input.enforceOrigin : true,
          ...(allowedOrigins !== undefined ? { allowedOrigins } : {}),
        },
        mobile: {
          enabled:
            input.mobileEnabled !== undefined ? input.mobileEnabled : false,
          requireAppId: true,
          ...(allowedAppIds !== undefined ? { allowedAppIds } : {}),
        },
      },
    });

    const createdKeys: Array<{ record: PublicApiKey; rawKey: string }> = [];

    const shouldCreateWebKey =
      input.createInitialWebKey !== undefined
        ? Boolean(input.createInitialWebKey)
        : true;

    if (shouldCreateWebKey) {
      const webGen = generateApiKey("web");
      const webKey = await storage.createApiKey(project.id, {
        name: "Default Web Key",
        scope: "web",
        keyHash: webGen.keyHash,
        prefix: webGen.prefix,
        last4: webGen.last4,
      });
      createdKeys.push({
        record: toPublicApiKey(webKey),
        rawKey: webGen.rawKey,
      });
    }

    if (input.createInitialMobileKey === true) {
      const mobGen = generateApiKey("mobile");
      const mobKey = await storage.createApiKey(project.id, {
        name: "Default Mobile Key",
        scope: "mobile",
        keyHash: mobGen.keyHash,
        prefix: mobGen.prefix,
        last4: mobGen.last4,
      });
      createdKeys.push({
        record: toPublicApiKey(mobKey),
        rawKey: mobGen.rawKey,
      });
    }

    return NextResponse.json({ project, createdKeys }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
