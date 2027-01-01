import { randomBytes } from "node:crypto";
import type {
  FirestoreBackend,
  FirestoreCollectionRef,
  FirestoreDocRef,
  FirestoreDocSnapshot,
  FirestoreQuerySnapshot,
  FirestoreTransaction,
} from "@/lib/storage/types";

function normalizePath(path: string): string {
  return path.replace(/^\/+|\/+$/g, "");
}

function generateAutoId(): string {
  return randomBytes(15).toString("base64url").replace(/[^a-zA-Z0-9]/g, "x").slice(0, 20);
}

function cloneData<T>(value: T): T {
  return structuredClone(value);
}

function getNestedValue(obj: Record<string, unknown>, fieldPath: string): unknown {
  const parts = fieldPath.split(".");
  let current: unknown = obj;
  for (const part of parts) {
    if (
      part === "__proto__" ||
      part === "constructor" ||
      part === "prototype"
    ) {
      return undefined;
    }
    if (current === null || typeof current !== "object" || Array.isArray(current)) {
      return undefined;
    }
    const record = current as Record<string, unknown>;
    if (!Object.prototype.hasOwnProperty.call(record, part)) {
      return undefined;
    }
    current = record[part];
  }
  return current;
}

function applyDotUpdate(
  target: Record<string, unknown>,
  updates: Record<string, unknown>
): Record<string, unknown> {
  const next = cloneData(target);
  for (const [key, val] of Object.entries(updates)) {
    const parts = key.split(".");
    if (
      parts.some(
        (p) => p === "__proto__" || p === "constructor" || p === "prototype"
      )
    ) {
      continue;
    }
    let cursor: Record<string, unknown> = next;
    for (let i = 0; i < parts.length - 1; i++) {
      const part = parts[i];
      const existing = cursor[part];
      if (
        existing === null ||
        typeof existing !== "object" ||
        Array.isArray(existing)
      ) {
        cursor[part] = {};
      }
      cursor = cursor[part] as Record<string, unknown>;
    }
    const leaf = parts[parts.length - 1];
    cursor[leaf] = cloneData(val);
  }
  return next;
}

export class InMemoryFirestoreAdapter implements FirestoreBackend {
  private readonly store = new Map<string, Record<string, unknown>>();
  private txQueue: Promise<void> = Promise.resolve();

  doc(path: string): FirestoreDocRef {
    const normalized = normalizePath(path);
    const segments = normalized.split("/").filter(Boolean);
    if (segments.length < 2 || segments.length % 2 !== 0) {
      throw new Error(`Invalid Firestore document path: "${path}"`);
    }
    return this.createDocRef(normalized);
  }

  collection(path: string): FirestoreCollectionRef {
    const normalized = normalizePath(path);
    const segments = normalized.split("/").filter(Boolean);
    if (segments.length < 1 || segments.length % 2 === 0) {
      throw new Error(`Invalid Firestore collection path: "${path}"`);
    }
    return this.createCollectionRef(normalized);
  }

  async runTransaction<T>(
    fn: (tx: FirestoreTransaction) => Promise<T>
  ): Promise<T> {
    let release!: () => void;
    const prev = this.txQueue;
    this.txQueue = new Promise<void>((resolve) => {
      release = resolve;
    });

    await prev;
    try {
      const staged = new Map<string, Record<string, unknown> | null>();

      const readRaw = (docPath: string): Record<string, unknown> | undefined => {
        if (staged.has(docPath)) {
          const val = staged.get(docPath);
          return val === null ? undefined : val;
        }
        return this.store.get(docPath);
      };

      const tx: FirestoreTransaction = {
        get: async (ref: FirestoreDocRef): Promise<FirestoreDocSnapshot> => {
          const docPath = normalizePath(ref.path);
          const data = readRaw(docPath);
          const id = docPath.split("/").pop() ?? "";
          return {
            id,
            path: docPath,
            exists: data !== undefined,
            data: () => (data !== undefined ? cloneData(data) : undefined),
          };
        },
        set: (
          ref: FirestoreDocRef,
          data: Record<string, unknown>,
          options?: { merge?: boolean }
        ): void => {
          const docPath = normalizePath(ref.path);
          if (options?.merge) {
            const existing = readRaw(docPath) ?? {};
            staged.set(docPath, { ...cloneData(existing), ...cloneData(data) });
          } else {
            staged.set(docPath, cloneData(data));
          }
        },
        update: (
          ref: FirestoreDocRef,
          data: Record<string, unknown>
        ): void => {
          const docPath = normalizePath(ref.path);
          const existing = readRaw(docPath);
          if (!existing) {
            throw new Error(`Document does not exist at path: "${docPath}"`);
          }
          staged.set(docPath, applyDotUpdate(existing, data));
        },
        delete: (ref: FirestoreDocRef): void => {
          const docPath = normalizePath(ref.path);
          staged.set(docPath, null);
        },
      };

      const result = await fn(tx);

      for (const [docPath, value] of staged.entries()) {
        if (value === null) {
          this.store.delete(docPath);
        } else {
          this.store.set(docPath, value);
        }
      }

      return result;
    } finally {
      release();
    }
  }

  private createDocRef(docPath: string): FirestoreDocRef {
    const id = docPath.split("/").pop() ?? "";
    return {
      id,
      path: docPath,
      get: async (): Promise<FirestoreDocSnapshot> => {
        const data = this.store.get(docPath);
        return {
          id,
          path: docPath,
          exists: data !== undefined,
          data: () => (data !== undefined ? cloneData(data) : undefined),
        };
      },
      set: async (
        data: Record<string, unknown>,
        options?: { merge?: boolean }
      ): Promise<void> => {
        if (options?.merge) {
          const existing = this.store.get(docPath) ?? {};
          this.store.set(docPath, {
            ...cloneData(existing),
            ...cloneData(data),
          });
        } else {
          this.store.set(docPath, cloneData(data));
        }
      },
      update: async (data: Record<string, unknown>): Promise<void> => {
        const existing = this.store.get(docPath);
        if (!existing) {
          throw new Error(`Document does not exist at path: "${docPath}"`);
        }
        this.store.set(docPath, applyDotUpdate(existing, data));
      },
      delete: async (): Promise<void> => {
        this.store.delete(docPath);
      },
      collection: (name: string): FirestoreCollectionRef => {
        const cleanName = normalizePath(name);
        return this.collection(`${docPath}/${cleanName}`);
      },
    };
  }

  private createCollectionRef(collectionPath: string): FirestoreCollectionRef {
    const id = collectionPath.split("/").pop() ?? "";
    const prefix = `${collectionPath}/`;

    const listDirectDocs = (): FirestoreDocSnapshot[] => {
      const snapshots: FirestoreDocSnapshot[] = [];
      for (const [docPath, data] of this.store.entries()) {
        if (!docPath.startsWith(prefix)) continue;
        const remainder = docPath.slice(prefix.length);
        if (!remainder || remainder.includes("/")) continue;
        snapshots.push({
          id: remainder,
          path: docPath,
          exists: true,
          data: () => cloneData(data),
        });
      }
      return snapshots;
    };

    return {
      id,
      path: collectionPath,
      doc: (docId?: string): FirestoreDocRef => {
        const resolvedId = docId ? normalizePath(docId) : generateAutoId();
        return this.doc(`${collectionPath}/${resolvedId}`);
      },
      get: async (): Promise<FirestoreQuerySnapshot> => {
        const docs = listDirectDocs();
        return {
          docs,
          empty: docs.length === 0,
          size: docs.length,
        };
      },
      where: (field: string, _op: "==", value: unknown) => ({
        get: async (): Promise<FirestoreQuerySnapshot> => {
          const docs = listDirectDocs().filter((snap) => {
            const data = snap.data();
            if (!data) return false;
            return getNestedValue(data, field) === value;
          });
          return {
            docs,
            empty: docs.length === 0,
            size: docs.length,
          };
        },
      }),
    };
  }
}
