import { NextResponse } from "next/server";
import { EnvConfigError } from "@/lib/env";
import { getCloudinaryClient } from "@/lib/cloudinary";
import { CloudinaryError } from "@/lib/cloudinary/types";
import {
  validateImageFile,
  validateUploadFolder,
} from "@/lib/cloudinary/validator";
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
  if (error instanceof CloudinaryError) {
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
    const ctx = await guardProjectRequest(req, projectId, "upload");
    responseHeaders = { ...ctx.corsHeaders, ...ctx.rateLimitHeaders };

    const rawLimit = new URL(req.url).searchParams.get("limit");
    let limit = 50;
    if (rawLimit !== null && rawLimit !== "") {
      if (!/^\d+$/.test(rawLimit.trim())) {
        throw new SecurityError(
          "INVALID_QUERY",
          400,
          "Query parameter 'limit' must be a positive integer."
        );
      }
      const parsed = Number.parseInt(rawLimit.trim(), 10);
      if (parsed < 1) {
        throw new SecurityError(
          "INVALID_QUERY",
          400,
          "Query parameter 'limit' must be at least 1."
        );
      }
      limit = Math.min(100, parsed);
    }

    const uploads = await getStorageProvider().listUploads(projectId, limit);
    return NextResponse.json(
      { uploads },
      { status: 200, headers: responseHeaders }
    );
  } catch (error) {
    return v1ErrorResponse(error, responseHeaders);
  }
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ projectId: string }> }
): Promise<NextResponse> {
  let responseHeaders: Record<string, string> = {};
  try {
    const { projectId } = await params;
    const ctx = await guardProjectRequest(req, projectId, "upload");
    responseHeaders = { ...ctx.corsHeaders, ...ctx.rateLimitHeaders };

    let formData: FormData;
    try {
      formData = await req.formData();
    } catch {
      return NextResponse.json(
        {
          error: {
            code: "INVALID_MULTIPART",
            message: "Request body must be valid multipart/form-data.",
          },
        },
        { status: 400, headers: responseHeaders }
      );
    }

    const file = formData.get("file");
    const subFolder = validateUploadFolder(formData.get("folder"));
    const validated = await validateImageFile(file);

    const targetFolder = subFolder ? `${projectId}/${subFolder}` : projectId;
    const uploaded = await getCloudinaryClient().uploadImage({
      buffer: validated.buffer,
      mimeType: validated.mimeType,
      folder: targetFolder,
      filename: validated.originalName,
    });

    const upload = await getStorageProvider().recordUpload(projectId, {
      publicId: uploaded.publicId,
      url: uploaded.url,
      format: uploaded.format || validated.format,
      mimeType: validated.mimeType,
      bytes: uploaded.bytes || validated.bytes,
      width: uploaded.width,
      height: uploaded.height,
      folder: uploaded.folder,
    });

    return NextResponse.json(
      { upload },
      { status: 201, headers: responseHeaders }
    );
  } catch (error) {
    return v1ErrorResponse(error, responseHeaders);
  }
}
