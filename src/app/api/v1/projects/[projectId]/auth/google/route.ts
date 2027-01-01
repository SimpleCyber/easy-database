import { NextResponse } from "next/server";
import { EnvConfigError } from "@/lib/env";
import {
  createProjectUserToken,
  toPublicProjectUser,
  verifyExternalGoogleIdToken,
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
      idToken?: unknown;
    } | null;

    if (!body || typeof body !== "object" || typeof body.idToken !== "string") {
      throw new AuthError("INVALID_TOKEN", 400, "Google idToken is required.");
    }

    const verified = await verifyExternalGoogleIdToken(body.idToken);
    const storage = getStorageProvider();
    let user = await storage.getUserByEmail(validId, verified.email);

    if (user) {
      if (user.disabled) {
        throw new AuthError(
          "USER_DISABLED",
          403,
          "This user account has been disabled."
        );
      }
      user =
        (await storage.touchUserLogin(validId, user.id, {
          displayName: verified.displayName ?? user.displayName,
          photoUrl: verified.photoUrl ?? user.photoUrl,
          emailVerified: true,
        })) ?? user;
    } else {
      user = await storage.createUser(validId, {
        email: verified.email,
        displayName: verified.displayName ?? null,
        photoUrl: verified.photoUrl ?? null,
        provider: "google",
        emailVerified: verified.emailVerified,
        passwordHash: null,
      });
    }

    const token = await createProjectUserToken(user);
    return NextResponse.json(
      { user: toPublicProjectUser(user), token },
      { status: 200, headers: corsHeaders }
    );
  } catch (error) {
    return authErrorResponse(error, corsHeaders);
  }
}
