// Inbox: quick captures (photos, links, notes) stored on this device and synced through the same
// private GitHub repo as the projects, in a folder inbox/ (one .json per item, plus .jpg for photos).
import { getConfig, type SyncConfig } from "../../apps/generative/src/sync";

export type InboxKind = "photo" | "link" | "note";
export interface InboxItem {
  id: string;
  kind: InboxKind;
  created: number;
  text?: string; // note text or a comment on a photo or link
  url?: string;
  w?: number;
  h?: number;
  blob?: Blob; // photos only, 2400 px long edge JPEG
  synced?: boolean;
  device?: string;
}

const DB = "appls-studio";
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains("inbox")) r.result.createObjectStore("inbox", { keyPath: "id" }); };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = fn(db.transaction("inbox", mode).objectStore("inbox"));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
export const inbox = {
  list: () => tx<InboxItem[]>("readonly", (s) => s.getAll() as IDBRequest<InboxItem[]>).then((a) => a.sort((x, y) => y.created - x.created)),
  put: (i: InboxItem) => tx("readwrite", (s) => s.put(i)),
  remove: async (id: string) => {
    const it = await tx<InboxItem | undefined>("readonly", (s) => s.get(id) as IDBRequest<InboxItem | undefined>);
    await tx("readwrite", (s) => s.delete(id));
    if (it?.synced) setTombs([...tombs(), id]);
  },
};

const TOMB = "studio.inboxTombs";
const tombs = (): string[] => { try { return JSON.parse(localStorage.getItem(TOMB) || "[]"); } catch { return []; } };
const setTombs = (t: string[]) => localStorage.setItem(TOMB, JSON.stringify([...new Set(t)]));
export const device = () => (/iPad|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1 ? "iPad" : /iPhone/.test(navigator.userAgent) ? "iPhone" : "PC");
export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/** Resize a photo on the device to 2400 px on the long edge (originals never leave the device). */
export async function preparePhoto(file: File): Promise<{ blob: Blob; w: number; h: number }> {
  const url = URL.createObjectURL(file);
  try {
    const im = new Image(); im.src = url; await im.decode();
    const s = Math.min(1, 2400 / Math.max(im.naturalWidth, im.naturalHeight));
    const w = Math.round(im.naturalWidth * s), h = Math.round(im.naturalHeight * s);
    const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
    const cx = cv.getContext("2d")!; cx.imageSmoothingQuality = "high"; cx.drawImage(im, 0, 0, w, h);
    const blob = await new Promise<Blob>((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error("encode"))), "image/jpeg", 0.86));
    return { blob, w, h };
  } finally { URL.revokeObjectURL(url); }
}

// ---------------------------------------------------------------- sync
async function api<T>(c: SyncConfig, path: string, init: RequestInit = {}): Promise<T> {
  const r = await fetch(`https://api.github.com/repos/${c.repo}${path}`, {
    ...init,
    cache: "no-store",
    headers: { Authorization: `Bearer ${c.token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", ...(init.body ? { "Content-Type": "application/json" } : {}) },
  });
  if (r.status === 404) throw Object.assign(new Error("404"), { status: 404 });
  if (!r.ok) throw new Error(`GitHub ${r.status}: ${(await r.text().catch(() => "")).slice(0, 140)}`);
  return r.status === 204 ? (undefined as T) : r.json();
}
const blobB64 = (b: Blob) => new Promise<string>((res, rej) => { const f = new FileReader(); f.onload = () => res(String(f.result).split(",")[1]); f.onerror = rej; f.readAsDataURL(b); });
const textB64 = (s: string) => { const bytes = new TextEncoder().encode(s); let o = ""; for (let i = 0; i < bytes.length; i += 0x8000) o += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(o); };
const b64Text = (b: string) => new TextDecoder().decode(Uint8Array.from(atob(b.replace(/\s/g, "")), (c) => c.charCodeAt(0)));
const b64Blob = (b: string, type: string) => new Blob([Uint8Array.from(atob(b.replace(/\s/g, "")), (c) => c.charCodeAt(0))], { type });
const meta = (i: InboxItem) => JSON.stringify({ id: i.id, kind: i.kind, created: i.created, text: i.text ?? "", url: i.url ?? "", w: i.w, h: i.h, device: i.device ?? "" }, null, 2) + "\n";

export interface InboxReport { sent: number; received: number; removed: number }
export async function pendingInbox(): Promise<number> {
  if (!getConfig()) return 0;
  return (await inbox.list()).filter((i) => !i.synced).length + tombs().length;
}
export async function syncInbox(): Promise<InboxReport> {
  const c = getConfig(); const rep: InboxReport = { sent: 0, received: 0, removed: 0 };
  if (!c) return rep;
  const q = `?ref=${encodeURIComponent(c.branch)}`;
  let remote: { name: string; sha: string; path: string }[] = [];
  try { remote = await api(c, `/contents/inbox${q}`); } catch (e) { if ((e as { status?: number }).status !== 404) throw e; }
  const rmap = new Map(remote.map((f) => [f.name, f]));
  // deletions made here
  const t = tombs(); const left: string[] = [];
  for (const id of t) {
    try {
      for (const name of [`${id}.json`, `${id}.jpg`]) {
        const f = rmap.get(name);
        if (f) { await api(c, `/contents/inbox/${name}`, { method: "DELETE", body: JSON.stringify({ message: `Inbox: remove ${id}`, sha: f.sha, branch: c.branch }) }); rmap.delete(name); }
      }
    } catch { left.push(id); }
  }
  setTombs(left);
  rep.removed = t.length - left.length;
  // send new items
  const local = await inbox.list(); const sentNow = new Set<string>();
  for (const i of local.filter((x) => !x.synced)) {
    if (i.blob && !rmap.has(`${i.id}.jpg`)) await api(c, `/contents/inbox/${i.id}.jpg`, { method: "PUT", body: JSON.stringify({ message: `Inbox: photo from ${i.device ?? "device"}`, content: await blobB64(i.blob), branch: c.branch }) });
    if (!rmap.has(`${i.id}.json`)) await api(c, `/contents/inbox/${i.id}.json`, { method: "PUT", body: JSON.stringify({ message: `Inbox: ${i.kind} from ${i.device ?? "device"}`, content: textB64(meta(i)), branch: c.branch }) });
    i.synced = true; await inbox.put(i); sentNow.add(i.id); rep.sent++;
  }
  // receive items from the other device; drop synced items that were removed there
  const have = new Set(local.map((i) => i.id));
  const remoteIds = new Set([...rmap.keys()].filter((n) => n.endsWith(".json")).map((n) => n.slice(0, -5)));
  for (const id of remoteIds) {
    if (have.has(id)) continue;
    const j = await api<{ content: string }>(c, `/contents/inbox/${id}.json${q}`);
    const m = JSON.parse(b64Text(j.content)) as InboxItem;
    const item: InboxItem = { ...m, id, synced: true };
    if (m.kind === "photo" && rmap.has(`${id}.jpg`)) {
      const f = rmap.get(`${id}.jpg`)!;
      const blob = await api<{ content: string }>(c, `/git/blobs/${f.sha}`);
      item.blob = b64Blob(blob.content, "image/jpeg");
    }
    await inbox.put(item); rep.received++;
  }
  for (const i of local) if (i.synced && !sentNow.has(i.id) && !remoteIds.has(i.id)) { await tx("readwrite", (s) => s.delete(i.id)); rep.removed++; }
  return rep;
}
