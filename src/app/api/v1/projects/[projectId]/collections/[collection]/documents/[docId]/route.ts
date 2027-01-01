import { NextResponse } from "next/server";
import { EnvConfigError } from "@/lib/env";
import { handleProjectCorsPreflight } from "@/lib/security/origin-guard";
import {
  validateCollectionName,
  validateDocId,
  validateDocumentData,
  validateProjectId,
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

function extractUpdatePayload(body: unknown): unknown {
  if (!isPlainObject(body)) {
    throw new SecurityError(
      "INVALID_PAYLOAD",
      400,
      "Document payload must be a plain JSON object."
    );
  }

  const keys = Object.getOwnPropertyNames(body);
  if (keys.length === 1 && keys[0] === "data" && isPlainObject(body.data)) {
    return body.data;
  }

  return body;
}

export async function OPTIONS(
  req: Request,
  {
    params,
  }: {
    params: Promise<{ projectId: string; collection: string; docId: string }>;
  }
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
  {
    params,
  }: {
    params: Promise<{ projectId: string; collection: string; docId: string }>;
  }
): Promise<NextResponse> {
  let responseHeaders: Record<string, string> = {};
  try {
    const { projectId, collection, docId } = await params;
    const ctx = await guardProjectRequest(req, projectId, "crud");
    responseHeaders = { ...ctx.corsHeaders, ...ctx.rateLimitHeaders };

    validateCollectionName(collection);
    validateDocId(docId);

    const document = await getStorageProvider().getDocument(
      projectId,
      collection,
      docId
    );
    if (!document) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Document not found." } },
        { status: 404, headers: responseHeaders }
      );
    }

    return NextResponse.json(
      { document },
      { status: 200, headers: responseHeaders }
    );
  } catch (error) {
    return v1ErrorResponse(error, responseHeaders);
  }
}

export async function PUT(
  req: Request,
  {
    params,
  }: {
    params: Promise<{ projectId: string; collection: string; docId: string }>;
  }
): Promise<NextResponse> {
  let responseHeaders: Record<string, string> = {};
  try {
    const { projectId, collection, docId } = await params;
    const ctx = await guardProjectRequest(req, projectId, "crud");
    responseHeaders = { ...ctx.corsHeaders, ...ctx.rateLimitHeaders };

    validateCollectionName(collection);
    validateDocId(docId);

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

    const validData = validateDocumentData(extractUpdatePayload(body));
    const document = await getStorageProvider().replaceDocument(
      projectId,
      collection,
      docId,
      validData
    );
    if (!document) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Document not found." } },
        { status: 404, headers: responseHeaders }
      );
    }

    return NextResponse.json(
      { document },
      { status: 200, headers: responseHeaders }
    );
  } catch (error) {
    return v1ErrorResponse(error, responseHeaders);
  }
}

export async function PATCH(
  req: Request,
  {
    params,
  }: {
    params: Promise<{ projectId: string; collection: string; docId: string }>;
  }
): Promise<NextResponse> {
  let responseHeaders: Record<string, string> = {};
  try {
    const { projectId, collection, docId } = await params;
    const ctx = await guardProjectRequest(req, projectId, "crud");
    responseHeaders = { ...ctx.corsHeaders, ...ctx.rateLimitHeaders };

    validateCollectionName(collection);
    validateDocId(docId);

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

    const validPatch = validateDocumentData(extractUpdatePayload(body));
    const document = await getStorageProvider().patchDocument(
      projectId,
      collection,
      docId,
      validPatch
    );
    if (!document) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Document not found." } },
        { status: 404, headers: responseHeaders }
      );
    }

    return NextResponse.json(
      { document },
      { status: 200, headers: responseHeaders }
    );
  } catch (error) {
    return v1ErrorResponse(error, responseHeaders);
  }
}

export async function DELETE(
  req: Request,
  {
    params,
  }: {
    params: Promise<{ projectId: string; collection: string; docId: string }>;
  }
): Promise<NextResponse> {
  let responseHeaders: Record<string, string> = {};
  try {
    const { projectId, collection, docId } = await params;
    const ctx = await guardProjectRequest(req, projectId, "crud");
    responseHeaders = { ...ctx.corsHeaders, ...ctx.rateLimitHeaders };

    validateCollectionName(collection);
    validateDocId(docId);

    const deleted = await getStorageProvider().deleteDocument(
      projectId,
      collection,
      docId
    );
    if (!deleted) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Document not found." } },
        { status: 404, headers: responseHeaders }
      );
    }

    return NextResponse.json(
      { deleted: true },
      { status: 200, headers: responseHeaders }
    );
  } catch (error) {
    return v1ErrorResponse(error, responseHeaders);
  }
}
