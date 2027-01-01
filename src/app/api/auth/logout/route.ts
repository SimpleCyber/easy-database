import { NextResponse } from "next/server";
import { getClearedSessionCookieOptions } from "@/lib/auth/session";

export async function POST(_req?: Request): Promise<NextResponse> {
  void _req;
  const response = NextResponse.json(
    { authenticated: false },
    { status: 200 }
  );
  response.cookies.set({
    ...getClearedSessionCookieOptions(),
    value: "",
  });
  return response;
}
