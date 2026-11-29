// Small IndexedDB wrapper for "My bar", favourites and preferences (frontend-implementation skill).
// Everything stays on this device. If IndexedDB is unavailable (private mode, blocked) the app keeps working
// from memory for this session and `storageState().failed` is true so screens can say so (copy `bar.storageFail`).
export type StoreName = "bar" | "favourites" | "meta";
export const STORE_NAMES: readonly StoreName[] = ["bar", "favourites", "meta"];

/** The only storage surface the app logic needs; a Map-backed version is used as fallback and in unit tests. */
export interface KV {
  getAll<T>(store: StoreName): Promise<T[]>;
  get<T>(store: StoreName, key: string): Promise<T | undefined>;
  /** `bar` and `favourites` records carry their own key (`name`, `id`); `meta` takes an explicit key. */
  put(store: StoreName, value: unknown, key?: string): Promise<void>;
  delete(store: StoreName, key: string): Promise<void>;
  clear(store: StoreName): Promise<void>;
}

const KEY_PATH: Record<StoreName, string | null> = { bar: "name", favourites: "id", meta: null };

export function createMemoryStore(): KV {
  const data: Record<StoreName, Map<string, unknown>> = { bar: new Map(), favourites: new Map(), meta: new Map() };
  const keyOf = (store: StoreName, value: unknown, key?: string): string => {
    const kp = KEY_PATH[store];
    const k = kp === null ? key : (value as Record<string, unknown>)[kp];
    if (typeof k !== "string" || k === "") throw new Error("missing key");
    return k;
  };
  return {
    getAll: <T>(s: StoreName) => Promise.resolve([...data[s].values()] as T[]),
    get: <T>(s: StoreName, k: string) => Promise.resolve(data[s].get(k) as T | undefined),
    put: (s, v, k) => { data[s].set(keyOf(s, v, k), structuredClone(v)); return Promise.resolve(); },
    delete: (s, k) => { data[s].delete(k); return Promise.resolve(); },
    clear: (s) => { data[s].clear(); return Promise.resolve(); },
  };
}

const DB_NAME = "pocket-bartender";
const DB_VERSION = 1;

function wrap<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((ok, fail) => { req.onsuccess = () => ok(req.result); req.onerror = () => fail(req.error ?? new Error("idb")); });
}

function openIdb(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((ok, fail) => {
    const req = factory.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of STORE_NAMES) {
        if (db.objectStoreNames.contains(name)) continue;
        const kp = KEY_PATH[name];
        db.createObjectStore(name, kp === null ? undefined : { keyPath: kp });
      }
    };
    req.onsuccess = () => ok(req.result);
    req.onerror = () => fail(req.error ?? new Error("idb open"));
    req.onblocked = () => fail(new Error("idb blocked"));
  });
}

export function createIdbStore(factory: IDBFactory): KV {
  let opening: Promise<IDBDatabase> | null = null;
  const db = () => (opening ??= openIdb(factory));
  const tx = async (store: StoreName, mode: IDBTransactionMode) => (await db()).transaction(store, mode).objectStore(store);
  return {
    getAll: async <T>(s: StoreName) => wrap((await tx(s, "readonly")).getAll()) as Promise<T[]>,
    get: async <T>(s: StoreName, k: string) => wrap((await tx(s, "readonly")).get(k)) as Promise<T | undefined>,
    put: async (s, v, k) => { const os = await tx(s, "readwrite"); await wrap(KEY_PATH[s] === null ? os.put(v, k) : os.put(v)); },
    delete: async (s, k) => { await wrap((await tx(s, "readwrite")).delete(k)); },
    clear: async (s) => { await wrap((await tx(s, "readwrite")).clear()); },
  };
}

/** IndexedDB with an in-memory fallback. After the first failure it stays on memory for the session. */
export function createResilientStore(factory: IDBFactory | undefined, onFail: () => void): KV {
  const memory = createMemoryStore();
  let idb: KV | null = factory ? createIdbStore(factory) : null;
  if (!idb) queueMicrotask(onFail);
  const run = async <T>(fn: (kv: KV) => Promise<T>): Promise<T> => {
    if (idb) {
      try { return await fn(idb); } catch { idb = null; onFail(); }
    }
    return fn(memory);
  };
  return {
    getAll: <T>(s: StoreName) => run((kv) => kv.getAll<T>(s)),
    get: <T>(s: StoreName, k: string) => run((kv) => kv.get<T>(s, k)),
    put: (s, v, k) => run((kv) => kv.put(s, v, k)),
    delete: (s, k) => run((kv) => kv.delete(s, k)),
    clear: (s) => run((kv) => kv.clear(s)),
  };
}

let failed = false;
const failListeners = new Set<() => void>();
export const storageState = () => ({ failed });
export const onStorageFail = (fn: () => void): (() => void) => { failListeners.add(fn); return () => failListeners.delete(fn); };

let shared: KV | undefined;
/** The app-wide store. Tests can swap it with `setStore`. */
export function store(): KV {
  shared ??= createResilientStore(typeof indexedDB === "undefined" ? undefined : indexedDB, () => {
    failed = true;
    failListeners.forEach((fn) => fn());
  });
  return shared;
}
export function setStore(kv: KV | undefined): void { shared = kv; failed = false; }

/** Remove everything this app keeps on the device (Settings > Clear my data). */
export async function clearAllData(kv: KV = store()): Promise<void> {
  for (const name of STORE_NAMES) await kv.clear(name);
}
