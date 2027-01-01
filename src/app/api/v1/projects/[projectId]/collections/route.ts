import { NextResponse } from "next/server";
import { EnvConfigError } from "@/lib/env";
import { handleProjectCorsPreflight } from "@/lib/security/origin-guard";
import { validateProjectId } from "@/lib/security/payload-validator";
import { guardProjectRequest } from "@/lib/security/project-guard";
import { SecurityError } from "@/lib/security/types";
import { getStorageProvider } from "@/lib/storage";
import { StorageError } from "@/lib/storage/types";

function v1ErrorResponse(
  error: unknown,
  baseHeaders: Record<string, string> = {}
): NextResponse {
  const headers: Record<string, string> = {
    ...baseHeaders,
    ...(error instanceof SecurityError ? error.headers : {}),
  };

  if (error instanceof SecurityError) {
    return NextResponse.json(
      { error: { code: error.code, message: error.message } },
      { status: error.status, headers }
    );
  }
  if (error instanceof StorageError) {
    return NextResponse.json(
      { error: { code: error.code, message: error.message } },
      { status: error.status, headers }
    );
  }
  if (error instanceof EnvConfigError) {
    return NextResponse.json(
      { error: { code: "CONFIG_ERROR", message: error.message } },
      { status: 500, headers }
    );
  }
  return NextResponse.json(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected internal error occurred.",
      },
    },
    { status: 500, headers }
  );
}

export async function OPTIONS(
  req: Request,
  { params }: { params: Promise<{ projectId: string }> }
): Promise<Response> {
  try {
    const { projectId } = await params;
    validateProjectId(projectId);
    const project = await getStorageProvider().getProject(projectId);
    return handleProjectCorsPreflight(project, req);
  } catch (error) {
    return v1ErrorResponse(error);
  }
}

export async function GET(
  req: Request,
  { params }: { params: Promise<{ projectId: string }> }
): Promise<NextResponse> {
  let responseHeaders: Record<string, string> = {};
  try {
    const { projectId } = await params;
    const ctx = await guardProjectRequest(req, projectId, "crud");
    responseHeaders = { ...ctx.corsHeaders, ...ctx.rateLimitHeaders };

    const collections = await getStorageProvider().listCollections(projectId);
    return NextResponse.json(
      { collections },
      { status: 200, headers: responseHeaders }
    );
  } catch (error) {
    return v1ErrorResponse(error, responseHeaders);
  }
}
