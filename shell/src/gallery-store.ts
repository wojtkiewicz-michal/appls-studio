// The Gallery's storage, shared by Studio and the modules (Generative adds its exports here).
// Each artwork: a record with a small JPEG preview (synced with appls-projects like the rest of Studio) and its full
// file, kept on this device and uploaded to R2 through the board Worker, so the other device can fetch it.
import { table, newId, type Rec } from "./db";
import type { Print } from "./editions";

export type ArtKind = "image" | "video" | "svg" | "sound" | "other";
export interface GFile { key: string; name: string; type: string; size: number; w: number; h: number; dur?: number; uploaded: boolean; tooBig?: boolean }
export interface ArtEdition { size: number; ap: number; medium: string; sheet: string; paper: string; price: string; prints: Print[] }
export interface Artwork extends Rec {
  title: string; project: string; projectId?: string; kind: ArtKind; file: GFile; date: string;
  source: "generative" | "image" | "upload" | "board" | "contact-sheet" | "sketch" | "edition";
  variation?: string; tags: string; notes: string; edition?: ArtEdition; w?: number; h?: number;
  history: { at: number; target: string; ok: boolean; url?: string }[];
}
interface FileRec extends Rec { blob?: Blob }
export const gallery = table<Artwork>("gallery");
export const galleryFiles = table<FileRec>("galleryfiles");
export const MAX_UPLOAD = 95 * 1024 * 1024;

export const kindOf = (type: string, name = ""): ArtKind =>
  type === "image/svg+xml" || /\.svg$/i.test(name) ? "svg" : type.startsWith("image/") ? "image" : type.startsWith("video/") ? "video" : type.startsWith("audio/") ? "sound" : "other";

/** A JPEG preview (longest edge 800 px) and the size of the original. */
export async function preview(blob: Blob, kind: ArtKind): Promise<{ thumb?: Blob; w: number; h: number; dur?: number }> {
  const url = URL.createObjectURL(blob);
  try {
    let src: CanvasImageSource, w = 0, h = 0, dur: number | undefined;
    if (kind === "video") {
      const v = document.createElement("video"); v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = url;
      await new Promise<void>((res, rej) => { v.onloadeddata = () => res(); v.onerror = () => rej(new Error("video")); setTimeout(() => res(), 8000); });
      dur = isFinite(v.duration) ? v.duration : undefined;
      v.currentTime = Math.min(1, (dur || 2) / 3);
      await new Promise<void>((res) => { v.onseeked = () => res(); setTimeout(res, 3000); });
      src = v; w = v.videoWidth; h = v.videoHeight;
    } else if (kind === "image" || kind === "svg") {
      const im = new Image(); im.src = url; await im.decode(); src = im; w = im.naturalWidth || 1000; h = im.naturalHeight || 1000;
    } else return { w: 0, h: 0 };
    if (!w || !h) return { w, h, dur };
    const k = Math.min(1, 800 / Math.max(w, h)); const cv = document.createElement("canvas");
    cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(h * k));
    const x = cv.getContext("2d")!; x.fillStyle = "#FFFFFF"; x.fillRect(0, 0, cv.width, cv.height); x.imageSmoothingQuality = "high"; x.drawImage(src, 0, 0, cv.width, cv.height);
    const thumb = await new Promise<Blob | null>((res) => cv.toBlob(res, "image/jpeg", 0.82));
    return { thumb: thumb || undefined, w, h, dur };
  } catch { return { w: 0, h: 0 }; }
  finally { URL.revokeObjectURL(url); }
}

export async function addToGallery(o: { blob: Blob; name: string; project: string; projectId?: string; title?: string; source: Artwork["source"]; variation?: string; type?: string }): Promise<Artwork> {
  const type = o.type || o.blob.type || "application/octet-stream", kind = kindOf(type, o.name);
  const pv = await preview(o.blob, kind); const t = Date.now(), id = newId();
  const art: Artwork = {
    id, created: t, updated: t, title: o.title || o.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " "), project: o.project || "Unsorted", projectId: o.projectId,
    kind, date: new Date().toISOString().slice(0, 10), source: o.source, variation: o.variation, tags: "", notes: "", history: [], w: pv.w, h: pv.h,
    file: { key: "g" + id, name: o.name, type, size: o.blob.size, w: pv.w, h: pv.h, dur: pv.dur, uploaded: false, tooBig: o.blob.size > MAX_UPLOAD }, blob: pv.thumb,
  };
  await galleryFiles.put({ id: art.file.key, created: t, updated: t, blob: o.blob });
  await gallery.save(art);
  return art;
}

// ---------------------------------------------------------------- full files through the board Worker
const conn = (): { url: string; id: string; secret: string } | null => { try { const c = JSON.parse(localStorage.getItem("studio.board") || "null"); return c?.url && c.id && c.secret ? c : null; } catch { return null; } };
const hdr = (c: { id: string; secret: string }) => ({ "CF-Access-Client-Id": c.id, "CF-Access-Client-Secret": c.secret });
export const canUpload = () => !!conn();

/** Upload every Gallery file this device holds that is not in storage yet. */
export async function uploadPending(onProgress?: (m: string) => void): Promise<{ sent: number; failed: number; skipped: number }> {
  const c = conn(); const rep = { sent: 0, failed: 0, skipped: 0 };
  if (!c) return rep;
  const all = (await gallery.list()).filter((a) => !a.file.uploaded && !a.file.tooBig);
  let i = 0;
  for (const a of all) {
    const f = await galleryFiles.get(a.file.key);
    if (!f?.blob) { rep.skipped++; continue; }
    onProgress?.(`Gallery: uploading ${++i} of ${all.length}…`);
    try {
      const r = await fetch(`${c.url.replace(/\/+$/, "")}/api/assets/${a.file.key}`, { method: "PUT", mode: "cors", credentials: "omit", redirect: "manual", headers: { ...hdr(c), "content-type": a.file.type }, body: f.blob });
      if (!r.ok) throw new Error(String(r.status));
      const fresh = (await gallery.get(a.id)) || a; fresh.file.uploaded = true; await gallery.save(fresh); rep.sent++; // re-read: other changes may have landed meanwhile
    } catch { rep.failed++; }
  }
  return rep;
}
/** The full file: from this device, or fetched from storage (and kept here). */
export async function fullFile(a: Artwork): Promise<Blob | null> {
  const f = await galleryFiles.get(a.file.key); if (f?.blob) return f.blob;
  const c = conn(); if (!c || !a.file.uploaded) return null;
  try {
    const r = await fetch(`${c.url.replace(/\/+$/, "")}/api/assets/${a.file.key}`, { mode: "cors", credentials: "omit", redirect: "manual", headers: hdr(c) });
    if (!r.ok) return null; const b = await r.blob(); const t = Date.now();
    await galleryFiles.put({ id: a.file.key, created: t, updated: t, blob: b }); return b;
  } catch { return null; }
}
