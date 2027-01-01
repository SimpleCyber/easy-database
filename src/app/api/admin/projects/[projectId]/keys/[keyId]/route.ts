import { NextResponse } from "next/server";
import { EnvConfigError } from "@/lib/env";
import { requireOwnerAuth } from "@/lib/auth/guard";
import { AuthError } from "@/lib/auth/types";
import { validateProjectId } from "@/lib/security/payload-validator";
import { SecurityError } from "@/lib/security/types";
import { getStorageProvider } from "@/lib/storage";
import { StorageError } from "@/lib/storage/types";

const KEY_ID_REGEX = /^[a-zA-Z0-9_-]{4,64}$/;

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

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ projectId: string; keyId: string }> }
): Promise<NextResponse> {
  try {
    await requireOwnerAuth(req);
    const { projectId, keyId } = await params;
    validateProjectId(projectId);

    if (!keyId || !KEY_ID_REGEX.test(keyId)) {
      throw new StorageError(
        "VALIDATION_ERROR",
        400,
        "Invalid API key ID format."
      );
    }

    const storage = getStorageProvider();
    const project = await storage.getProject(projectId);
    if (!project) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Project not found." } },
        { status: 404 }
      );
    }

    const revoked = await storage.revokeApiKey(projectId, keyId);
    if (!revoked) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "API key not found." } },
        { status: 404 }
      );
    }

    return NextResponse.json({ revoked: true }, { status: 200 });
  } catch (error) {
    return errorResponse(error);
  }
}
