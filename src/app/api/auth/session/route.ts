import { NextResponse } from "next/server";
import { EnvConfigError } from "@/lib/env";
import { AuthError, type OwnerUser } from "@/lib/auth/types";
import { requireOwnerAuth } from "@/lib/auth/guard";
import {
  createSessionToken,
  getSessionCookieOptions,
} from "@/lib/auth/session";
import { verifyFirebaseIdToken } from "@/lib/auth/token-verifier";
import { getStorageProvider } from "@/lib/storage";
import { StorageError } from "@/lib/storage/types";

function errorResponse(error: unknown): NextResponse {
  if (error instanceof AuthError) {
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

export async function POST(req: Request): Promise<NextResponse> {
  try {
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

    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return NextResponse.json(
        {
          error: {
            code: "INVALID_PAYLOAD",
            message: "Request body must be a JSON object.",
          },
        },
        { status: 400 }
      );
    }

    const idToken =
      typeof (body as Record<string, unknown>).idToken === "string"
        ? ((body as Record<string, unknown>).idToken as string)
        : "";

    const verified = await verifyFirebaseIdToken(idToken);
    const user: OwnerUser = {
      uid: verified.uid,
      email: verified.email,
      ...(verified.name ? { name: verified.name } : {}),
      ...(verified.picture ? { picture: verified.picture } : {}),
    };

    await getStorageProvider().ensureAppMeta(user.email);
    const sessionToken = await createSessionToken(user);

    const response = NextResponse.json(
      { authenticated: true, user },
      { status: 200 }
    );
    response.cookies.set({
      ...getSessionCookieOptions(),
      value: sessionToken,
    });
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const session = await requireOwnerAuth(req);
    const user: OwnerUser = {
      uid: session.sub,
      email: session.email,
      ...(session.name ? { name: session.name } : {}),
      ...(session.picture ? { picture: session.picture } : {}),
    };
    return NextResponse.json({ authenticated: true, user }, { status: 200 });
  } catch (error) {
    return errorResponse(error);
  }
}
