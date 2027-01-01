export type AllowedImageMimeType =
  | "image/jpeg"
  | "image/png"
  | "image/webp"
  | "image/gif"
  | "image/avif";

export type AllowedImageFormat = "jpg" | "png" | "webp" | "gif" | "avif";

export interface ValidatedImageFile {
  buffer: Buffer;
  mimeType: AllowedImageMimeType;
  format: AllowedImageFormat;
  bytes: number;
  originalName: string;
}

export interface CloudinaryUploadParams {
  buffer: Buffer;
  mimeType: AllowedImageMimeType;
  folder: string;
  publicId?: string;
  filename?: string;
}

export interface CloudinaryUploadResult {
  publicId: string;
  url: string;
  format: string;
  bytes: number;
  width: number | null;
  height: number | null;
  folder: string;
}

export interface CloudinaryClient {
  uploadImage(params: CloudinaryUploadParams): Promise<CloudinaryUploadResult>;
}

export type CloudinaryErrorCode =
  | "INVALID_IMAGE"
  | "UNSUPPORTED_MEDIA_TYPE"
  | "FILE_TOO_LARGE"
  | "CLOUDINARY_NOT_CONFIGURED"
  | "CLOUDINARY_UPLOAD_FAILED";

export class CloudinaryError extends Error {
  readonly code: CloudinaryErrorCode;
  readonly status: 400 | 413 | 415 | 502 | 503;

  constructor(
    code: CloudinaryErrorCode,
    status: 400 | 413 | 415 | 502 | 503,
    message: string
  ) {
    super(message);
    this.name = "CloudinaryError";
    this.code = code;
    this.status = status;
  }
}
