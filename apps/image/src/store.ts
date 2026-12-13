// Local storage in IndexedDB (works offline on iPad and PC): projects and their source images.
import type { Project } from "./model";

const DB = "appls-image";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains("projects")) db.createObjectStore("projects", { keyPath: "id" });
      if (!db.objectStoreNames.contains("images")) db.createObjectStore("images");
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function tx<T>(storeName: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(storeName, mode);
    const req = fn(t.objectStore(storeName));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export const store = {
  list: () => tx<Project[]>("projects", "readonly", (s) => s.getAll() as IDBRequest<Project[]>).then((ps) => ps.sort((a, b) => b.updated - a.updated)),
  get: (id: string) => tx<Project | undefined>("projects", "readonly", (s) => s.get(id) as IDBRequest<Project | undefined>),
  put: (p: Project) => tx("projects", "readwrite", (s) => s.put(p)),
  remove: async (id: string) => { await tx("projects", "readwrite", (s) => s.delete(id)); await tx("images", "readwrite", (s) => s.delete(id)); },
};

export const imageStore = {
  get: (projectId: string) => tx<Blob | undefined>("images", "readonly", (s) => s.get(projectId) as IDBRequest<Blob | undefined>),
  put: (projectId: string, b: Blob) => tx("images", "readwrite", (s) => s.put(b, projectId)),
};

/** Ask the browser not to evict our data (granted automatically for Home Screen apps on iPad). */
export async function requestPersistence(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}

export function slug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "untitled";
}
