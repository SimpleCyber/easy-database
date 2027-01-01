import { NextResponse } from "next/server";
import { EnvConfigError } from "@/lib/env";
import { requireOwnerAuth } from "@/lib/auth/guard";
import { AuthError } from "@/lib/auth/types";
import {
  validateCollectionName,
  validateDocId,
  validateDocumentData,
  validateProjectId,
  validateQueryParams,
} from "@/lib/security/payload-validator";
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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function extractDocumentPayload(body: unknown): {
  customId?: string;
  rawData: unknown;
} {
  if (!isPlainObject(body)) {
    throw new SecurityError(
      "INVALID_PAYLOAD",
      400,
      "Request body must be a plain JSON object."
    );
  }

  const keys = Object.keys(body);
  const onlyIdOrData = keys.every((k) => k === "id" || k === "data");

  if (
    onlyIdOrData &&
    Object.prototype.hasOwnProperty.call(body, "data") &&
    isPlainObject(body.data)
  ) {
    let customId: string | undefined;
    if (
      Object.prototype.hasOwnProperty.call(body, "id") &&
      body.id !== undefined
    ) {
      if (typeof body.id !== "string") {
        throw new SecurityError(
          "INVALID_DOCUMENT_ID",
          400,
          "Document ID must be a string."
        );
      }
      customId = validateDocId(body.id);
    }
    return { customId, rawData: body.data };
  }

  return { rawData: body };
}

export async function GET(
  req: Request,
  { params }: { params: Promise<{ projectId: string; collection: string }> }
): Promise<NextResponse> {
  try {
    await requireOwnerAuth(req);
    const { projectId, collection } = await params;
    validateProjectId(projectId);
    validateCollectionName(collection);

    const storage = getStorageProvider();
    const project = await storage.getProject(projectId);
    if (!project) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Project not found." } },
        { status: 404 }
      );
    }

    const opts = validateQueryParams(new URL(req.url).searchParams);
    const result = await storage.listDocuments(projectId, collection, opts);
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ projectId: string; collection: string }> }
): Promise<NextResponse> {
  try {
    await requireOwnerAuth(req);
    const { projectId, collection } = await params;
    validateProjectId(projectId);
    validateCollectionName(collection);

    const storage = getStorageProvider();
    const project = await storage.getProject(projectId);
    if (!project) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Project not found." } },
        { status: 404 }
      );
    }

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

    const { customId, rawData } = extractDocumentPayload(body);
    const validatedData = validateDocumentData(rawData);

    const document = await storage.createDocument(
      projectId,
      collection,
      validatedData,
      customId
    );

    return NextResponse.json({ document }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
