import type { ListDocumentsOptions } from "@/lib/storage/types";
import { SecurityError } from "@/lib/security/types";

export const PROJECT_ID_REGEX = /^[a-zA-Z0-9_-]{4,64}$/;
export const COLLECTION_NAME_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;
export const DOC_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
export const QUERY_KEY_REGEX = /^[a-zA-Z0-9_.]{1,64}$/;

export const MAX_DOCUMENT_BYTES = 102_400; // 100 KB
export const MAX_NESTING_DEPTH = 10;
export const MAX_KEYS_PER_OBJECT = 100;

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function validateProjectId(projectId: string): string {
  if (!projectId || !PROJECT_ID_REGEX.test(projectId)) {
    throw new SecurityError(
      "INVALID_PROJECT_ID",
      400,
      "Invalid project ID format."
    );
  }
  return projectId;
}

export function validateCollectionName(collection: string): string {
  if (
    !collection ||
    !COLLECTION_NAME_REGEX.test(collection) ||
    (collection.startsWith("__") && collection.endsWith("__"))
  ) {
    throw new SecurityError(
      "INVALID_COLLECTION",
      400,
      "Invalid collection name. Must match ^[a-zA-Z0-9_-]{1,64}$ and not be reserved."
    );
  }
  return collection;
}

export function validateDocId(docId: string): string {
  if (!docId || !DOC_ID_REGEX.test(docId)) {
    throw new SecurityError(
      "INVALID_DOCUMENT_ID",
      400,
      "Invalid document ID. Must match ^[a-zA-Z0-9_-]{1,128}$."
    );
  }
  return docId;
}

function validateJsonValue(value: unknown, depth: number): unknown {
  if (depth > MAX_NESTING_DEPTH) {
    throw new SecurityError(
      "INVALID_PAYLOAD",
      400,
      `Document exceeds maximum nesting depth of ${MAX_NESTING_DEPTH}.`
    );
  }

  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean"
  ) {
    return value;
  }

  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new SecurityError(
        "INVALID_PAYLOAD",
        400,
        "Document numbers must be finite."
      );
    }
    return value;
  }

  if (Array.isArray(value)) {
    const out: unknown[] = [];
    for (const item of value) {
      if (item === undefined) {
        throw new SecurityError(
          "INVALID_PAYLOAD",
          400,
          "Arrays cannot contain undefined values."
        );
      }
      out.push(validateJsonValue(item, depth + 1));
    }
    return out;
  }

  if (!isPlainObject(value)) {
    throw new SecurityError(
      "INVALID_PAYLOAD",
      400,
      "Document values must be plain JSON values."
    );
  }

  const keys = Object.getOwnPropertyNames(value);
  if (keys.length > MAX_KEYS_PER_OBJECT) {
    throw new SecurityError(
      "INVALID_PAYLOAD",
      400,
      `Object exceeds maximum of ${MAX_KEYS_PER_OBJECT} keys.`
    );
  }

  const clean: Record<string, unknown> = {};
  for (const key of keys) {
    if (FORBIDDEN_KEYS.has(key)) {
      throw new SecurityError(
        "INVALID_PAYLOAD",
        400,
        `Forbidden property key "${key}" is not allowed.`
      );
    }
    const child = value[key];
    if (child !== undefined) {
      clean[key] = validateJsonValue(child, depth + 1);
    }
  }

  return clean;
}

export function validateDocumentData(data: unknown): Record<string, unknown> {
  if (!isPlainObject(data)) {
    throw new SecurityError(
      "INVALID_PAYLOAD",
      400,
      "Document payload must be a plain JSON object."
    );
  }

  const sanitized = validateJsonValue(data, 1) as Record<string, unknown>;

  let serialized: string;
  try {
    serialized = JSON.stringify(sanitized);
  } catch {
    throw new SecurityError(
      "INVALID_PAYLOAD",
      400,
      "Document payload is not JSON-serializable."
    );
  }

  if (Buffer.byteLength(serialized, "utf8") > MAX_DOCUMENT_BYTES) {
    throw new SecurityError(
      "PAYLOAD_TOO_LARGE",
      413,
      `Document payload exceeds maximum size of ${MAX_DOCUMENT_BYTES} bytes (100 KB).`
    );
  }

  return sanitized;
}

function validateQueryKey(key: string, paramName: string): string {
  if (!QUERY_KEY_REGEX.test(key)) {
    throw new SecurityError(
      "INVALID_QUERY",
      400,
      `Invalid ${paramName} parameter "${key}".`
    );
  }
  const parts = key.split(".");
  for (const part of parts) {
    if (!part || FORBIDDEN_KEYS.has(part)) {
      throw new SecurityError(
        "INVALID_QUERY",
        400,
        `Forbidden ${paramName} key segment "${part}".`
      );
    }
  }
  return key;
}

export function validateQueryParams(
  input: URLSearchParams | Record<string, string | undefined>
): ListDocumentsOptions {
  const getParam = (name: string): string | undefined => {
    if (input instanceof URLSearchParams) {
      const val = input.get(name);
      return val === null ? undefined : val;
    }
    return input[name];
  };

  let limit = 20;
  const rawLimit = getParam("limit");
  if (rawLimit !== undefined && rawLimit !== "") {
    if (!/^-?\d+$/.test(rawLimit.trim())) {
      throw new SecurityError(
        "INVALID_QUERY",
        400,
        "Query parameter 'limit' must be an integer."
      );
    }
    const parsed = Number.parseInt(rawLimit.trim(), 10);
    if (parsed < 1) {
      throw new SecurityError(
        "INVALID_QUERY",
        400,
        "Query parameter 'limit' must be at least 1."
      );
    }
    limit = Math.min(100, parsed);
  }

  let offset = 0;
  const rawOffset = getParam("offset");
  if (rawOffset !== undefined && rawOffset !== "") {
    if (!/^-?\d+$/.test(rawOffset.trim())) {
      throw new SecurityError(
        "INVALID_QUERY",
        400,
        "Query parameter 'offset' must be an integer."
      );
    }
    const parsed = Number.parseInt(rawOffset.trim(), 10);
    if (parsed < 0) {
      throw new SecurityError(
        "INVALID_QUERY",
        400,
        "Query parameter 'offset' must be >= 0."
      );
    }
    offset = parsed;
  }

  const rawFilterField = getParam("filterField")?.trim();
  const filterField = rawFilterField
    ? validateQueryKey(rawFilterField, "filterField")
    : undefined;

  const rawFilterValue = getParam("filterValue");
  const filterValue =
    filterField !== undefined && rawFilterValue !== undefined
      ? rawFilterValue
      : undefined;

  const rawOrderBy = getParam("orderBy")?.trim();
  const orderBy = rawOrderBy
    ? validateQueryKey(rawOrderBy, "orderBy")
    : undefined;

  const rawOrderDir = getParam("orderDir")?.trim().toLowerCase();
  let orderDir: "asc" | "desc" = "asc";
  if (rawOrderDir !== undefined && rawOrderDir !== "") {
    if (rawOrderDir !== "asc" && rawOrderDir !== "desc") {
      throw new SecurityError(
        "INVALID_QUERY",
        400,
        "Query parameter 'orderDir' must be 'asc' or 'desc'."
      );
    }
    orderDir = rawOrderDir;
  }

  return {
    limit,
    offset,
    ...(filterField !== undefined ? { filterField } : {}),
    ...(filterValue !== undefined ? { filterValue } : {}),
    ...(orderBy !== undefined ? { orderBy } : {}),
    orderDir,
  };
}
