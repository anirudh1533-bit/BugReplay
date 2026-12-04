import type { CaptureEventType } from "@bugreplay/shared";

export interface PersistedEvent {
  seq: number;
  ts: number;
  type: CaptureEventType;
  url: string;
  data: Record<string, unknown>;
}

export interface PersistedState {
  sessionId: string;
  tabId: number;
  windowId: number;
  currentUrl: string;
  nextSeq: number;
  startedAt: number;
  lastScreenshotAt: number;
  queue: PersistedEvent[];
  /** Batch currently awaiting acknowledgement, so a retry reuses its id. */
  inflight: { batchId: string; seqs: number[] } | null;
}

const DB_NAME = "bugreplay-recorder";
const DB_VERSION = 1;
const STORE = "recorder-state";
const KEY = "active";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE)) database.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("indexedDB open failed"));
  });
}

function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (database) =>
      new Promise<T>((resolve, reject) => {
        const transaction = database.transaction(STORE, mode);
        const request = action(transaction.objectStore(STORE));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error("indexedDB request failed"));
        transaction.oncomplete = () => database.close();
      }),
  );
}

export async function saveState(state: PersistedState): Promise<void> {
  await run("readwrite", (store) => store.put(state, KEY));
}

export async function loadState(): Promise<PersistedState | null> {
  const stored = await run<PersistedState | undefined>("readonly", (store) => store.get(KEY));
  return stored ?? null;
}

export async function clearState(): Promise<void> {
  await run("readwrite", (store) => store.delete(KEY));
}
