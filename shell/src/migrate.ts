// One-off moves when Sketchbook, Inbox and Editions were folded into Board and Gallery (14 Dec 2026).
// Old records stay on the device until you remove them; each move is marked done so it is offered only once.
import { sketches, region, type Sketch } from "./sketch";
import { inbox, type InboxItem } from "./inbox";
import { editions, type Edition } from "./editions";
import { addToGallery, gallery } from "./gallery-store";
import { newId } from "./db";

const conn = (): { url: string; id: string; secret: string } | null => { try { const c = JSON.parse(localStorage.getItem("studio.board") || "null"); return c?.url && c.id && c.secret ? c : null; } catch { return null; } };
async function wapi(path: string, init: RequestInit = {}) {
  const c = conn(); if (!c) throw new Error("Connect the board first (Settings › Board).");
  const r = await fetch(c.url.replace(/\/+$/, "") + "/api/" + path, { ...init, mode: "cors", credentials: "omit", redirect: "manual", headers: { "CF-Access-Client-Id": c.id, "CF-Access-Client-Secret": c.secret, ...(init.headers || {}) } });
  if (!r.ok) throw new Error(`The board answered ${r.status}.`);
  return r;
}
export const done = (k: string) => localStorage.getItem("studio.migrated." + k) === "1";
const mark = (k: string) => localStorage.setItem("studio.migrated." + k, "1");
export async function pendingMoves() {
  const [s, i, e] = await Promise.all([sketches.list(), inbox.list(), editions.list()]);
  return { sketches: done("sketches") ? 0 : s.length, inbox: done("inbox") ? 0 : i.length, editions: done("editions") ? 0 : e.length };
}

type El = { id: string; boardId: string; type: string; x: number; y: number; w: number; h: number; z: number; props: Record<string, unknown>; updatedAt: number; deleted: boolean };
async function pushBoard(name: string, els: El[], boardId: string) {
  const t = Date.now();
  await wapi("push", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ boards: [{ id: boardId, name, thumb: "", createdAt: t, updatedAt: t, deleted: false }], els: [] }) });
  for (let i = 0; i < els.length; i += 200) await wapi("push", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ boards: [], els: els.slice(i, i + 200) }) });
}
const PX = 96 / 25.4; // board units are CSS pixels; sketches are in mm

/** Every sketch becomes a canvas (frame) on a new board "Sketchbook", strokes kept with their pressure. */
export async function sketchesToBoard(): Promise<string> {
  const list: Sketch[] = (await sketches.list()).sort((a, b) => a.created - b.created);
  const boardId = newId(), els: El[] = []; let x = 0, z = 1; const t = Date.now();
  const mk = (type: string, x0: number, y0: number, w: number, h: number, props: Record<string, unknown>, zz = z++): El => ({ id: newId() + Math.random().toString(36).slice(2, 5), boardId, type, x: x0, y: y0, w, h, z: zz, props, updatedAt: t, deleted: false });
  for (const sk of list) {
    const R = region(sk), fw = R.w * PX, fh = R.h * PX;
    els.push(mk("frame", x, 0, fw, fh, { name: sk.name, fill: "paper" }, -1));
    for (const st of sk.strokes) {
      const pts: number[] = [], pr: number[] = [];
      for (let i = 0; i < st.pts.length; i += 3) { pts.push(x + (st.pts[i] - R.x) * PX, (st.pts[i + 1] - R.y) * PX); pr.push(Math.round((st.pts[i + 2] ?? 0.5) * 100) / 100); }
      const sw = Math.max(0.5, (st.size * PX) / 1.6), pad = sw * (st.tool === "marker" ? 4 : 2);
      let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
      for (let i = 0; i < pts.length; i += 2) { x1 = Math.min(x1, pts[i]); x2 = Math.max(x2, pts[i]); y1 = Math.min(y1, pts[i + 1]); y2 = Math.max(y2, pts[i + 1]); }
      x1 -= pad; y1 -= pad; x2 += pad; y2 += pad; const w = Math.max(1, x2 - x1), h = Math.max(1, y2 - y1);
      els.push(mk("stroke", x1, y1, w, h, { pts: pts.map((v, i) => Math.round((i % 2 ? v - y1 : v - x1) * 10) / 10), pr, tool: st.tool, sim: st.sim, color: st.color, sw: Math.round(sw * 10) / 10, bw: w, bh: h }));
    }
    x += fw + 120;
  }
  if (list.length) await pushBoard("Sketchbook", els, boardId);
  mark("sketches");
  return `${list.length} sketch${list.length === 1 ? "" : "es"} moved to the board “Sketchbook”.`;
}

/** Inbox items become a board "Inbox": photos as images, notes as sticky notes, links as link cards. */
export async function inboxToBoard(): Promise<string> {
  const list: InboxItem[] = (await inbox.list()).sort((a, b) => a.created - b.created);
  const boardId = newId(), els: El[] = []; const t = Date.now(); let i = 0;
  for (const it of list) {
    const col = i % 6, row = Math.floor(i / 6), x = col * 360, y = row * 360; i++;
    const id = newId() + Math.random().toString(36).slice(2, 5), base = { id, boardId, z: i, updatedAt: t, deleted: false };
    if (it.kind === "photo" && it.blob) {
      const asset = "a" + newId(), thumb = "t" + newId();
      await wapi("assets/" + asset, { method: "PUT", headers: { "content-type": "image/jpeg" }, body: it.blob });
      await wapi("assets/" + thumb, { method: "PUT", headers: { "content-type": "image/jpeg" }, body: it.blob });
      const nw = it.w || 1200, nh = it.h || 900, k = 320 / Math.max(nw, nh);
      els.push({ ...base, type: "image", x, y, w: nw * k, h: nh * k, props: { asset, thumb, nw, nh, name: "Inbox photo" } });
      if (it.text) els.push({ id: id + "n", boardId, z: i, updatedAt: t, deleted: false, type: "text", x, y: y + nh * k + 8, w: 320, h: 24, props: { text: it.text, size: 16, font: "sans", color: "ink" } });
    } else if (it.kind === "link" && it.url) els.push({ ...base, type: "link", x, y, w: 320, h: 84, props: { url: it.url, title: it.text || it.url.replace(/^https?:\/\//, "").slice(0, 60) } });
    else els.push({ ...base, type: "note", x, y, w: 300, h: 300, props: { text: it.text || "", color: "yellow" } });
  }
  if (list.length) await pushBoard("Inbox", els, boardId);
  mark("inbox");
  return `${list.length} Inbox item${list.length === 1 ? "" : "s"} moved to the board “Inbox”.`;
}

/** Each edition becomes a Gallery artwork with its edition and print records. */
export async function editionsToGallery(): Promise<string> {
  const list: Edition[] = await editions.list(); let n = 0;
  for (const e of list) {
    let blob = e.blob;
    if (!blob) { // no picture: a plain card with the title, so the record still has a face
      const cv = document.createElement("canvas"); cv.width = 800; cv.height = 1000; const x = cv.getContext("2d")!;
      x.fillStyle = "#F1F0EC"; x.fillRect(0, 0, 800, 1000); x.fillStyle = "#1C1C1B"; x.font = "600 44px 'Inter Tight', sans-serif"; x.fillText(e.title || "Untitled", 60, 520);
      blob = await new Promise<Blob>((r) => cv.toBlob((b) => r(b!), "image/jpeg", 0.85));
    }
    const a = await addToGallery({ blob, name: `${(e.title || "edition").replace(/[^\w -]+/g, "")}.jpg`, project: e.source || "Editions", title: e.title || "Untitled", source: "edition", type: "image/jpeg" });
    a.edition = { size: e.editionSize, ap: e.ap, medium: e.medium, sheet: e.size, paper: e.paper, price: e.price, prints: e.prints };
    a.notes = e.notes; if (e.year) a.date = `${e.year}-01-01`; await gallery.save(a); n++;
  }
  mark("editions");
  return `${n} edition${n === 1 ? "" : "s"} moved into the Gallery.`;
}
