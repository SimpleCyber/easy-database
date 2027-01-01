import { HttpCloudinaryClient } from "@/lib/cloudinary/client";
import type { CloudinaryClient } from "@/lib/cloudinary/types";

const defaultCloudinaryClient = new HttpCloudinaryClient();
let overrideClient: CloudinaryClient | null = null;

export function getCloudinaryClient(): CloudinaryClient {
  return overrideClient ?? defaultCloudinaryClient;
}

export function setCloudinaryClientForTests(
  client: CloudinaryClient | null
): void {
  overrideClient = client;
}
