// Sync of Studio's own collections with the private GitHub repo used for projects.
// One file per item: <folder>/<id>.json, plus <id>.jpg when the item has a picture.
// Changed on one device: that version wins. Changed on both: this device keeps its version and the
// other device's arrives as a copy ("… (other device)"), so nothing is ever overwritten silently.
import { getConfig, type SyncConfig } from "../../apps/generative/src/sync";
import { table, tombs, setTombs, newId, type Rec, type StoreName } from "./db";

const FOLDER: Record<StoreName, string> = { inbox: "inbox", sketches: "sketches", library: "library", editions: "editions", plots: "plot-log", posts: "posts", media: "post-media", gallery: "gallery", galleryfiles: "" };
class NotFound extends Error {}
async function api<T>(c: SyncConfig, path: string, init: RequestInit = {}): Promise<T> {
  const r = await fetch(`https://api.github.com/repos/${c.repo}${path}`, {
    ...init, cache: "no-store",
    headers: { Authorization: `Bearer ${c.token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", ...(init.body ? { "Content-Type": "application/json" } : {}) },
  });
  if (r.status === 404) throw new NotFound("404");
  if (!r.ok) throw new Error(`GitHub ${r.status}: ${(await r.text().catch(() => "")).slice(0, 140)}`);
  return r.status === 204 ? (undefined as T) : r.json();
}
const blobB64 = (b: Blob) => new Promise<string>((res, rej) => { const f = new FileReader(); f.onload = () => res(String(f.result).split(",")[1]); f.onerror = rej; f.readAsDataURL(b); });
const textB64 = (s: string) => { const bytes = new TextEncoder().encode(s); let o = ""; for (let i = 0; i < bytes.length; i += 0x8000) o += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(o); };
const b64Text = (b: string) => new TextDecoder().decode(Uint8Array.from(atob(b.replace(/\s/g, "")), (c) => c.charCodeAt(0)));
const b64Blob = (b: string) => new Blob([Uint8Array.from(atob(b.replace(/\s/g, "")), (c) => c.charCodeAt(0))], { type: "image/jpeg" });
/** What goes into the .json file: everything except the picture and the sync bookkeeping. */
const body = (r: Rec) => { const { blob: _b, sha: _s, syncedUpdated: _u, synced: _y, ...rest } = r as Rec & Record<string, unknown>; void _b; void _s; void _u; void _y; return JSON.stringify(rest, null, 2) + "\n"; };

export async function pending(name: StoreName): Promise<number> {
  if (!getConfig()) return 0;
  const all = await table(name).list();
  return all.filter((r) => !r.sha && !r.synced ? true : r.updated !== (r.syncedUpdated ?? r.updated)).length + tombs(name).length;
}
export interface CollReport { sent: number; received: number; removed: number; copies: number }
export async function syncCollection(name: StoreName): Promise<CollReport> {
  const c = getConfig(); const rep: CollReport = { sent: 0, received: 0, removed: 0, copies: 0 };
  if (!c) return rep;
  const t = table<Rec & { name?: string }>(name); const dir = FOLDER[name]; const q = `?ref=${encodeURIComponent(c.branch)}`;
  let remote: { name: string; sha: string }[] = [];
  try { remote = await api(c, `/contents/${dir}${q}`); } catch (e) { if (!(e instanceof NotFound)) throw e; }
  const rsha = new Map(remote.map((f) => [f.name, f.sha]));
  const put = async (path: string, content: string, sha: string | undefined, msg: string) =>
    (await api<{ content: { sha: string } }>(c, `/contents/${dir}/${path}`, { method: "PUT", body: JSON.stringify({ message: msg, content, branch: c.branch, ...(sha ? { sha } : {}) }) })).content.sha;
  const del = async (path: string, msg: string) => { const sha = rsha.get(path); if (sha) { await api(c, `/contents/${dir}/${path}`, { method: "DELETE", body: JSON.stringify({ message: msg, sha, branch: c.branch }) }); rsha.delete(path); } };
  const upload = async (r: Rec) => {
    if (r.blob) await put(`${r.id}.jpg`, await blobB64(r.blob), rsha.get(`${r.id}.jpg`), `${dir}: picture ${r.id}`);
    r.sha = await put(`${r.id}.json`, textB64(body(r)), rsha.get(`${r.id}.json`), `${dir}: ${r.id}`);
    r.syncedUpdated = r.updated; r.synced = true; await t.put(r); rep.sent++;
  };
  const download = async (id: string): Promise<Rec & { name?: string }> => {
    const j = await api<{ content: string; sha: string }>(c, `/contents/${dir}/${id}.json${q}`);
    const r = JSON.parse(b64Text(j.content)) as Rec & { name?: string };
    r.id = id; r.updated ??= r.created ?? Date.now(); r.sha = j.sha; r.syncedUpdated = r.updated; r.synced = true;
    const js = rsha.get(`${id}.jpg`);
    if (js) r.blob = b64Blob((await api<{ content: string }>(c, `/git/blobs/${js}`)).content);
    return r;
  };
  // deletions made on this device
  const left: string[] = [];
  for (const id of tombs(name)) { try { await del(`${id}.json`, `${dir}: remove ${id}`); await del(`${id}.jpg`, `${dir}: remove ${id}`); rep.removed++; } catch { left.push(id); } }
  setTombs(name, left);
  const tombed = new Set(left);
  const local = await t.list(); const seen = new Set<string>();
  for (const r of local) {
    seen.add(r.id);
    const rs = rsha.get(`${r.id}.json`);
    if (r.synced && !r.sha && rs) { r.sha = rs; r.syncedUpdated = r.updated; } // items synced by release 1 of the Inbox
    const localChanged = !r.sha || r.updated !== r.syncedUpdated;
    if (!rs) {
      if (r.sha && !localChanged) { await t.drop(r.id); rep.removed++; } // removed on the other device
      else await upload(r);
      continue;
    }
    const remoteChanged = rs !== r.sha;
    if (!localChanged && !remoteChanged) continue;
    if (!remoteChanged) { await upload(r); continue; }
    const theirs = (await download(r.id)) as Rec & { name?: string };
    if (!localChanged) { await t.put(theirs); rep.received++; continue; }
    // both changed: keep ours, keep theirs as a copy
    const copy = { ...theirs, id: newId(), sha: undefined, syncedUpdated: undefined, synced: false, name: theirs.name ? `${theirs.name} (other device)` : undefined } as Rec;
    await t.put(copy); await upload(copy); r.sha = rs; await upload(r); rep.copies++;
  }
  for (const [file] of rsha) {
    if (!file.endsWith(".json")) continue;
    const id = file.slice(0, -5);
    if (seen.has(id) || tombed.has(id)) continue;
    await t.put(await download(id)); rep.received++;
  }
  return rep;
}
