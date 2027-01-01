import { NextResponse } from "next/server";
import { EnvConfigError } from "@/lib/env";
import { requireOwnerAuth } from "@/lib/auth/guard";
import { AuthError } from "@/lib/auth/types";
import { validateProjectId } from "@/lib/security/payload-validator";
import { SecurityError } from "@/lib/security/types";
import { getStorageProvider } from "@/lib/storage";
import { StorageError } from "@/lib/storage/types";

function errorResponse(error: unknown): NextResponse {
  if (error instanceof AuthError || error instanceof SecurityError) {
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
    { error: { code: "INTERNAL_ERROR", message: "Unexpected error." } },
    { status: 500 }
  );
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ projectId: string; userId: string }> }
): Promise<NextResponse> {
  try {
    await requireOwnerAuth(req);
    const { projectId, userId } = await context.params;
    const validId = validateProjectId(projectId);
    const deleted = await getStorageProvider().deleteUser(validId, userId);

    if (!deleted) {
      throw new StorageError(
        "NOT_FOUND",
        404,
        `User "${userId}" was not found.`
      );
    }

    return NextResponse.json({ deleted: true, userId }, { status: 200 });
  } catch (error) {
    return errorResponse(error);
  }
}
