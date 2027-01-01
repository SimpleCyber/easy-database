import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GET as listCollections } from "@/app/api/v1/projects/[projectId]/collections/route";
import {
  GET as listDocuments,
  POST as createDocument,
} from "@/app/api/v1/projects/[projectId]/collections/[collection]/documents/route";
import {
  DELETE as deleteDocument,
  GET as getDocument,
  PATCH as patchDocument,
  PUT as putDocument,
} from "@/app/api/v1/projects/[projectId]/collections/[collection]/documents/[docId]/route";
import {
  applyDefaultTestEnv,
  createIsolatedStorage,
  createProjectFixture,
  resetAllTestHooks,
  restoreEnv,
  snapshotEnv,
} from "./helpers/setup";

function listAllPaths(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const results: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    results.push(full);
    if (entry.isDirectory()) {
      results.push(...listAllPaths(full));
    }
  }
  return results;
}

describe("v1 Collection/Document CRUD API & cross-project isolation", () => {
  let envSnapshot: Record<string, string | undefined>;
  let projectIdA: string;
  let webKeyA: string;
  let projectIdB: string;
  let webKeyB: string;

  const ALLOWED_ORIGIN = "https://client.example.com";

  beforeEach(async () => {
    envSnapshot = snapshotEnv();
    applyDefaultTestEnv();
    const { provider } = createIsolatedStorage();

    const fixA = await createProjectFixture(provider, {
      name: "Project Alpha",
      security: {
        web: {
          enabled: true,
          enforceOrigin: true,
          allowedOrigins: [ALLOWED_ORIGIN],
        },
      },
    });
    const fixB = await createProjectFixture(provider, {
      name: "Project Beta",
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
    projectIdB = fixB.project.id;
    webKeyB = fixB.webKey!;
  });

  afterEach(() => {
    resetAllTestHooks();
    restoreEnv(envSnapshot);
  });

  function v1Headers(apiKey: string, extra: Record<string, string> = {}): HeadersInit {
    return {
      "X-API-Key": apiKey,
      Origin: ALLOWED_ORIGIN,
      ...extra,
    };
  }

  it("supports full CRUD lifecycle, filtering, sorting, and pagination", async () => {
    const baseUrl = `http://localhost:3000/api/v1/projects/${projectIdA}/collections/tasks/documents`;

    // POST with custom ID
    const resCreate1 = await createDocument(
      new Request(baseUrl, {
        method: "POST",
        headers: v1Headers(webKeyA, { "Content-Type": "application/json" }),
        body: JSON.stringify({
          id: "task_1",
          data: { title: "First", priority: 2, done: false },
        }),
      }),
      { params: Promise.resolve({ projectId: projectIdA, collection: "tasks" }) }
    );
    expect(resCreate1.status).toBe(201);
    const body1 = await resCreate1.json();
    expect(body1.document.id).toBe("task_1");
    expect(body1.document.data).toEqual({ title: "First", priority: 2, done: false });

    // POST duplicate custom ID -> 409
    const resDup = await createDocument(
      new Request(baseUrl, {
        method: "POST",
        headers: v1Headers(webKeyA, { "Content-Type": "application/json" }),
        body: JSON.stringify({ id: "task_1", data: { title: "Dup" } }),
      }),
      { params: Promise.resolve({ projectId: projectIdA, collection: "tasks" }) }
    );
    expect(resDup.status).toBe(409);

    // POST auto-ID (plain JSON object body)
    const resCreate2 = await createDocument(
      new Request(baseUrl, {
        method: "POST",
        headers: v1Headers(webKeyA, { "Content-Type": "application/json" }),
        body: JSON.stringify({ title: "Second", priority: 1, done: true }),
      }),
      { params: Promise.resolve({ projectId: projectIdA, collection: "tasks" }) }
    );
    expect(resCreate2.status).toBe(201);
    const body2 = await resCreate2.json();
    expect(body2.document.id).toBeTruthy();

    await createDocument(
      new Request(baseUrl, {
        method: "POST",
        headers: v1Headers(webKeyA, { "Content-Type": "application/json" }),
        body: JSON.stringify({
          id: "task_3",
          data: { title: "Third", priority: 3, done: true },
        }),
      }),
      { params: Promise.resolve({ projectId: projectIdA, collection: "tasks" }) }
    );

    // GET collections
    const resCols = await listCollections(
      new Request(
        `http://localhost:3000/api/v1/projects/${projectIdA}/collections`,
        { headers: v1Headers(webKeyA) }
      ),
      { params: Promise.resolve({ projectId: projectIdA }) }
    );
    expect(resCols.status).toBe(200);
    const colsBody = await resCols.json();
    expect(colsBody.collections).toHaveLength(1);
    expect(colsBody.collections[0].name).toBe("tasks");
    expect(colsBody.collections[0].documentsCount).toBe(3);

    // GET list with filter, orderBy, pagination
    const resFiltered = await listDocuments(
      new Request(
        `${baseUrl}?filterField=done&filterValue=true&orderBy=priority&orderDir=desc&limit=1&offset=0`,
        { headers: v1Headers(webKeyA) }
      ),
      { params: Promise.resolve({ projectId: projectIdA, collection: "tasks" }) }
    );
    expect(resFiltered.status).toBe(200);
    const filteredBody = await resFiltered.json();
    expect(filteredBody.total).toBe(2);
    expect(filteredBody.documents).toHaveLength(1);
    expect(filteredBody.documents[0].id).toBe("task_3");

    // GET single
    const resGetOne = await getDocument(
      new Request(`${baseUrl}/task_1`, { headers: v1Headers(webKeyA) }),
      {
        params: Promise.resolve({
          projectId: projectIdA,
          collection: "tasks",
          docId: "task_1",
        }),
      }
    );
    expect(resGetOne.status).toBe(200);
    expect((await resGetOne.json()).document.data.title).toBe("First");

    // PATCH shallow merge
    const resPatch = await patchDocument(
      new Request(`${baseUrl}/task_1`, {
        method: "PATCH",
        headers: v1Headers(webKeyA, { "Content-Type": "application/json" }),
        body: JSON.stringify({ data: { done: true } }),
      }),
      {
        params: Promise.resolve({
          projectId: projectIdA,
          collection: "tasks",
          docId: "task_1",
        }),
      }
    );
    expect(resPatch.status).toBe(200);
    expect((await resPatch.json()).document.data).toEqual({
      title: "First",
      priority: 2,
      done: true,
    });

    // PUT replace
    const resPut = await putDocument(
      new Request(`${baseUrl}/task_1`, {
        method: "PUT",
        headers: v1Headers(webKeyA, { "Content-Type": "application/json" }),
        body: JSON.stringify({ data: { replaced: true } }),
      }),
      {
        params: Promise.resolve({
          projectId: projectIdA,
          collection: "tasks",
          docId: "task_1",
        }),
      }
    );
    expect(resPut.status).toBe(200);
    expect((await resPut.json()).document.data).toEqual({ replaced: true });

    // DELETE
    const resDel = await deleteDocument(
      new Request(`${baseUrl}/task_1`, {
        method: "DELETE",
        headers: v1Headers(webKeyA),
      }),
      {
        params: Promise.resolve({
          projectId: projectIdA,
          collection: "tasks",
          docId: "task_1",
        }),
      }
    );
    expect(resDel.status).toBe(200);
    expect((await resDel.json()).deleted).toBe(true);

    // Subsequent GET -> 404
    const resMissing = await getDocument(
      new Request(`${baseUrl}/task_1`, { headers: v1Headers(webKeyA) }),
      {
        params: Promise.resolve({
          projectId: projectIdA,
          collection: "tasks",
          docId: "task_1",
        }),
      }
    );
    expect(resMissing.status).toBe(404);
  });

  it("rejects prototype-pollution keys, invalid query params, and oversized payloads", async () => {
    const baseUrl = `http://localhost:3000/api/v1/projects/${projectIdA}/collections/items/documents`;

    // Prototype pollution in payload (parsed via JSON.parse so __proto__ is an own property)
    for (const rawJson of [
      '{"data":{"__proto__":{"admin":true}}}',
      '{"data":{"nested":{"constructor":{"x":1}}}}',
      '{"data":{"prototype":{"polluted":true}}}',
    ]) {
      const resProto = await createDocument(
        new Request(baseUrl, {
          method: "POST",
          headers: v1Headers(webKeyA, { "Content-Type": "application/json" }),
          body: rawJson,
        }),
        { params: Promise.resolve({ projectId: projectIdA, collection: "items" }) }
      );
      expect(resProto.status).toBe(400);
    }

    // Forbidden query keys
    for (const badKey of ["__proto__", "constructor", "prototype", "bad$key"]) {
      const resBadQuery = await listDocuments(
        new Request(`${baseUrl}?filterField=${encodeURIComponent(badKey)}&filterValue=x`, {
          headers: v1Headers(webKeyA),
        }),
        { params: Promise.resolve({ projectId: projectIdA, collection: "items" }) }
      );
      expect(resBadQuery.status).toBe(400);
    }

    // Oversized payload > 100 KB -> 413
    const largeString = "a".repeat(105_000);
    const resBig = await createDocument(
      new Request(baseUrl, {
        method: "POST",
        headers: v1Headers(webKeyA, { "Content-Type": "application/json" }),
        body: JSON.stringify({ data: { blob: largeString } }),
      }),
      { params: Promise.resolve({ projectId: projectIdA, collection: "items" }) }
    );
    expect(resBig.status).toBe(413);
  });

  it("enforces strict cross-project isolation for API keys and documents", async () => {
    const urlA = `http://localhost:3000/api/v1/projects/${projectIdA}/collections/secrets/documents`;
    const urlB = `http://localhost:3000/api/v1/projects/${projectIdB}/collections/secrets/documents`;

    const resCreateA = await createDocument(
      new Request(urlA, {
        method: "POST",
        headers: v1Headers(webKeyA, { "Content-Type": "application/json" }),
        body: JSON.stringify({ id: "shared_id", data: { secret: "alpha-only" } }),
      }),
      { params: Promise.resolve({ projectId: projectIdA, collection: "secrets" }) }
    );
    expect(resCreateA.status).toBe(201);

    // Key from Project A cannot access Project B
    const resCrossKey = await listDocuments(
      new Request(urlB, { headers: v1Headers(webKeyA) }),
      { params: Promise.resolve({ projectId: projectIdB, collection: "secrets" }) }
    );
    expect(resCrossKey.status).toBe(401);

    // Key from Project B sees empty collection and 404 for Project A's doc ID
    const resListB = await listDocuments(
      new Request(urlB, { headers: v1Headers(webKeyB) }),
      { params: Promise.resolve({ projectId: projectIdB, collection: "secrets" }) }
    );
    expect(resListB.status).toBe(200);
    expect((await resListB.json()).documents).toEqual([]);

    const resGetB = await getDocument(
      new Request(`${urlB}/shared_id`, { headers: v1Headers(webKeyB) }),
      {
        params: Promise.resolve({
          projectId: projectIdB,
          collection: "secrets",
          docId: "shared_id",
        }),
      }
    );
    expect(resGetB.status).toBe(404);
  });

  it("exposes zero dummy-project end-user auth API routes under src/app/api/v1", () => {
    const v1Root = path.resolve(__dirname, "..", "src", "app", "api", "v1");
    expect(fs.existsSync(v1Root)).toBe(true);

    const allPaths = listAllPaths(v1Root).map((p) =>
      path.relative(v1Root, p).replace(/\\/g, "/").toLowerCase()
    );

    const forbiddenSegments = ["auth", "login", "logout", "signup", "register", "session"];
    for (const rel of allPaths) {
      for (const seg of forbiddenSegments) {
        expect(rel.split("/").includes(seg), `Unexpected v1 auth route segment "${seg}" in ${rel}`).toBe(false);
      }
    }
  });
});
