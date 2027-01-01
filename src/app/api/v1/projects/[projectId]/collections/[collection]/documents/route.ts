import { NextResponse } from "next/server";
import { EnvConfigError } from "@/lib/env";
import { handleProjectCorsPreflight } from "@/lib/security/origin-guard";
import {
  validateCollectionName,
  validateDocId,
  validateDocumentData,
  validateProjectId,
  validateQueryParams,
} from "@/lib/security/payload-validator";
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
      "Document payload must be a plain JSON object."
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

export async function OPTIONS(
  req: Request,
  { params }: { params: Promise<{ projectId: string; collection: string }> }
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
  { params }: { params: Promise<{ projectId: string; collection: string }> }
): Promise<NextResponse> {
  let responseHeaders: Record<string, string> = {};
  try {
    const { projectId, collection } = await params;
    const ctx = await guardProjectRequest(req, projectId, "crud");
    responseHeaders = { ...ctx.corsHeaders, ...ctx.rateLimitHeaders };

    validateCollectionName(collection);
    const opts = validateQueryParams(new URL(req.url).searchParams);
    const result = await getStorageProvider().listDocuments(
      projectId,
      collection,
      opts
    );

    return NextResponse.json(result, { status: 200, headers: responseHeaders });
  } catch (error) {
    return v1ErrorResponse(error, responseHeaders);
  }
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ projectId: string; collection: string }> }
): Promise<NextResponse> {
  let responseHeaders: Record<string, string> = {};
  try {
    const { projectId, collection } = await params;
    const ctx = await guardProjectRequest(req, projectId, "crud");
    responseHeaders = { ...ctx.corsHeaders, ...ctx.rateLimitHeaders };

    validateCollectionName(collection);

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
          { status: 400, headers: responseHeaders }
        );
      }
      throw error;
    }

    const { customId, rawData } = extractDocumentPayload(body);
    const validData = validateDocumentData(rawData);

    const document = await getStorageProvider().createDocument(
      projectId,
      collection,
      validData,
      customId
    );

    return NextResponse.json(
      { document },
      { status: 201, headers: responseHeaders }
    );
  } catch (error) {
    return v1ErrorResponse(error, responseHeaders);
  }
}
