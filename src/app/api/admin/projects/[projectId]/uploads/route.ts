import { NextResponse } from "next/server";
import { EnvConfigError } from "@/lib/env";
import { requireOwnerAuth } from "@/lib/auth/guard";
import { AuthError } from "@/lib/auth/types";
import { getCloudinaryClient } from "@/lib/cloudinary";
import { CloudinaryError } from "@/lib/cloudinary/types";
import {
  validateImageFile,
  validateUploadFolder,
} from "@/lib/cloudinary/validator";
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
  if (error instanceof CloudinaryError) {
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

    const uploads = await storage.listUploads(projectId, limit);
    return NextResponse.json({ uploads }, { status: 200 });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(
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
        { status: 400 }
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

    const upload = await storage.recordUpload(projectId, {
      publicId: uploaded.publicId,
      url: uploaded.url,
      format: uploaded.format || validated.format,
      mimeType: validated.mimeType,
      bytes: uploaded.bytes || validated.bytes,
      width: uploaded.width,
      height: uploaded.height,
      folder: uploaded.folder,
    });

    return NextResponse.json({ upload }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
