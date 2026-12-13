// Studio's own storage on this device: Inbox, Sketchbook, Library, Editions, Plot log and Publish (IndexedDB "appls-studio").
const DB = "appls-studio";
export const STORES = ["inbox", "sketches", "library", "editions", "plots", "posts", "media", "gallery", "galleryfiles"] as const;
/** Synced to appls-projects; "galleryfiles" is this device's cache of full Gallery files (those live in R2 through the Worker). */
export const SYNCED = ["inbox", "sketches", "library", "editions", "plots", "posts", "media", "gallery"] as const;
export type StoreName = (typeof STORES)[number];

let dbp: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 4);
    r.onupgradeneeded = () => { for (const s of STORES) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, { keyPath: "id" }); };
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); dbp = null; }; resolve(r.result); };
    r.onerror = () => { dbp = null; reject(r.error); };
  });
  return dbp;
}
async function tx<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = fn(db.transaction(store, mode).objectStore(store));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
export interface Rec { id: string; updated: number; created: number; sha?: string; syncedUpdated?: number; blob?: Blob; synced?: boolean }
export function table<T extends Rec>(name: StoreName) {
  return {
    list: () => tx<T[]>(name, "readonly", (s) => s.getAll() as IDBRequest<T[]>).then((a) => { for (const r of a) r.updated ??= r.created ?? 0; return a.sort((x, y) => y.updated - x.updated); }),
    get: (id: string) => tx<T | undefined>(name, "readonly", (s) => s.get(id) as IDBRequest<T | undefined>),
    /** Save a change made on this device (marks it for the next sync). */
    save: (r: T) => { r.updated = Date.now(); return tx(name, "readwrite", (s) => s.put(r)); },
    /** Store as is (used by sync). */
    put: (r: T) => tx(name, "readwrite", (s) => s.put(r)),
    remove: async (id: string) => {
      const r = await tx<T | undefined>(name, "readonly", (s) => s.get(id) as IDBRequest<T | undefined>);
      await tx(name, "readwrite", (s) => s.delete(id));
      if (r?.sha || r?.synced) addTomb(name, id);
    },
    drop: (id: string) => tx(name, "readwrite", (s) => s.delete(id)),
  };
}
const tombKey = (n: StoreName) => (n === "inbox" ? "studio.inboxTombs" : `studio.tombs.${n}`);
export const tombs = (n: StoreName): string[] => { try { return JSON.parse(localStorage.getItem(tombKey(n)) || "[]"); } catch { return []; } };
export const setTombs = (n: StoreName, t: string[]) => localStorage.setItem(tombKey(n), JSON.stringify([...new Set(t)]));
const addTomb = (n: StoreName, id: string) => setTombs(n, [...tombs(n), id]);
export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
export const device = () => (/iPad|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1 ? "iPad" : /iPhone/.test(navigator.userAgent) ? "iPhone" : "PC");
