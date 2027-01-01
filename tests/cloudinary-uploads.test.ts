import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setCloudinaryClientForTests } from "@/lib/cloudinary";
import { HttpCloudinaryClient } from "@/lib/cloudinary/client";
import { CloudinaryError } from "@/lib/cloudinary/types";
import { MAX_IMAGE_UPLOAD_BYTES } from "@/lib/cloudinary/validator";
import {
  GET as listUploads,
  POST as uploadImage,
} from "@/app/api/v1/projects/[projectId]/uploads/route";
import {
  applyDefaultTestEnv,
  createIsolatedStorage,
  createMockCloudinaryClient,
  createProjectFixture,
  resetAllTestHooks,
  restoreEnv,
  SAMPLE_GIF_BYTES,
  SAMPLE_JPEG_BYTES,
  SAMPLE_PNG_BYTES,
  SAMPLE_WEBP_BYTES,
  snapshotEnv,
} from "./helpers/setup";

function makeMultipartRequest(
  url: string,
  headers: Record<string, string>,
  formData: FormData
): Request {
  return new Request(url, {
    method: "POST",
    headers,
    body: formData,
  });
}

describe("Cloudinary image upload API & validation", () => {
  let envSnapshot: Record<string, string | undefined>;
  let projectId: string;
  let webKey: string;
  let mobileKey: string;
  let provider: ReturnType<typeof createIsolatedStorage>["provider"];

  const ALLOWED_ORIGIN = "https://gallery.example.com";

  beforeEach(async () => {
    envSnapshot = snapshotEnv();
    applyDefaultTestEnv();
    ({ provider } = createIsolatedStorage());

    const fix = await createProjectFixture(provider, {
      name: "Media Project",
      createWebKey: true,
      createMobileKey: true,
      security: {
        web: {
          enabled: true,
          enforceOrigin: true,
          allowedOrigins: [ALLOWED_ORIGIN],
        },
        mobile: {
          enabled: true,
          requireAppId: true,
          allowedAppIds: ["com.example.camera"],
        },
      },
    });

    projectId = fix.project.id;
    webKey = fix.webKey!;
    mobileKey = fix.mobileKey!;
  });

  afterEach(() => {
    resetAllTestHooks();
    restoreEnv(envSnapshot);
  });

  it("enforces project API key and web Origin / mobile App ID restrictions", async () => {
    setCloudinaryClientForTests(createMockCloudinaryClient());
    const url = `http://localhost:3000/api/v1/projects/${projectId}/uploads`;

    const fd = new FormData();
    fd.append("file", new File([SAMPLE_PNG_BYTES], "ok.png", { type: "image/png" }));

    // Missing key -> 401
    const resNoKey = await uploadImage(
      makeMultipartRequest(url, { Origin: ALLOWED_ORIGIN }, fd),
      { params: Promise.resolve({ projectId }) }
    );
    expect(resNoKey.status).toBe(401);

    // Disallowed Origin -> 403
    const resBadOrigin = await uploadImage(
      makeMultipartRequest(
        url,
        { "X-API-Key": webKey, Origin: "https://evil.example.com" },
        fd
      ),
      { params: Promise.resolve({ projectId }) }
    );
    expect(resBadOrigin.status).toBe(403);

    // Missing mobile App ID -> 403
    const resBadMobile = await uploadImage(
      makeMultipartRequest(url, { "X-API-Key": mobileKey }, fd),
      { params: Promise.resolve({ projectId }) }
    );
    expect(resBadMobile.status).toBe(403);
  });

  it("rejects missing, empty, oversized (413), non-image, SVG (415), and spoofed magic-byte files", async () => {
    const mockClient = createMockCloudinaryClient();
    setCloudinaryClientForTests(mockClient);

    const url = `http://localhost:3000/api/v1/projects/${projectId}/uploads`;
    const headers = { "X-API-Key": webKey, Origin: ALLOWED_ORIGIN };
    const ctx = { params: Promise.resolve({ projectId }) };

    // 1. Missing file -> 400
    const missingFd = new FormData();
    const resMissing = await uploadImage(
      makeMultipartRequest(url, headers, missingFd),
      ctx
    );
    expect(resMissing.status).toBe(400);

    // 2. Empty file -> 400
    const emptyFd = new FormData();
    emptyFd.append("file", new File([], "empty.png", { type: "image/png" }));
    const resEmpty = await uploadImage(
      makeMultipartRequest(url, headers, emptyFd),
      ctx
    );
    expect(resEmpty.status).toBe(400);

    // 3. Oversized (> 5 MB) -> 413
    const oversizedBytes = Buffer.alloc(MAX_IMAGE_UPLOAD_BYTES + 1, 0);
    SAMPLE_PNG_BYTES.copy(oversizedBytes, 0);
    const bigFd = new FormData();
    bigFd.append(
      "file",
      new File([oversizedBytes], "huge.png", { type: "image/png" })
    );
    const resBig = await uploadImage(
      makeMultipartRequest(url, headers, bigFd),
      ctx
    );
    expect(resBig.status).toBe(413);

    // 4. Non-image MIME -> 415
    const txtFd = new FormData();
    txtFd.append("file", new File(["hello"], "note.txt", { type: "text/plain" }));
    const resTxt = await uploadImage(
      makeMultipartRequest(url, headers, txtFd),
      ctx
    );
    expect(resTxt.status).toBe(415);

    // 5. SVG -> 415
    const svgFd = new FormData();
    svgFd.append(
      "file",
      new File(['<svg xmlns="http://www.w3.org/2000/svg"></svg>'], "icon.svg", {
        type: "image/svg+xml",
      })
    );
    const resSvg = await uploadImage(
      makeMultipartRequest(url, headers, svgFd),
      ctx
    );
    expect(resSvg.status).toBe(415);

    // 6. Spoofed MIME (HTML/script disguised as image/png, or JPEG bytes disguised as image/png) -> 415
    for (const badBytes of [
      Buffer.from("<script>alert(1)</script>"),
      SAMPLE_JPEG_BYTES,
    ]) {
      const spoofFd = new FormData();
      spoofFd.append(
        "file",
        new File([badBytes], "spoof.png", { type: "image/png" })
      );
      const resSpoof = await uploadImage(
        makeMultipartRequest(url, headers, spoofFd),
        ctx
      );
      expect(resSpoof.status).toBe(415);
    }

    expect(mockClient.calls).toHaveLength(0);
  });

  it("uploads valid images through mocked CloudinaryClient, records UploadRecord, and increments Firestore app stats", async () => {
    const mockClient = createMockCloudinaryClient();
    setCloudinaryClientForTests(mockClient);

    const url = `http://localhost:3000/api/v1/projects/${projectId}/uploads`;
    const ctx = { params: Promise.resolve({ projectId }) };

    const samples = [
      { bytes: SAMPLE_PNG_BYTES, name: "avatar.png", type: "image/png", folder: "avatars" },
      { bytes: SAMPLE_JPEG_BYTES, name: "photo.jpg", type: "image/jpeg", folder: "photos" },
      { bytes: SAMPLE_GIF_BYTES, name: "anim.gif", type: "image/gif", folder: "" },
      { bytes: SAMPLE_WEBP_BYTES, name: "banner.webp", type: "image/webp", folder: "banners" },
    ];

    let totalBytes = 0;
    for (const sample of samples) {
      totalBytes += sample.bytes.length;
      const fd = new FormData();
      fd.append("file", new File([sample.bytes], sample.name, { type: sample.type }));
      if (sample.folder) {
        fd.append("folder", sample.folder);
      }

      const res = await uploadImage(
        makeMultipartRequest(
          url,
          {
            "X-API-Key": mobileKey,
            "X-Mobile-App-Id": "com.example.camera",
          },
          fd
        ),
        ctx
      );
      expect(res.status).toBe(201);
      const body = await res.json();
      expect(body.upload.projectId).toBe(projectId);
      expect(body.upload.mimeType).toBe(sample.type);
      expect(body.upload.bytes).toBe(sample.bytes.length);
    }

    expect(mockClient.calls).toHaveLength(4);
    expect(mockClient.calls[0]?.folder).toContain(projectId);
    expect(mockClient.calls[0]?.folder).toContain("avatars");

    // Verify GET list uploads
    const resList = await listUploads(
      new Request(url, {
        headers: { "X-API-Key": webKey, Origin: ALLOWED_ORIGIN },
      }),
      ctx
    );
    expect(resList.status).toBe(200);
    expect((await resList.json()).uploads).toHaveLength(4);

    // Verify Firestore project & app/meta stats
    const project = await provider.getProject(projectId);
    expect(project?.stats.uploadsCount).toBe(4);
    expect(project?.stats.uploadBytesTotal).toBe(totalBytes);

    const meta = await provider.getAppMeta();
    expect(meta.totalUploadsCount).toBe(4);
    expect(meta.totalUploadBytes).toBe(totalBytes);
  });

  it("reads Cloudinary credentials from env in HttpCloudinaryClient and throws 503 when unconfigured", async () => {
    delete process.env.CLOUDINARY_CLOUD_NAME;
    delete process.env.CLOUDINARY_API_KEY;
    delete process.env.CLOUDINARY_API_SECRET;

    const client = new HttpCloudinaryClient();
    await expect(
      client.uploadImage({
        buffer: SAMPLE_PNG_BYTES,
        mimeType: "image/png",
        folder: "proj_1",
        filename: "pic.png",
      })
    ).rejects.toMatchObject({
      code: "CLOUDINARY_NOT_CONFIGURED",
      status: 503,
    });

    process.env.CLOUDINARY_CLOUD_NAME = "demo-cloud";
    process.env.CLOUDINARY_API_KEY = "demo-key";
    process.env.CLOUDINARY_API_SECRET = "demo-secret";
    process.env.CLOUDINARY_UPLOAD_FOLDER = "easydb_test";

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          public_id: "easydb_test/proj_1/pic",
          secure_url: "https://res.cloudinary.com/demo-cloud/image/upload/v1/pic.png",
          format: "png",
          bytes: SAMPLE_PNG_BYTES.length,
          width: 100,
          height: 100,
          folder: "easydb_test/proj_1",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    try {
      const result = await client.uploadImage({
        buffer: SAMPLE_PNG_BYTES,
        mimeType: "image/png",
        folder: "proj_1",
        filename: "pic.png",
      });

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [endpoint, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(endpoint).toBe(
        "https://api.cloudinary.com/v1_1/demo-cloud/image/upload"
      );
      expect(init.method).toBe("POST");
      const sentBody = init.body as FormData;
      expect(sentBody.get("api_key")).toBe("demo-key");
      expect(sentBody.get("folder")).toBe("easydb_test/proj_1");
      expect(typeof sentBody.get("signature")).toBe("string");
      expect(result.url).toContain("res.cloudinary.com/demo-cloud");
    } catch (err) {
      expect(err).not.toBeInstanceOf(CloudinaryError);
      throw err;
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
