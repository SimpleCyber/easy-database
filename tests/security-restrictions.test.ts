import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setRateLimiterForTests } from "@/lib/security/rate-limiter";
import type { RateLimiter, RateLimitResult } from "@/lib/security/types";
import {
  GET as listCollections,
  OPTIONS as optionsCollections,
} from "@/app/api/v1/projects/[projectId]/collections/route";
import {
  GET as listDocuments,
  OPTIONS as optionsDocuments,
} from "@/app/api/v1/projects/[projectId]/collections/[collection]/documents/route";
import { OPTIONS as optionsDocument } from "@/app/api/v1/projects/[projectId]/collections/[collection]/documents/[docId]/route";
import { OPTIONS as optionsUploads } from "@/app/api/v1/projects/[projectId]/uploads/route";
import {
  applyDefaultTestEnv,
  createIsolatedStorage,
  createProjectFixture,
  resetAllTestHooks,
  restoreEnv,
  snapshotEnv,
} from "./helpers/setup";

describe("API keys, web Origin/Referer CORS, mobile App ID & rate limiting", () => {
  let envSnapshot: Record<string, string | undefined>;
  let projectId: string;
  let webKey: string;
  let webKeyId: string;
  let mobileKey: string;
  let provider: ReturnType<typeof createIsolatedStorage>["provider"];

  beforeEach(async () => {
    envSnapshot = snapshotEnv();
    applyDefaultTestEnv();
    ({ provider } = createIsolatedStorage());

    const fix = await createProjectFixture(provider, {
      name: "Secured Project",
      createWebKey: true,
      createMobileKey: true,
      security: {
        web: {
          enabled: true,
          enforceOrigin: true,
          allowedOrigins: [
            "HTTPS://App.Example.COM/",
            "http://localhost:5173/",
          ],
        },
        mobile: {
          enabled: true,
          requireAppId: true,
          allowedAppIds: ["com.example.mobile", "ios:com.example.mobile"],
        },
      },
    });

    projectId = fix.project.id;
    webKey = fix.webKey!;
    webKeyId = fix.webKeyId!;
    mobileKey = fix.mobileKey!;
  });

  afterEach(() => {
    resetAllTestHooks();
    restoreEnv(envSnapshot);
  });

  it("rejects missing, invalid, and revoked API keys with 401 and disabled projects with 403", async () => {
    const url = `http://localhost:3000/api/v1/projects/${projectId}/collections/notes/documents`;
    const params = { params: Promise.resolve({ projectId, collection: "notes" }) };

    const resMissing = await listDocuments(
      new Request(url, { headers: { Origin: "https://app.example.com" } }),
      params
    );
    expect(resMissing.status).toBe(401);

    const resInvalid = await listDocuments(
      new Request(url, {
        headers: {
          "X-API-Key": "ed_web_invalid_key",
          Origin: "https://app.example.com",
        },
      }),
      params
    );
    expect(resInvalid.status).toBe(401);
    // Permitted Origin still receives non-wildcard CORS on 4xx error
    expect(resInvalid.headers.get("access-control-allow-origin")).toBe(
      "https://app.example.com"
    );
    expect(resInvalid.headers.get("vary")).toBe("Origin");

    // Revoke webKey -> 401
    await provider.revokeApiKey(projectId, webKeyId);
    const resRevoked = await listDocuments(
      new Request(url, {
        headers: {
          "X-API-Key": webKey,
          Origin: "https://app.example.com",
        },
      }),
      params
    );
    expect(resRevoked.status).toBe(401);

    // Disable project -> 403 (using mobileKey)
    await provider.updateProject(projectId, { status: "disabled" });
    const resDisabled = await listDocuments(
      new Request(url, {
        headers: {
          "X-API-Key": mobileKey,
          "X-Mobile-App-Id": "com.example.mobile",
        },
      }),
      params
    );
    expect(resDisabled.status).toBe(403);
  });

  it("enforces web Origin/Referer restrictions, normalizes ports/trailing slashes, and handles OPTIONS preflight", async () => {
    const docsUrl = `http://localhost:3000/api/v1/projects/${projectId}/collections/notes/documents`;
    const colsUrl = `http://localhost:3000/api/v1/projects/${projectId}/collections`;
    const docUrl = `${docsUrl}/doc_1`;
    const uploadsUrl = `http://localhost:3000/api/v1/projects/${projectId}/uploads`;

    // Missing both Origin and Referer -> 403 without ACAO
    const resMissingHeaders = await listDocuments(
      new Request(docsUrl, { headers: { "X-API-Key": webKey } }),
      { params: Promise.resolve({ projectId, collection: "notes" }) }
    );
    expect(resMissingHeaders.status).toBe(403);
    expect(resMissingHeaders.headers.get("access-control-allow-origin")).toBeNull();

    // Disallowed Origin even when Referer is spoofed to allowed origin -> 403
    const resSpoofedReferer = await listDocuments(
      new Request(docsUrl, {
        headers: {
          "X-API-Key": webKey,
          Origin: "https://attacker.example.com",
          Referer: "https://app.example.com/dashboard",
        },
      }),
      { params: Promise.resolve({ projectId, collection: "notes" }) }
    );
    expect(resSpoofedReferer.status).toBe(403);
    expect(resSpoofedReferer.headers.get("access-control-allow-origin")).toBeNull();

    // Allowed Origin with port normalization -> 200 + exact ACAO + Vary: Origin
    const resAllowedPort = await listDocuments(
      new Request(docsUrl, {
        headers: {
          "X-API-Key": webKey,
          Origin: "http://localhost:5173",
        },
      }),
      { params: Promise.resolve({ projectId, collection: "notes" }) }
    );
    expect(resAllowedPort.status).toBe(200);
    expect(resAllowedPort.headers.get("access-control-allow-origin")).toBe(
      "http://localhost:5173"
    );
    expect(resAllowedPort.headers.get("vary")).toBe("Origin");

    // Referer fallback when Origin is absent -> 200
    const resRefererFallback = await listCollections(
      new Request(colsUrl, {
        headers: {
          Authorization: `Bearer ${webKey}`,
          Referer: "https://app.example.com/some/path?x=1",
        },
      }),
      { params: Promise.resolve({ projectId }) }
    );
    expect(resRefererFallback.status).toBe(200);
    expect(resRefererFallback.headers.get("access-control-allow-origin")).toBe(
      "https://app.example.com"
    );

    // OPTIONS preflight checks across all v1 endpoints
    const preflightChecks = [
      optionsCollections(
        new Request(colsUrl, {
          method: "OPTIONS",
          headers: { Origin: "https://app.example.com" },
        }),
        { params: Promise.resolve({ projectId }) }
      ),
      optionsDocuments(
        new Request(docsUrl, {
          method: "OPTIONS",
          headers: { Origin: "http://localhost:5173" },
        }),
        { params: Promise.resolve({ projectId, collection: "notes" }) }
      ),
      optionsDocument(
        new Request(docUrl, {
          method: "OPTIONS",
          headers: { Origin: "https://app.example.com" },
        }),
        { params: Promise.resolve({ projectId, collection: "notes", docId: "doc_1" }) }
      ),
      optionsUploads(
        new Request(uploadsUrl, {
          method: "OPTIONS",
          headers: { Origin: "https://app.example.com" },
        }),
        { params: Promise.resolve({ projectId }) }
      ),
    ];

    for (const res of await Promise.all(preflightChecks)) {
      expect(res.status).toBe(204);
      expect(res.headers.get("access-control-allow-origin")).not.toBe("*");
      expect(res.headers.get("vary")).toBe("Origin");
    }

    // OPTIONS rejected when Origin is disallowed under enforceOrigin: true
    const resBadPreflight = await optionsCollections(
      new Request(colsUrl, {
        method: "OPTIONS",
        headers: { Origin: "https://evil.example.com" },
      }),
      { params: Promise.resolve({ projectId }) }
    );
    expect(resBadPreflight.status).toBe(403);

    // enforceOrigin: false permits OPTIONS without Origin (wildcard) and echoes Origin if sent
    await provider.updateProject(projectId, {
      security: { web: { enforceOrigin: false } },
    });
    const resOpenPreflight = await optionsCollections(
      new Request(colsUrl, { method: "OPTIONS" }),
      { params: Promise.resolve({ projectId }) }
    );
    expect(resOpenPreflight.status).toBe(204);
    expect(resOpenPreflight.headers.get("access-control-allow-origin")).toBe("*");

    // web.enabled: false -> 403 on OPTIONS
    await provider.updateProject(projectId, {
      security: { web: { enabled: false } },
    });
    const resDisabledWebPreflight = await optionsCollections(
      new Request(colsUrl, {
        method: "OPTIONS",
        headers: { Origin: "https://app.example.com" },
      }),
      { params: Promise.resolve({ projectId }) }
    );
    expect(resDisabledWebPreflight.status).toBe(403);
  });

  it("enforces mobile App ID + mobile key and prevents cross-scope bypass", async () => {
    const url = `http://localhost:3000/api/v1/projects/${projectId}/collections/notes/documents`;
    const params = { params: Promise.resolve({ projectId, collection: "notes" }) };

    // Valid mobile key + X-Mobile-App-Id -> 200
    const resMobileOk = await listDocuments(
      new Request(url, {
        headers: {
          "X-API-Key": mobileKey,
          "X-Mobile-App-Id": "com.example.mobile",
        },
      }),
      params
    );
    expect(resMobileOk.status).toBe(200);

    // Valid mobile key + fallback X-App-Id -> 200
    const resMobileFallback = await listDocuments(
      new Request(url, {
        headers: {
          "X-API-Key": mobileKey,
          "X-App-Id": "ios:com.example.mobile",
        },
      }),
      params
    );
    expect(resMobileFallback.status).toBe(200);

    // Missing App ID -> 403
    const resMissingAppId = await listDocuments(
      new Request(url, { headers: { "X-API-Key": mobileKey } }),
      params
    );
    expect(resMissingAppId.status).toBe(403);

    // Wrong App ID -> 403
    const resWrongAppId = await listDocuments(
      new Request(url, {
        headers: {
          "X-API-Key": mobileKey,
          "X-Mobile-App-Id": "com.rogue.app",
        },
      }),
      params
    );
    expect(resWrongAppId.status).toBe(403);

    // Web key cannot bypass web origin check by passing X-Mobile-App-Id -> 403
    const resCrossScope = await listDocuments(
      new Request(url, {
        headers: {
          "X-API-Key": webKey,
          "X-Mobile-App-Id": "com.example.mobile",
        },
      }),
      params
    );
    expect(resCrossScope.status).toBe(403);

    // Disabling mobile access rejects mobile key -> 403
    await provider.updateProject(projectId, {
      security: { mobile: { enabled: false } },
    });
    const resMobileDisabled = await listDocuments(
      new Request(url, {
        headers: {
          "X-API-Key": mobileKey,
          "X-Mobile-App-Id": "com.example.mobile",
        },
      }),
      params
    );
    expect(resMobileDisabled.status).toBe(403);
  });

  it("enforces sliding-window rate limits and returns 429 with Retry-After headers", async () => {
    let calls = 0;
    const tightLimiter: RateLimiter = {
      consume(): RateLimitResult {
        calls += 1;
        if (calls <= 2) {
          return {
            allowed: true,
            limit: 2,
            remaining: 2 - calls,
            resetAtMs: Date.now() + 30_000,
            retryAfterSeconds: 0,
          };
        }
        return {
          allowed: false,
          limit: 2,
          remaining: 0,
          resetAtMs: Date.now() + 30_000,
          retryAfterSeconds: 30,
        };
      },
      reset() {
        calls = 0;
      },
    };

    setRateLimiterForTests(tightLimiter);

    const url = `http://localhost:3000/api/v1/projects/${projectId}/collections`;
    const headers = {
      "X-API-Key": webKey,
      Origin: "https://app.example.com",
    };

    expect(
      (await listCollections(new Request(url, { headers }), { params: Promise.resolve({ projectId }) })).status
    ).toBe(200);
    expect(
      (await listCollections(new Request(url, { headers }), { params: Promise.resolve({ projectId }) })).status
    ).toBe(200);

    const res429 = await listCollections(new Request(url, { headers }), {
      params: Promise.resolve({ projectId }),
    });
    expect(res429.status).toBe(429);
    expect(res429.headers.get("retry-after")).toBe("30");
    expect(res429.headers.get("x-ratelimit-limit")).toBe("2");
    expect(res429.headers.get("x-ratelimit-remaining")).toBe("0");
    expect(res429.headers.get("access-control-allow-origin")).toBe(
      "https://app.example.com"
    );
  });
});
