import { NextResponse } from "next/server";
import { EnvConfigError } from "@/lib/env";
import { requireOwnerAuth } from "@/lib/auth/guard";
import { AuthError } from "@/lib/auth/types";
import { generateApiKey, toPublicApiKey } from "@/lib/security/api-keys";
import { validateProjectId } from "@/lib/security/payload-validator";
import { SecurityError } from "@/lib/security/types";
import { getStorageProvider } from "@/lib/storage";
import { StorageError } from "@/lib/storage/types";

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

export async function POST(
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
    if (typeof input.name !== "string" || !input.name.trim()) {
      throw new StorageError(
        "VALIDATION_ERROR",
        400,
        "API key name is required."
      );
    }

    if (input.scope !== "web" && input.scope !== "mobile") {
      throw new StorageError(
        "VALIDATION_ERROR",
        400,
        "API key scope must be 'web' or 'mobile'."
      );
    }

    const generated = generateApiKey(input.scope);
    const record = await getStorageProvider().createApiKey(projectId, {
      name: input.name.trim(),
      scope: input.scope,
      keyHash: generated.keyHash,
      prefix: generated.prefix,
      last4: generated.last4,
    });

    return NextResponse.json(
      { key: toPublicApiKey(record), rawKey: generated.rawKey },
      { status: 201 }
    );
  } catch (error) {
    return errorResponse(error);
  }
}
