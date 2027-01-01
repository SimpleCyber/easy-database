import { NextResponse } from "next/server";
import { EnvConfigError } from "@/lib/env";
import {
  createProjectUserToken,
  toPublicProjectUser,
  verifyUserPassword,
} from "@/lib/auth/project-users";
import { AuthError } from "@/lib/auth/types";
import { handleProjectCorsPreflight } from "@/lib/security/origin-guard";
import { validateProjectId } from "@/lib/security/payload-validator";
import { guardProjectRequest } from "@/lib/security/project-guard";
import { SecurityError } from "@/lib/security/types";
import { getStorageProvider } from "@/lib/storage";
import { StorageError } from "@/lib/storage/types";

function authErrorResponse(
  error: unknown,
  baseHeaders: Record<string, string> = {}
): NextResponse {
  const headers: Record<string, string> = {
    ...baseHeaders,
    ...(error instanceof SecurityError ? error.headers : {}),
  };
  if (error instanceof SecurityError || error instanceof AuthError) {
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
    { error: { code: "INTERNAL_ERROR", message: "Unexpected error." } },
    { status: 500, headers }
  );
}

export async function OPTIONS(
  req: Request,
  context: { params: Promise<{ projectId: string }> }
): Promise<Response> {
  const { projectId } = await context.params;
  try {
    const validId = validateProjectId(projectId);
    const project = await getStorageProvider().getProject(validId);
    return handleProjectCorsPreflight(project, req);
  } catch (error) {
    return authErrorResponse(error);
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ projectId: string }> }
): Promise<NextResponse> {
  let corsHeaders: Record<string, string> = {};
  try {
    const { projectId } = await context.params;
    const validId = validateProjectId(projectId);
    const guard = await guardProjectRequest(req, validId, "crud");
    corsHeaders = guard.corsHeaders;

    const body = (await req.json().catch(() => null)) as {
      email?: unknown;
      password?: unknown;
    } | null;

    if (!body || typeof body !== "object") {
      throw new SecurityError(
        "INVALID_PAYLOAD",
        400,
        "Request body must be a JSON object."
      );
    }

    const email =
      typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!email || !password) {
      throw new AuthError(
        "INVALID_CREDENTIALS",
        401,
        "Email and password are required."
      );
    }

    const storage = getStorageProvider();
    const user = await storage.getUserByEmail(validId, email);
    if (!user || user.disabled) {
      throw new AuthError(
        "INVALID_CREDENTIALS",
        401,
        "Invalid email or password."
      );
    }

    const validPassword = await verifyUserPassword(password, user.passwordHash);
    if (!validPassword) {
      throw new AuthError(
        "INVALID_CREDENTIALS",
        401,
        "Invalid email or password."
      );
    }

    const updated = (await storage.touchUserLogin(validId, user.id)) ?? user;
    const token = await createProjectUserToken(updated);

    return NextResponse.json(
      { user: toPublicProjectUser(updated), token },
      { status: 200, headers: corsHeaders }
    );
  } catch (error) {
    return authErrorResponse(error, corsHeaders);
  }
}
