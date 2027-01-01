import {
  CloudinaryError,
  type AllowedImageFormat,
  type AllowedImageMimeType,
  type ValidatedImageFile,
} from "@/lib/cloudinary/types";

export const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
export const UPLOAD_FOLDER_REGEX = /^[a-zA-Z0-9_-]{1,32}$/;

const MIME_TO_FORMAT: Record<AllowedImageMimeType, AllowedImageFormat> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
};

function isAllowedMimeType(mime: string): mime is AllowedImageMimeType {
  return Object.prototype.hasOwnProperty.call(MIME_TO_FORMAT, mime);
}

export function detectImageFormatFromBuffer(
  buffer: Buffer
): AllowedImageFormat | null {
  if (buffer.length < 4) {
    return null;
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "jpg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "png";
  }

  // GIF: GIF87a or GIF89a
  if (buffer.length >= 6) {
    const header6 = buffer.subarray(0, 6).toString("ascii");
    if (header6 === "GIF87a" || header6 === "GIF89a") {
      return "gif";
    }
  }

  // WEBP: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "webp";
  }

  // AVIF: ISO BMFF ftyp box with avif/avis brand
  if (
    buffer.length >= 12 &&
    buffer.subarray(4, 8).toString("ascii") === "ftyp"
  ) {
    const majorBrand = buffer.subarray(8, 12).toString("ascii");
    if (majorBrand === "avif" || majorBrand === "avis") {
      return "avif";
    }
    if (majorBrand === "mif1" && buffer.length >= 20) {
      const boxSize = Math.min(buffer.length, buffer.readUInt32BE(0));
      for (let offset = 16; offset + 4 <= boxSize; offset += 4) {
        const brand = buffer.subarray(offset, offset + 4).toString("ascii");
        if (brand === "avif" || brand === "avis") {
          return "avif";
        }
      }
    }
  }

  return null;
}

export function validateUploadFolder(folder: unknown): string {
  if (folder === undefined || folder === null) {
    return "";
  }
  if (typeof folder !== "string") {
    throw new CloudinaryError(
      "INVALID_IMAGE",
      400,
      "Folder parameter must be a string."
    );
  }
  const trimmed = folder.trim();
  if (!trimmed) {
    return "";
  }
  if (!UPLOAD_FOLDER_REGEX.test(trimmed)) {
    throw new CloudinaryError(
      "INVALID_IMAGE",
      400,
      "Invalid folder name. Must match ^[a-zA-Z0-9_-]{1,32}$."
    );
  }
  return trimmed;
}

export async function validateImageFile(
  file: unknown
): Promise<ValidatedImageFile> {
  if (!file || !(file instanceof Blob)) {
    throw new CloudinaryError(
      "INVALID_IMAGE",
      400,
      "A non-empty image file in the 'file' form field is required."
    );
  }

  if (file.size <= 0) {
    throw new CloudinaryError(
      "INVALID_IMAGE",
      400,
      "Uploaded image file must not be empty."
    );
  }

  if (file.size > MAX_IMAGE_UPLOAD_BYTES) {
    throw new CloudinaryError(
      "FILE_TOO_LARGE",
      413,
      `Image file exceeds the maximum allowed size of ${MAX_IMAGE_UPLOAD_BYTES} bytes (5 MB).`
    );
  }

  const declaredMime = (file.type || "").trim().toLowerCase();
  if (declaredMime === "image/svg+xml" || !isAllowedMimeType(declaredMime)) {
    throw new CloudinaryError(
      "UNSUPPORTED_MEDIA_TYPE",
      415,
      "Unsupported image type. Allowed types: image/jpeg, image/png, image/webp, image/gif, image/avif."
    );
  }

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  if (buffer.length === 0) {
    throw new CloudinaryError(
      "INVALID_IMAGE",
      400,
      "Uploaded image file must not be empty."
    );
  }

  if (buffer.length > MAX_IMAGE_UPLOAD_BYTES) {
    throw new CloudinaryError(
      "FILE_TOO_LARGE",
      413,
      `Image file exceeds the maximum allowed size of ${MAX_IMAGE_UPLOAD_BYTES} bytes (5 MB).`
    );
  }

  const detectedFormat = detectImageFormatFromBuffer(buffer);
  const expectedFormat = MIME_TO_FORMAT[declaredMime];

  if (!detectedFormat || detectedFormat !== expectedFormat) {
    throw new CloudinaryError(
      "UNSUPPORTED_MEDIA_TYPE",
      415,
      "Image file content does not match its declared MIME type."
    );
  }

  const originalName =
    "name" in file && typeof (file as File).name === "string"
      ? (file as File).name
      : `upload.${expectedFormat}`;

  return {
    buffer,
    mimeType: declaredMime,
    format: expectedFormat,
    bytes: buffer.length,
    originalName,
  };
}
