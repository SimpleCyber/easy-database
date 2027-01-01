import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getSessionSecret } from "@/lib/env";
import { setTokenVerifierForTests } from "@/lib/auth/token-verifier";
import { setCloudinaryClientForTests } from "@/lib/cloudinary";
import { getStorageProvider, setStorageProviderForTests } from "@/lib/storage";
import { POST as postSession } from "@/app/api/auth/session/route";
import { POST as postAdminProjects } from "@/app/api/admin/projects/route";
import { PATCH as patchAdminProject } from "@/app/api/admin/projects/[projectId]/route";
import {
  GET as listV1Documents,
  POST as postV1Document,
} from "@/app/api/v1/projects/[projectId]/collections/[collection]/documents/route";
import {
  PATCH as patchV1Document,
  PUT as putV1Document,
} from "@/app/api/v1/projects/[projectId]/collections/[collection]/documents/[docId]/route";
import {
  GET as getV1Uploads,
  POST as postV1Upload,
} from "@/app/api/v1/projects/[projectId]/uploads/route";
import {
  applyDefaultTestEnv,
  createIsolatedStorage,
  createMockCloudinaryClient,
  createMockTokenVerifier,
  createProjectFixture,
  resetAllTestHooks,
  restoreEnv,
  snapshotEnv,
  TEST_OWNER_EMAIL,
} from "./helpers/setup";

describe("Gate 2 Empirical Challenger Regression Suite", () => {
  let envSnapshot: Record<string, string | undefined>;
  let nodeEnvSnapshot: string | undefined;

  beforeEach(() => {
    envSnapshot = snapshotEnv();
    nodeEnvSnapshot = process.env.NODE_ENV;
    applyDefaultTestEnv();
  });

  afterEach(() => {
    resetAllTestHooks();
    restoreEnv(envSnapshot);
    if (nodeEnvSnapshot === undefined) {
      delete (process.env as Record<string, string | undefined>).NODE_ENV;
    } else {
      (process.env as Record<string, string | undefined>).NODE_ENV =
        nodeEnvSnapshot;
    }
  });

  it("DEFECT 1: deleteProject must decrement AppMeta.totalUploadsCount and totalUploadBytes", async () => {
    const { provider } = createIsolatedStorage();
    await provider.ensureAppMeta(TEST_OWNER_EMAIL);

    const projA = await provider.createProject({ name: "Media A" });
    const projB = await provider.createProject({ name: "Media B" });

    await provider.recordUpload(projA.id, {
      publicId: "a1",
      url: "https://example.com/a1.png",
      format: "png",
      mimeType: "image/png",
      bytes: 1200,
      width: 100,
      height: 100,
      folder: "easydb",
    });
    await provider.recordUpload(projA.id, {
      publicId: "a2",
      url: "https://example.com/a2.png",
      format: "png",
      mimeType: "image/png",
      bytes: 800,
      width: 100,
      height: 100,
      folder: "easydb",
    });
    await provider.recordUpload(projB.id, {
      publicId: "b1",
      url: "https://example.com/b1.png",
      format: "png",
      mimeType: "image/png",
      bytes: 350,
      width: 50,
      height: 50,
      folder: "easydb",
    });

    let meta = await provider.getAppMeta();
    expect(meta.totalUploadsCount).toBe(3);
    expect(meta.totalUploadBytes).toBe(2350);

    // Delete projA (which owns 2 uploads totaling 2000 bytes)
    expect(await provider.deleteProject(projA.id)).toBe(true);

    meta = await provider.getAppMeta();
    // Only projB's 1 upload (350 bytes) remains in storage
    expect(meta.totalUploadsCount).toBe(1);
    expect(meta.totalUploadBytes).toBe(350);
    expect(meta.activeProjectCount).toBe(1);

    // Disable projB then delete it -> activeProjectCount must reach 0 (not double-decremented) and uploads reach 0
    await provider.updateProject(projB.id, { status: "disabled" });
    meta = await provider.getAppMeta();
    expect(meta.activeProjectCount).toBe(0);

    expect(await provider.deleteProject(projB.id)).toBe(true);
    meta = await provider.getAppMeta();
    expect(meta.activeProjectCount).toBe(0);
    expect(meta.totalUploadsCount).toBe(0);
    expect(meta.totalUploadBytes).toBe(0);
  });

  it("DEFECT 2: PATCH must enforce MAX_DOCUMENT_BYTES (100 KB) and MAX_KEYS_PER_OBJECT on the merged document", async () => {
    const { provider } = createIsolatedStorage();
    const fix = await createProjectFixture(provider, {
      name: "Patch Bounds",
      security: {
        web: {
          enabled: true,
          enforceOrigin: true,
          allowedOrigins: ["https://app.example.com"],
        },
      },
    });

    const baseUrl = `http://localhost:3000/api/v1/projects/${fix.project.id}/collections/items/documents`;
    const headers = {
      "X-API-Key": fix.webKey!,
      Origin: "https://app.example.com",
      "Content-Type": "application/json",
    };

    const resHalf1 = await postV1Document(
      new Request(baseUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({ id: "big_doc", data: { a: "x".repeat(60_000) } }),
      }),
      { params: Promise.resolve({ projectId: fix.project.id, collection: "items" }) }
    );
    expect(resHalf1.status).toBe(201);

    const resHalf2 = await patchV1Document(
      new Request(`${baseUrl}/big_doc`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ data: { b: "y".repeat(60_000) } }),
      }),
      {
        params: Promise.resolve({
          projectId: fix.project.id,
          collection: "items",
          docId: "big_doc",
        }),
      }
    );

    const storedBig = await provider.getDocument(fix.project.id, "items", "big_doc");
    const mergedBytes = Buffer.byteLength(
      JSON.stringify(storedBig?.data ?? {}),
      "utf8"
    );
    expect(mergedBytes).toBeLessThanOrEqual(102_400);
    expect(resHalf2.status).toBe(413);

    // PATCH exceeding MAX_KEYS_PER_OBJECT (100) on merge -> 400 and original doc intact
    const initialKeys: Record<string, number> = {};
    for (let i = 0; i < 60; i++) initialKeys[`k${i}`] = i;
    const extraKeys: Record<string, number> = {};
    for (let i = 60; i < 110; i++) extraKeys[`k${i}`] = i;

    const resKey1 = await postV1Document(
      new Request(baseUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({ id: "many_keys", data: initialKeys }),
      }),
      { params: Promise.resolve({ projectId: fix.project.id, collection: "items" }) }
    );
    expect(resKey1.status).toBe(201);

    const resKey2 = await patchV1Document(
      new Request(`${baseUrl}/many_keys`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ data: extraKeys }),
      }),
      {
        params: Promise.resolve({
          projectId: fix.project.id,
          collection: "items",
          docId: "many_keys",
        }),
      }
    );
    expect(resKey2.status).toBe(400);
    const storedMany = await provider.getDocument(fix.project.id, "items", "many_keys");
    expect(Object.keys(storedMany?.data ?? {})).toHaveLength(60);
  });

  it("DEFECT 3: listDocuments orderBy must define a strict weak ordering across mixed numeric/string values", async () => {
    const { provider } = createIsolatedStorage();
    const proj1 = await provider.createProject({ name: "Sort 1" });
    const proj2 = await provider.createProject({ name: "Sort 2" });

    const entries: Array<{ id: string; priority: number | string }> = [
      { id: "d1", priority: 2 },
      { id: "d2", priority: 10 },
      { id: "d3", priority: "15" },
      { id: "d4", priority: 3 },
      { id: "d5", priority: "1" },
      { id: "d6", priority: 20 },
      { id: "d7", priority: "9" },
    ];

    for (const item of entries) {
      await provider.createDocument(
        proj1.id,
        "items",
        { priority: item.priority },
        item.id
      );
    }
    for (const item of [...entries].reverse()) {
      await provider.createDocument(
        proj2.id,
        "items",
        { priority: item.priority },
        item.id
      );
    }

    const list1 = await provider.listDocuments(proj1.id, "items", {
      orderBy: "priority",
      orderDir: "asc",
    });
    const list2 = await provider.listDocuments(proj2.id, "items", {
      orderBy: "priority",
      orderDir: "asc",
    });

    // Ordering must be deterministic regardless of insertion order
    expect(list1.documents.map((d) => d.id)).toEqual(
      list2.documents.map((d) => d.id)
    );
    // Numeric values within list1 must remain ordered numerically (2 < 3 < 10 < 20)
    const numericOrder = list1.documents
      .map((d) => d.data.priority)
      .filter((v): v is number => typeof v === "number");
    expect(numericOrder).toEqual([2, 3, 10, 20]);

    // Descending order must also match across insertion orders
    const desc1 = await provider.listDocuments(proj1.id, "items", {
      orderBy: "priority",
      orderDir: "desc",
    });
    const desc2 = await provider.listDocuments(proj2.id, "items", {
      orderBy: "priority",
      orderDir: "desc",
    });
    expect(desc1.documents.map((d) => d.id)).toEqual(
      desc2.documents.map((d) => d.id)
    );
  });

  it("Security boundary checks: prototype pollution, deep nesting, Origin/Referer, mobile App ID, CSRF", async () => {
    const { provider } = createIsolatedStorage();
    const fix = await createProjectFixture(provider, {
      name: "Security Regression",
      createWebKey: true,
      createMobileKey: true,
      security: {
        web: {
          enabled: true,
          enforceOrigin: true,
          allowedOrigins: ["https://app.example.com:443", "http://localhost:80"],
        },
        mobile: {
          enabled: true,
          requireAppId: true,
          allowedAppIds: ["com.example.app"],
        },
      },
    });

    const baseUrl = `http://localhost:3000/api/v1/projects/${fix.project.id}/collections/items/documents`;
    const webHeaders = {
      "X-API-Key": fix.webKey!,
      Origin: "HTTPS://APP.EXAMPLE.COM:443",
      "Content-Type": "application/json",
    };

    // Prototype pollution vectors on POST, PUT, PATCH
    for (const rawJson of [
      '{"__proto__":{"admin":true}}',
      '{"items":[{"__proto__":{"admin":true}}]}',
      '{"items":[{"nested":[{"constructor":{"prototype":{"admin":true}}}]}]}',
    ]) {
      const res = await postV1Document(
        new Request(baseUrl, { method: "POST", headers: webHeaders, body: rawJson }),
        { params: Promise.resolve({ projectId: fix.project.id, collection: "items" }) }
      );
      expect(res.status).toBe(400);
    }

    const createOk = await postV1Document(
      new Request(baseUrl, {
        method: "POST",
        headers: webHeaders,
        body: JSON.stringify({ id: "doc1", data: { safe: true } }),
      }),
      { params: Promise.resolve({ projectId: fix.project.id, collection: "items" }) }
    );
    expect(createOk.status).toBe(201);

    for (const method of ["PUT", "PATCH"] as const) {
      const handler = method === "PUT" ? putV1Document : patchV1Document;
      const res = await handler(
        new Request(`${baseUrl}/doc1`, {
          method,
          headers: webHeaders,
          body: '{"data":{"arr":[{"__proto__":{"polluted":1}}]}}',
        }),
        {
          params: Promise.resolve({
            projectId: fix.project.id,
            collection: "items",
            docId: "doc1",
          }),
        }
      );
      expect(res.status).toBe(400);
    }

    // Deep nesting > 10 levels via objects and arrays
    let deepObj: Record<string, unknown> = { leaf: 1 };
    for (let i = 0; i < 11; i++) deepObj = { next: deepObj };
    expect(
      (
        await postV1Document(
          new Request(baseUrl, {
            method: "POST",
            headers: webHeaders,
            body: JSON.stringify(deepObj),
          }),
          { params: Promise.resolve({ projectId: fix.project.id, collection: "items" }) }
        )
      ).status
    ).toBe(400);

    let deepArr: unknown = 1;
    for (let i = 0; i < 11; i++) deepArr = [deepArr];
    expect(
      (
        await postV1Document(
          new Request(baseUrl, {
            method: "POST",
            headers: webHeaders,
            body: JSON.stringify({ arr: deepArr }),
          }),
          { params: Promise.resolve({ projectId: fix.project.id, collection: "items" }) }
        )
      ).status
    ).toBe(400);

    // Non-string id in { id: 123, data: {} }
    expect(
      (
        await postV1Document(
          new Request(baseUrl, {
            method: "POST",
            headers: webHeaders,
            body: JSON.stringify({ id: 123, data: { ok: true } }),
          }),
          { params: Promise.resolve({ projectId: fix.project.id, collection: "items" }) }
        )
      ).status
    ).toBe(400);

    // Empty / null Origin cannot fall back to Referer
    for (const originVal of ["", "null"]) {
      expect(
        (
          await listV1Documents(
            new Request(baseUrl, {
              headers: {
                "X-API-Key": fix.webKey!,
                Origin: originVal,
                Referer: "https://app.example.com/page",
              },
            }),
            { params: Promise.resolve({ projectId: fix.project.id, collection: "items" }) }
          )
        ).status
      ).toBe(403);
    }

    // Whitespace X-Mobile-App-Id rejected
    expect(
      (
        await listV1Documents(
          new Request(baseUrl, {
            headers: {
              "X-API-Key": fix.mobileKey!,
              "X-Mobile-App-Id": "   ",
            },
          }),
          { params: Promise.resolve({ projectId: fix.project.id, collection: "items" }) }
        )
      ).status
    ).toBe(403);

    // Admin allowedOrigins rejects wildcards & javascript: URLs + CSRF check
    setTokenVerifierForTests(
      createMockTokenVerifier({
        owner: {
          uid: "u1",
          email: `  ${TEST_OWNER_EMAIL.toUpperCase()}  `,
          emailVerified: true,
        },
      })
    );
    process.env.ALLOWED_EMAIL = `  ${TEST_OWNER_EMAIL.toUpperCase()}  `;

    const loginRes = await postSession(
      new Request("http://localhost:3000/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken: "owner" }),
      })
    );
    expect(loginRes.status).toBe(200);
    const cookiePair = (loginRes.headers.get("set-cookie") ?? "").split(";")[0]!;

    for (const badOrigin of ["*", "https://*.example.com", "javascript:alert(1)"]) {
      expect(
        (
          await postAdminProjects(
            new Request("http://localhost:3000/api/admin/projects", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: "Bearer owner",
              },
              body: JSON.stringify({ name: "Bad", allowedOrigins: [badOrigin] }),
            })
          )
        ).status
      ).toBe(400);

      expect(
        (
          await patchAdminProject(
            new Request(`http://localhost:3000/api/admin/projects/${fix.project.id}`, {
              method: "PATCH",
              headers: {
                "Content-Type": "application/json",
                Authorization: "Bearer owner",
              },
              body: JSON.stringify({
                security: { web: { allowedOrigins: [badOrigin] } },
              }),
            }),
            { params: Promise.resolve({ projectId: fix.project.id }) }
          )
        ).status
      ).toBe(400);
    }

    expect(
      (
        await patchAdminProject(
          new Request(`http://localhost:3000/api/admin/projects/${fix.project.id}`, {
            method: "PATCH",
            headers: {
              "Content-Type": "application/json",
              Cookie: cookiePair,
              Origin: "https://attacker.example.com",
            },
            body: JSON.stringify({ name: "Hijacked" }),
          }),
          { params: Promise.resolve({ projectId: fix.project.id }) }
        )
      ).status
    ).toBe(403);
  });

  it("Cloudinary upload edge cases & production config safety", async () => {
    const { provider } = createIsolatedStorage();
    setCloudinaryClientForTests(createMockCloudinaryClient());

    const fix = await createProjectFixture(provider, {
      name: "Upload Edge",
      security: {
        web: {
          enabled: true,
          enforceOrigin: true,
          allowedOrigins: ["https://cdn.example.com"],
        },
      },
    });

    const url = `http://localhost:3000/api/v1/projects/${fix.project.id}/uploads`;
    const headers = {
      "X-API-Key": fix.webKey!,
      Origin: "https://cdn.example.com",
    };

    const truncPngFd = new FormData();
    truncPngFd.append(
      "file",
      new File([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a])], "t.png", {
        type: "image/png",
      })
    );
    const resTruncPng = await postV1Upload(
      new Request(url, { method: "POST", headers, body: truncPngFd }),
      { params: Promise.resolve({ projectId: fix.project.id }) }
    );
    expect(resTruncPng.status).toBe(415);
    expect(resTruncPng.headers.get("access-control-allow-origin")).toBe(
      "https://cdn.example.com"
    );

    const travFd = new FormData();
    travFd.append(
      "file",
      new File(
        [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
        "ok.png",
        { type: "image/png" }
      )
    );
    travFd.append("folder", "../etc");
    const resTrav = await postV1Upload(
      new Request(url, { method: "POST", headers, body: travFd }),
      { params: Promise.resolve({ projectId: fix.project.id }) }
    );
    expect(resTrav.status).toBe(400);
    expect(resTrav.headers.get("access-control-allow-origin")).toBe(
      "https://cdn.example.com"
    );

    expect(
      (
        await getV1Uploads(new Request(`${url}?limit=0`, { headers }), {
          params: Promise.resolve({ projectId: fix.project.id }),
        })
      ).status
    ).toBe(400);

    // Production config safety
    setStorageProviderForTests(null);
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    delete process.env.STORAGE_DRIVER;
    delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    delete process.env.FIREBASE_CLIENT_EMAIL;
    delete process.env.FIREBASE_PRIVATE_KEY;
    delete process.env.FIRESTORE_EMULATOR_HOST;

    expect(() => getStorageProvider()).toThrow();
    process.env.STORAGE_DRIVER = "memory";
    expect(() => getStorageProvider()).not.toThrow();

    process.env.SESSION_SECRET = "short";
    expect(() => getSessionSecret()).toThrow();
    delete process.env.SESSION_SECRET;
    expect(() => getSessionSecret()).toThrow();
  });
});
