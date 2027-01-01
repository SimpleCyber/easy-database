import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import {
  getFirestore,
  type CollectionReference,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
  type QuerySnapshot,
  type Transaction,
} from "firebase-admin/firestore";
import {
  EnvConfigError,
  getFirebaseAdminCredentials,
  getStorageDriver,
  hasFirestoreAdminConfig,
} from "@/lib/env";
import { FirestoreStorageProvider } from "@/lib/storage/firestore-provider";
import { InMemoryFirestoreAdapter } from "@/lib/storage/in-memory-firestore";
import {
  StorageError,
  type FirestoreBackend,
  type FirestoreCollectionRef,
  type FirestoreDocRef,
  type FirestoreDocSnapshot,
  type FirestoreQuerySnapshot,
  type FirestoreTransaction,
  type StorageDriver,
  type StorageProvider,
} from "@/lib/storage/types";

function wrapDocSnapshot(snap: DocumentSnapshot): FirestoreDocSnapshot {
  return {
    id: snap.id,
    path: snap.ref.path,
    exists: snap.exists,
    data: () => snap.data() as Record<string, unknown> | undefined,
  };
}

function wrapQuerySnapshot(snap: QuerySnapshot): FirestoreQuerySnapshot {
  return {
    docs: snap.docs.map(wrapDocSnapshot),
    empty: snap.empty,
    size: snap.size,
  };
}

class AdminFirestoreBackend implements FirestoreBackend {
  constructor(private readonly db: Firestore) {}

  doc(path: string): FirestoreDocRef {
    return this.wrapDocRef(this.db.doc(path));
  }

  collection(path: string): FirestoreCollectionRef {
    return this.wrapCollectionRef(this.db.collection(path));
  }

  async runTransaction<T>(
    fn: (tx: FirestoreTransaction) => Promise<T>
  ): Promise<T> {
    return this.db.runTransaction(async (adminTx: Transaction) => {
      const wrappedTx: FirestoreTransaction = {
        get: async (ref: FirestoreDocRef) => {
          const snap = await adminTx.get(this.db.doc(ref.path));
          return wrapDocSnapshot(snap);
        },
        set: (ref, data, options) => {
          const docRef = this.db.doc(ref.path);
          if (options) {
            adminTx.set(docRef, data, options);
          } else {
            adminTx.set(docRef, data);
          }
        },
        update: (ref, data) => {
          adminTx.update(this.db.doc(ref.path), data);
        },
        delete: (ref) => {
          adminTx.delete(this.db.doc(ref.path));
        },
      };
      return fn(wrappedTx);
    });
  }

  private wrapDocRef(ref: DocumentReference): FirestoreDocRef {
    return {
      id: ref.id,
      path: ref.path,
      get: async () => wrapDocSnapshot(await ref.get()),
      set: async (data, options) => {
        if (options) {
          await ref.set(data, options);
        } else {
          await ref.set(data);
        }
      },
      update: async (data) => {
        await ref.update(data);
      },
      delete: async () => {
        await ref.delete();
      },
      collection: (name) => this.wrapCollectionRef(ref.collection(name)),
    };
  }

  private wrapCollectionRef(ref: CollectionReference): FirestoreCollectionRef {
    return {
      id: ref.id,
      path: ref.path,
      doc: (id) => this.wrapDocRef(id ? ref.doc(id) : ref.doc()),
      get: async () => wrapQuerySnapshot(await ref.get()),
      where: (field, op, value) => ({
        get: async () => wrapQuerySnapshot(await ref.where(field, op, value).get()),
      }),
    };
  }
}

function getOrInitAdminApp(): App {
  const existing = getApps();
  if (existing.length > 0) {
    return existing[0];
  }

  const creds = getFirebaseAdminCredentials();
  if (creds.serviceAccountJson) {
    const parsed = JSON.parse(creds.serviceAccountJson) as Record<
      string,
      string
    >;
    return initializeApp({
      credential: cert(parsed),
      projectId: creds.projectId,
    });
  }

  if (creds.clientEmail && creds.privateKey) {
    return initializeApp({
      credential: cert({
        projectId: creds.projectId,
        clientEmail: creds.clientEmail,
        privateKey: creds.privateKey,
      }),
      projectId: creds.projectId,
    });
  }

  return initializeApp({ projectId: creds.projectId });
}

const globalForStorage = globalThis as typeof globalThis & {
  __easydbCachedProvider?: StorageProvider | null;
  __easydbCachedDriver?: StorageDriver | null;
};

let testProvider: StorageProvider | null = null;
let warnedMemoryFallback = false;

export function setStorageProviderForTests(
  provider: StorageProvider | null
): void {
  testProvider = provider;
  if (provider === null) {
    globalForStorage.__easydbCachedProvider = null;
    globalForStorage.__easydbCachedDriver = null;
  }
}

export function getStorageProvider(): StorageProvider {
  if (testProvider) {
    return testProvider;
  }

  let driver: StorageDriver;
  try {
    driver = getStorageDriver();
  } catch (error) {
    if (error instanceof EnvConfigError) {
      throw new StorageError("STORAGE_CONFIG_ERROR", 500, error.message);
    }
    throw error;
  }

  if (
    globalForStorage.__easydbCachedProvider &&
    globalForStorage.__easydbCachedDriver === driver
  ) {
    return globalForStorage.__easydbCachedProvider;
  }

  if (driver === "memory") {
    if (
      !process.env.STORAGE_DRIVER &&
      !hasFirestoreAdminConfig() &&
      process.env.NODE_ENV !== "test" &&
      !warnedMemoryFallback
    ) {
      warnedMemoryFallback = true;
      console.warn(
        "[EasyDB] No Firestore Admin credentials configured; falling back to InMemoryFirestoreAdapter in non-production mode."
      );
    }
    globalForStorage.__easydbCachedProvider = new FirestoreStorageProvider(
      new InMemoryFirestoreAdapter()
    );
    globalForStorage.__easydbCachedDriver = "memory";
    return globalForStorage.__easydbCachedProvider;
  }

  try {
    const app = getOrInitAdminApp();
    const db = getFirestore(app);
    globalForStorage.__easydbCachedProvider = new FirestoreStorageProvider(
      new AdminFirestoreBackend(db)
    );
    globalForStorage.__easydbCachedDriver = "firestore";
    return globalForStorage.__easydbCachedProvider;
  } catch (error) {
    if (error instanceof EnvConfigError) {
      throw new StorageError("STORAGE_CONFIG_ERROR", 500, error.message);
    }
    const message =
      error instanceof Error ? error.message : "Failed to initialize Firestore.";
    throw new StorageError("STORAGE_CONFIG_ERROR", 500, message);
  }
}
