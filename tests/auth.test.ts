import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setTokenVerifierForTests } from "@/lib/auth/token-verifier";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import {
  POST as postSession,
  GET as getSession,
} from "@/app/api/auth/session/route";
import { POST as postLogout } from "@/app/api/auth/logout/route";
import { GET as getAdminOverview } from "@/app/api/admin/overview/route";
import {
  GET as getAdminProjects,
  POST as postAdminProjects,
} from "@/app/api/admin/projects/route";
import {
  applyDefaultTestEnv,
  createIsolatedStorage,
  createMockTokenVerifier,
  resetAllTestHooks,
  restoreEnv,
  snapshotEnv,
  TEST_OTHER_EMAIL,
  TEST_OWNER_EMAIL,
} from "./helpers/setup";

function extractSessionCookiePair(setCookieHeader: string | null): string {
  expect(setCookieHeader).toBeTruthy();
  const firstSegment = (setCookieHeader ?? "").split(";")[0]?.trim() ?? "";
  expect(firstSegment.startsWith(`${SESSION_COOKIE_NAME}=`)).toBe(true);
  return firstSegment;
}

describe("Authentication, single-email guard & CSRF protection", () => {
  let envSnapshot: Record<string, string | undefined>;

  beforeEach(() => {
    envSnapshot = snapshotEnv();
    applyDefaultTestEnv();
    createIsolatedStorage();
    setTokenVerifierForTests(
      createMockTokenVerifier({
        "owner-valid-token": {
          uid: "uid_owner_1",
          email: `  ${TEST_OWNER_EMAIL.toUpperCase()}  `,
          emailVerified: true,
          name: "App Owner",
        },
        "owner-unverified-token": {
          uid: "uid_owner_2",
          email: TEST_OWNER_EMAIL,
          emailVerified: false,
        },
        "other-user-token": {
          uid: "uid_intruder",
          email: TEST_OTHER_EMAIL,
          emailVerified: true,
          name: "Intruder",
        },
      })
    );
  });

  afterEach(() => {
    resetAllTestHooks();
    restoreEnv(envSnapshot);
  });

  it("rejects unauthenticated requests to auth/session and admin endpoints with 401", async () => {
    const resSession = await getSession(
      new Request("http://localhost:3000/api/auth/session")
    );
    expect(resSession.status).toBe(401);

    const resEmptyToken = await postSession(
      new Request("http://localhost:3000/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken: "" }),
      })
    );
    expect(resEmptyToken.status).toBe(401);

    const resOverview = await getAdminOverview(
      new Request("http://localhost:3000/api/admin/overview")
    );
    expect(resOverview.status).toBe(401);

    const resProjects = await getAdminProjects(
      new Request("http://localhost:3000/api/admin/projects")
    );
    expect(resProjects.status).toBe(401);

    const resCreate = await postAdminProjects(
      new Request("http://localhost:3000/api/admin/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Unauthorized" }),
      })
    );
    expect(resCreate.status).toBe(401);
  });

  it("rejects non-ALLOWED_EMAIL and unverified email tokens with 403", async () => {
    const resOtherSession = await postSession(
      new Request("http://localhost:3000/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken: "other-user-token" }),
      })
    );
    expect(resOtherSession.status).toBe(403);
    expect(resOtherSession.headers.get("set-cookie")).toBeNull();

    const resUnverified = await postSession(
      new Request("http://localhost:3000/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken: "owner-unverified-token" }),
      })
    );
    expect(resUnverified.status).toBe(403);
    expect(resUnverified.headers.get("set-cookie")).toBeNull();

    const resBearerOther = await getAdminOverview(
      new Request("http://localhost:3000/api/admin/overview", {
        headers: { Authorization: "Bearer other-user-token" },
      })
    );
    expect(resBearerOther.status).toBe(403);
  });

  it("issues an HttpOnly ed_session cookie for ALLOWED_EMAIL, authorizes admin APIs, and clears cookie on logout", async () => {
    const resLogin = await postSession(
      new Request("http://localhost:3000/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken: "owner-valid-token" }),
      })
    );
    expect(resLogin.status).toBe(200);
    const loginBody = await resLogin.json();
    expect(loginBody.authenticated).toBe(true);
    expect(loginBody.user.email).toBe(TEST_OWNER_EMAIL);

    const setCookie = resLogin.headers.get("set-cookie") ?? "";
    expect(setCookie.toLowerCase()).toContain("httponly");
    expect(setCookie.toLowerCase()).toContain("samesite=lax");
    expect(setCookie.toLowerCase()).toContain("path=/");

    const cookiePair = extractSessionCookiePair(setCookie);

    const resCheck = await getSession(
      new Request("http://localhost:3000/api/auth/session", {
        headers: { Cookie: cookiePair },
      })
    );
    expect(resCheck.status).toBe(200);
    const checkBody = await resCheck.json();
    expect(checkBody.authenticated).toBe(true);
    expect(checkBody.user.email).toBe(TEST_OWNER_EMAIL);

    const resOverviewCookie = await getAdminOverview(
      new Request("http://localhost:3000/api/admin/overview", {
        headers: { Cookie: cookiePair },
      })
    );
    expect(resOverviewCookie.status).toBe(200);

    const resOverviewBearer = await getAdminOverview(
      new Request("http://localhost:3000/api/admin/overview", {
        headers: { Authorization: "Bearer owner-valid-token" },
      })
    );
    expect(resOverviewBearer.status).toBe(200);

    const resLogout = await postLogout(
      new Request("http://localhost:3000/api/auth/logout", { method: "POST" })
    );
    expect(resLogout.status).toBe(200);
    const logoutBody = await resLogout.json();
    expect(logoutBody.authenticated).toBe(false);

    const clearedCookie = resLogout.headers.get("set-cookie") ?? "";
    expect(clearedCookie).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(clearedCookie.toLowerCase()).toContain("max-age=0");
  });

  it("enforces CSRF Origin/Referer host check on cookie-authenticated mutations", async () => {
    const resLogin = await postSession(
      new Request("http://localhost:3000/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken: "owner-valid-token" }),
      })
    );
    const cookiePair = extractSessionCookiePair(resLogin.headers.get("set-cookie"));

    // Cross-origin Origin header must be rejected with 403
    const resBadOrigin = await postAdminProjects(
      new Request("http://localhost:3000/api/admin/projects", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookiePair,
          Host: "localhost:3000",
          Origin: "https://evil.example.com",
        },
        body: JSON.stringify({ name: "CSRF Project" }),
      })
    );
    expect(resBadOrigin.status).toBe(403);

    // Null Origin must be rejected with 403
    const resNullOrigin = await postAdminProjects(
      new Request("http://localhost:3000/api/admin/projects", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookiePair,
          Host: "localhost:3000",
          Origin: "null",
        },
        body: JSON.stringify({ name: "CSRF Null" }),
      })
    );
    expect(resNullOrigin.status).toBe(403);

    // Mismatched Referer when Origin is absent must be rejected with 403
    const resBadReferer = await postAdminProjects(
      new Request("http://localhost:3000/api/admin/projects", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookiePair,
          Host: "localhost:3000",
          Referer: "https://evil.example.com/attack",
        },
        body: JSON.stringify({ name: "CSRF Referer" }),
      })
    );
    expect(resBadReferer.status).toBe(403);

    // Same-origin mutation succeeds with 201
    const resSameOrigin = await postAdminProjects(
      new Request("http://localhost:3000/api/admin/projects", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookiePair,
          Host: "localhost:3000",
          Origin: "http://localhost:3000",
        },
        body: JSON.stringify({ name: "Legit Project" }),
      })
    );
    expect(resSameOrigin.status).toBe(201);
  });
});
