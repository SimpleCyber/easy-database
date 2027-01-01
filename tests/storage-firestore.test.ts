import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ConflictError, StorageError } from "@/lib/storage/types";
import { generateApiKey } from "@/lib/security/api-keys";
import {
  applyDefaultTestEnv,
  createIsolatedStorage,
  resetAllTestHooks,
  restoreEnv,
  snapshotEnv,
  TEST_OWNER_EMAIL,
} from "./helpers/setup";

describe("FirestoreStorageProvider & app/meta hierarchy", () => {
  let envSnapshot: Record<string, string | undefined>;

  beforeEach(() => {
    envSnapshot = snapshotEnv();
    applyDefaultTestEnv();
  });

  afterEach(() => {
    resetAllTestHooks();
    restoreEnv(envSnapshot);
  });

  it("stores app meta, projects, apiKeys, collections, documents, and uploads under app/meta/...", async () => {
    const { adapter, provider } = createIsolatedStorage();

    const meta = await provider.ensureAppMeta(`  ${TEST_OWNER_EMAIL.toUpperCase()}  `);
    expect(meta.schemaVersion).toBe(1);
    expect(meta.ownerEmail).toBe(TEST_OWNER_EMAIL);
    expect(meta.totalProjectsCreated).toBe(0);
    expect(meta.activeProjectCount).toBe(0);

    const project = await provider.createProject({
      name: "My Storefront",
      description: "Demo e-commerce backend",
      security: {
        web: {
          enabled: true,
          enforceOrigin: true,
          allowedOrigins: ["https://Shop.Example.COM/"],
        },
        mobile: {
          enabled: true,
          requireAppId: true,
          allowedAppIds: ["com.example.shop"],
        },
      },
    });

    const rawWeb = generateApiKey("web");
    const apiKey = await provider.createApiKey(project.id, {
      name: "Frontend Key",
      scope: "web",
      keyHash: rawWeb.keyHash,
      prefix: rawWeb.prefix,
      last4: rawWeb.last4,
    });

    const doc = await provider.createDocument(
      project.id,
      "products",
      { title: "Sneakers", price: 99 },
      "prod_1"
    );

    const upload = await provider.recordUpload(project.id, {
      publicId: `easydb/${project.id}/img_1`,
      url: "https://res.cloudinary.com/demo/image/upload/v1/img_1.png",
      format: "png",
      mimeType: "image/png",
      bytes: 2048,
      width: 640,
      height: 480,
      folder: `easydb/${project.id}`,
    });

    // Verify exact Firestore document/collection paths
    const metaSnap = await adapter.doc("app/meta").get();
    expect(metaSnap.exists).toBe(true);
    expect(metaSnap.data()?.totalProjectsCreated).toBe(1);
    expect(metaSnap.data()?.totalCollectionsCreated).toBe(1);
    expect(metaSnap.data()?.totalDocumentsCreated).toBe(1);
    expect(metaSnap.data()?.totalDocumentsCount).toBe(1);
    expect(metaSnap.data()?.totalUploadsCount).toBe(1);
    expect(metaSnap.data()?.totalUploadBytes).toBe(2048);

    const projectSnap = await adapter.doc(`app/meta/projects/${project.id}`).get();
    expect(projectSnap.exists).toBe(true);
    expect(project.security.web.allowedOrigins).toEqual(["https://shop.example.com"]);

    const keySnap = await adapter
      .doc(`app/meta/projects/${project.id}/apiKeys/${apiKey.id}`)
      .get();
    expect(keySnap.exists).toBe(true);

    const colSnap = await adapter
      .doc(`app/meta/projects/${project.id}/collections/products`)
      .get();
    expect(colSnap.exists).toBe(true);
    expect(colSnap.data()?.documentsCount).toBe(1);

    const docSnap = await adapter
      .doc(`app/meta/projects/${project.id}/collections/products/documents/${doc.id}`)
      .get();
    expect(docSnap.exists).toBe(true);
    expect(docSnap.data()?.data).toEqual({ title: "Sneakers", price: 99 });

    const uploadSnap = await adapter
      .doc(`app/meta/projects/${project.id}/uploads/${upload.id}`)
      .get();
    expect(uploadSnap.exists).toBe(true);
  });

  it("tracks creation, disable/enable, upload, document deletion, and recursive project deletion counters", async () => {
    const { adapter, provider } = createIsolatedStorage();
    await provider.ensureAppMeta(TEST_OWNER_EMAIL);

    const projA = await provider.createProject({ name: "Project A" });
    const projB = await provider.createProject({ name: "Project B" });

    let meta = await provider.getAppMeta();
    expect(meta.totalProjectsCreated).toBe(2);
    expect(meta.activeProjectCount).toBe(2);

    // Disable and re-enable Project A
    await provider.updateProject(projA.id, { status: "disabled" });
    meta = await provider.getAppMeta();
    expect(meta.activeProjectCount).toBe(1);

    await provider.updateProject(projA.id, { status: "active" });
    meta = await provider.getAppMeta();
    expect(meta.activeProjectCount).toBe(2);

    // Populate Project A with key, 2 collections, 3 docs, 2 uploads
    const keyA = generateApiKey("web");
    await provider.createApiKey(projA.id, {
      name: "Key A",
      scope: "web",
      keyHash: keyA.keyHash,
      prefix: keyA.prefix,
      last4: keyA.last4,
    });
    const d1 = await provider.createDocument(projA.id, "posts", { title: "1" });
    await provider.createDocument(projA.id, "posts", { title: "2" });
    await provider.createDocument(projA.id, "comments", { body: "hi" });
    const u1 = await provider.recordUpload(projA.id, {
      publicId: "p1",
      url: "https://example.com/1.png",
      format: "png",
      mimeType: "image/png",
      bytes: 1000,
      width: 10,
      height: 10,
      folder: "easydb",
    });
    await provider.recordUpload(projA.id, {
      publicId: "p2",
      url: "https://example.com/2.png",
      format: "png",
      mimeType: "image/png",
      bytes: 500,
      width: 10,
      height: 10,
      folder: "easydb",
    });

    // Populate Project B with 1 doc
    await provider.createDocument(projB.id, "posts", { title: "B1" });

    // Delete 1 doc and 1 upload in Project A
    expect(await provider.deleteDocument(projA.id, "posts", d1.id)).toBe(true);
    expect(await provider.deleteUpload(projA.id, u1.id)).toBe(true);

    const refreshedA = await provider.getProject(projA.id);
    expect(refreshedA?.stats.collectionsCount).toBe(2);
    expect(refreshedA?.stats.documentsCount).toBe(2);
    expect(refreshedA?.stats.documentsCreatedTotal).toBe(3);
    expect(refreshedA?.stats.uploadsCount).toBe(1);
    expect(refreshedA?.stats.uploadBytesTotal).toBe(500);

    meta = await provider.getAppMeta();
    expect(meta.totalDocumentsCreated).toBe(4);
    expect(meta.totalDocumentsCount).toBe(3); // 2 in A + 1 in B
    expect(meta.totalUploadsCount).toBe(1);
    expect(meta.totalUploadBytes).toBe(500);

    // Delete Project A recursively
    expect(await provider.deleteProject(projA.id)).toBe(true);
    expect(await provider.deleteProject(projA.id)).toBe(false);
    expect(await provider.getProject(projA.id)).toBeNull();

    // Confirm all Project A subcollections are empty
    expect(
      (await adapter.collection(`app/meta/projects/${projA.id}/apiKeys`).get()).empty
    ).toBe(true);
    expect(
      (await adapter.collection(`app/meta/projects/${projA.id}/collections`).get()).empty
    ).toBe(true);
    expect(
      (
        await adapter
          .collection(`app/meta/projects/${projA.id}/collections/posts/documents`)
          .get()
      ).empty
    ).toBe(true);
    expect(
      (await adapter.collection(`app/meta/projects/${projA.id}/uploads`).get()).empty
    ).toBe(true);

    // Confirm app/meta counters & Project B integrity
    meta = await provider.getAppMeta();
    expect(meta.activeProjectCount).toBe(1);
    expect(meta.totalDocumentsCount).toBe(1);
    const projBDocs = await provider.listDocuments(projB.id, "posts");
    expect(projBDocs.total).toBe(1);
    expect(projBDocs.documents[0]?.data).toEqual({ title: "B1" });
  });

  it("throws 409 ConflictError on duplicate custom doc ID within the same project/collection, and isolates across projects", async () => {
    const { provider } = createIsolatedStorage();
    const projA = await provider.createProject({ name: "Alpha" });
    const projB = await provider.createProject({ name: "Beta" });

    const createdA = await provider.createDocument(
      projA.id,
      "items",
      { name: "alpha-item", count: 1 },
      "custom_123"
    );
    expect(createdA.id).toBe("custom_123");

    await expect(
      provider.createDocument(
        projA.id,
        "items",
        { name: "dup" },
        "custom_123"
      )
    ).rejects.toMatchObject({
      status: 409,
      code: "CONFLICT",
    });

    try {
      await provider.createDocument(projA.id, "items", { name: "dup" }, "custom_123");
    } catch (err) {
      expect(err).toBeInstanceOf(ConflictError);
    }

    // Same custom ID in a different project must succeed and remain isolated
    const createdB = await provider.createDocument(
      projB.id,
      "items",
      { name: "beta-item", count: 2 },
      "custom_123"
    );
    expect(createdB.projectId).toBe(projB.id);

    // Cross-project read/mutate/delete must not touch projA
    expect(await provider.getDocument(projB.id, "items", "custom_123")).toMatchObject({
      projectId: projB.id,
      data: { name: "beta-item", count: 2 },
    });

    const keyA = generateApiKey("web");
    await provider.createApiKey(projA.id, {
      name: "Alpha Key",
      scope: "web",
      keyHash: keyA.keyHash,
      prefix: keyA.prefix,
      last4: keyA.last4,
    });
    expect(await provider.findApiKeyByHash(projB.id, keyA.keyHash)).toBeNull();
    expect(await provider.findApiKeyByHash(projA.id, keyA.keyHash)).not.toBeNull();

    // Missing project throws 404 StorageError
    await expect(
      provider.createDocument("proj_missing", "items", { ok: true })
    ).rejects.toBeInstanceOf(StorageError);
  });
});
