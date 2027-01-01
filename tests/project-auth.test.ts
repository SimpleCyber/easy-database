import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { POST as signup } from "@/app/api/v1/projects/[projectId]/auth/signup/route";
import { POST as login } from "@/app/api/v1/projects/[projectId]/auth/login/route";
import { POST as googleAuth } from "@/app/api/v1/projects/[projectId]/auth/google/route";
import { GET as getMe } from "@/app/api/v1/projects/[projectId]/auth/me/route";
import { GET as adminListUsers } from "@/app/api/admin/projects/[projectId]/users/route";
import { DELETE as adminDeleteUser } from "@/app/api/admin/projects/[projectId]/users/[userId]/route";
import { setProjectGoogleTokenVerifierForTests } from "@/lib/auth/project-users";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import {
  applyDefaultTestEnv,
  createIsolatedStorage,
  createProjectFixture,
  resetAllTestHooks,
  restoreEnv,
  snapshotEnv,
} from "./helpers/setup";

describe("v1 Project End-User Authentication & Admin Users API", () => {
  let envSnapshot: Record<string, string | undefined>;
  let projectIdA: string;
  let webKeyA: string;
  let projectIdB: string;
  let webKeyB: string;

  const ALLOWED_ORIGIN = "https://app.example.com";

  beforeEach(async () => {
    envSnapshot = snapshotEnv();
    applyDefaultTestEnv();
    const { provider } = createIsolatedStorage();

    const fixA = await createProjectFixture(provider, {
      name: "Auth App A",
      security: {
        web: {
          enabled: true,
          enforceOrigin: true,
          allowedOrigins: [ALLOWED_ORIGIN],
        },
      },
    });
    projectIdA = fixA.project.id;
    webKeyA = fixA.webKey!;

    const fixB = await createProjectFixture(provider, {
      name: "Auth App B",
      security: {
        web: {
          enabled: true,
          enforceOrigin: true,
          allowedOrigins: [ALLOWED_ORIGIN],
        },
      },
    });
    projectIdB = fixB.project.id;
    webKeyB = fixB.webKey!;
  });

  afterEach(() => {
    setProjectGoogleTokenVerifierForTests(null);
    resetAllTestHooks();
    restoreEnv(envSnapshot);
  });

  it("supports email/password signup, login, /auth/me, and rejects duplicates or bad passwords", async () => {
    const signupRes = await signup(
      new Request(`http://localhost/api/v1/projects/${projectIdA}/auth/signup`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: ALLOWED_ORIGIN,
          "X-API-Key": webKeyA,
        },
        body: JSON.stringify({
          email: "alice@example.com",
          password: "secretPassword123",
          displayName: "Alice",
        }),
      }),
      { params: Promise.resolve({ projectId: projectIdA }) }
    );
    expect(signupRes.status).toBe(201);
    const signupJson = (await signupRes.json()) as {
      user: Record<string, unknown>;
      token: string;
    };
    expect(signupJson.user.email).toBe("alice@example.com");
    expect(signupJson.user.provider).toBe("password");
    expect(signupJson.user.passwordHash).toBeUndefined();
    expect(typeof signupJson.token).toBe("string");

    // Duplicate signup returns 409
    const dupRes = await signup(
      new Request(`http://localhost/api/v1/projects/${projectIdA}/auth/signup`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: ALLOWED_ORIGIN,
          "X-API-Key": webKeyA,
        },
        body: JSON.stringify({
          email: "alice@example.com",
          password: "secretPassword123",
        }),
      }),
      { params: Promise.resolve({ projectId: projectIdA }) }
    );
    expect(dupRes.status).toBe(409);

    // Wrong password returns 401
    const badLoginRes = await login(
      new Request(`http://localhost/api/v1/projects/${projectIdA}/auth/login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: ALLOWED_ORIGIN,
          "X-API-Key": webKeyA,
        },
        body: JSON.stringify({
          email: "alice@example.com",
          password: "wrongPassword",
        }),
      }),
      { params: Promise.resolve({ projectId: projectIdA }) }
    );
    expect(badLoginRes.status).toBe(401);

    // Valid login returns 200 and token
    const loginRes = await login(
      new Request(`http://localhost/api/v1/projects/${projectIdA}/auth/login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: ALLOWED_ORIGIN,
          "X-API-Key": webKeyA,
        },
        body: JSON.stringify({
          email: "alice@example.com",
          password: "secretPassword123",
        }),
      }),
      { params: Promise.resolve({ projectId: projectIdA }) }
    );
    expect(loginRes.status).toBe(200);
    const loginJson = (await loginRes.json()) as { token: string };

    // /auth/me succeeds for Project A
    const meRes = await getMe(
      new Request(`http://localhost/api/v1/projects/${projectIdA}/auth/me`, {
        method: "GET",
        headers: {
          Origin: ALLOWED_ORIGIN,
          "X-API-Key": webKeyA,
          Authorization: `Bearer ${loginJson.token}`,
        },
      }),
      { params: Promise.resolve({ projectId: projectIdA }) }
    );
    expect(meRes.status).toBe(200);
    const meJson = (await meRes.json()) as { user: { email: string } };
    expect(meJson.user.email).toBe("alice@example.com");

    // Cross-project token is rejected on Project B
    const crossMeRes = await getMe(
      new Request(`http://localhost/api/v1/projects/${projectIdB}/auth/me`, {
        method: "GET",
        headers: {
          Origin: ALLOWED_ORIGIN,
          "X-API-Key": webKeyB,
          Authorization: `Bearer ${loginJson.token}`,
        },
      }),
      { params: Promise.resolve({ projectId: projectIdB }) }
    );
    expect(crossMeRes.status).toBe(401);
  });

  it("supports Google/Gmail authentication and admin user listing & deletion", async () => {
    setProjectGoogleTokenVerifierForTests(async (idToken) => {
      if (idToken === "valid-google-token") {
        return {
          email: "gmailuser@gmail.com",
          emailVerified: true,
          displayName: "Gmail User",
        };
      }
      throw new Error("Invalid token");
    });

    // Disallowed origin rejected (403)
    const badOriginRes = await googleAuth(
      new Request(`http://localhost/api/v1/projects/${projectIdA}/auth/google`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://evil.example.com",
          "X-API-Key": webKeyA,
        },
        body: JSON.stringify({ idToken: "valid-google-token" }),
      }),
      { params: Promise.resolve({ projectId: projectIdA }) }
    );
    expect(badOriginRes.status).toBe(403);

    // Valid Google auth
    const googleRes = await googleAuth(
      new Request(`http://localhost/api/v1/projects/${projectIdA}/auth/google`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: ALLOWED_ORIGIN,
          "X-API-Key": webKeyA,
        },
        body: JSON.stringify({ idToken: "valid-google-token" }),
      }),
      { params: Promise.resolve({ projectId: projectIdA }) }
    );
    expect(googleRes.status).toBe(200);
    const googleJson = (await googleRes.json()) as {
      user: { id: string; email: string; provider: string };
      token: string;
    };
    expect(googleJson.user.email).toBe("gmailuser@gmail.com");
    expect(googleJson.user.provider).toBe("google");

    // Admin list users requires owner auth
    const unauthAdmin = await adminListUsers(
      new Request(`http://localhost/api/admin/projects/${projectIdA}/users`),
      { params: Promise.resolve({ projectId: projectIdA }) }
    );
    expect(unauthAdmin.status).toBe(401);

    const ownerCookie = `${SESSION_COOKIE_NAME}=${await createSessionToken({
      uid: "owner_1",
      email: "owner@example.com",
    })}`;
    const listRes = await adminListUsers(
      new Request(`http://localhost/api/admin/projects/${projectIdA}/users`, {
        headers: { Cookie: ownerCookie },
      }),
      { params: Promise.resolve({ projectId: projectIdA }) }
    );
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as {
      users: Array<{ id: string; email: string; passwordHash?: string }>;
    };
    expect(listJson.users).toHaveLength(1);
    expect(listJson.users[0].email).toBe("gmailuser@gmail.com");
    expect(listJson.users[0].passwordHash).toBeUndefined();

    // Admin delete user
    const delRes = await adminDeleteUser(
      new Request(
        `http://localhost/api/admin/projects/${projectIdA}/users/${googleJson.user.id}`,
        {
          method: "DELETE",
          headers: { Cookie: ownerCookie },
        }
      ),
      {
        params: Promise.resolve({
          projectId: projectIdA,
          userId: googleJson.user.id,
        }),
      }
    );
    expect(delRes.status).toBe(200);
  });
});
