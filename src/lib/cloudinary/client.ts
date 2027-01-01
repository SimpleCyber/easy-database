import { createHash } from "node:crypto";
import { EnvConfigError, getCloudinaryConfig } from "@/lib/env";
import {
  CloudinaryError,
  type CloudinaryClient,
  type CloudinaryUploadParams,
  type CloudinaryUploadResult,
} from "@/lib/cloudinary/types";

interface CloudinaryApiResponse {
  public_id?: string;
  secure_url?: string;
  url?: string;
  format?: string;
  bytes?: number;
  width?: number;
  height?: number;
  folder?: string;
  error?: {
    message?: string;
  };
}

export function signCloudinaryParams(
  params: Record<string, string>,
  apiSecret: string
): string {
  const sortedEntries = Object.keys(params)
    .filter((key) => params[key] !== undefined && params[key] !== "")
    .sort()
    .map((key) => `${key}=${params[key]}`);

  const toSign = `${sortedEntries.join("&")}${apiSecret}`;
  return createHash("sha1").update(toSign, "utf8").digest("hex");
}

export class HttpCloudinaryClient implements CloudinaryClient {
  async uploadImage(
    params: CloudinaryUploadParams
  ): Promise<CloudinaryUploadResult> {
    let config;
    try {
      config = getCloudinaryConfig();
    } catch (error) {
      if (error instanceof EnvConfigError) {
        throw new CloudinaryError(
          "CLOUDINARY_NOT_CONFIGURED",
          503,
          error.message
        );
      }
      throw error;
    }

    const timestamp = String(Math.floor(Date.now() / 1000));
    const cleanSubFolder = params.folder.replace(/^\/+|\/+$/g, "");
    const targetFolder = cleanSubFolder
      ? `${config.uploadFolder}/${cleanSubFolder}`
      : config.uploadFolder;

    const signable: Record<string, string> = {
      folder: targetFolder,
      timestamp,
      ...(params.publicId ? { public_id: params.publicId } : {}),
    };

    const signature = signCloudinaryParams(signable, config.apiSecret);

    const formData = new FormData();
    const blob = new Blob([new Uint8Array(params.buffer)], {
      type: params.mimeType,
    });
    formData.append("file", blob, params.filename || "upload");
    formData.append("api_key", config.apiKey);
    formData.append("timestamp", timestamp);
    formData.append("signature", signature);
    formData.append("folder", targetFolder);
    if (params.publicId) {
      formData.append("public_id", params.publicId);
    }

    const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(
      config.cloudName
    )}/image/upload`;

    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: "POST",
        body: formData,
      });
    } catch {
      throw new CloudinaryError(
        "CLOUDINARY_UPLOAD_FAILED",
        502,
        "Failed to reach Cloudinary upload service."
      );
    }

    let body: CloudinaryApiResponse;
    try {
      body = (await response.json()) as CloudinaryApiResponse;
    } catch {
      throw new CloudinaryError(
        "CLOUDINARY_UPLOAD_FAILED",
        502,
        "Received invalid response from Cloudinary."
      );
    }

    if (!response.ok || !body.public_id || !(body.secure_url || body.url)) {
      const upstreamMessage =
        body.error?.message || `Cloudinary upload failed (${response.status}).`;
      throw new CloudinaryError(
        "CLOUDINARY_UPLOAD_FAILED",
        502,
        upstreamMessage
      );
    }

    return {
      publicId: body.public_id,
      url: body.secure_url || body.url || "",
      format: body.format || "",
      bytes: typeof body.bytes === "number" ? body.bytes : params.buffer.length,
      width: typeof body.width === "number" ? body.width : null,
      height: typeof body.height === "number" ? body.height : null,
      folder: body.folder || targetFolder,
    };
  }
}
