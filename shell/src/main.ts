// APPLS Studio shell: home, Inbox, search (⌘K), one sync for everything, settings.
// Modules live in their own folders (generative/, image/) and share this device's storage and the GitHub sync.
import { applyTheme, getTheme, setTheme } from "../../shared/theme";
import "./styles.css";
import { store as genStore } from "../../apps/generative/src/store";
import { fullName as genName } from "../../apps/generative/src/project";
import { getConfig, setConfig, syncAll, pendingCount, testConfig, type SyncConfig } from "../../apps/generative/src/sync";
import { store as imgStore } from "../../apps/image/src/store";
import { tagOf as imgTag } from "../../apps/image/src/project";
import { inbox, preparePhoto, device, newId, type InboxItem } from "./inbox";
import { syncCollection, pending as pendingColl } from "./collections";
import { SYNCED as STORES } from "./db";
import { sketches, newSketch, mountEditor, PAGES, pageLabel, sketchTitle, type Sketch } from "./sketch";
import { library, viewLibrary, blank, type LibItem, type LibKind, type LibTab, type Builtins } from "./library";
import { builtinPalettes, builtinPens, builtinTools } from "./builtins";
import { mountWheel, presetWheel } from "./wheel";
import { mountEditions, editions } from "./editions";
import { mountPlotLog, plots } from "./plotlog";
import { mountPublish, posts } from "./publish";
import { mountGallery } from "./gallery";
import { gallery, uploadPending } from "./gallery-store";
import { pendingMoves, sketchesToBoard, inboxToBoard, editionsToGallery } from "./migrate";

declare const __BUILD__: string;
const VERSION = "1.0 · " + __BUILD__;
const app = document.getElementById("app")!;
applyTheme();

type View = "home" | "inbox" | "settings" | "sketchbook" | "library" | "editions" | "plotlog" | "publish" | "gallery";
const VIEWS: View[] = ["home", "inbox", "settings", "sketchbook", "library", "editions", "plotlog", "publish", "gallery"];
interface Work { module: "generative" | "image" | "sketchbook"; id: string; name: string; updated: number; thumb?: string }
const S = {
  view: (location.hash.replace("#", "") as View) || "home",
  works: [] as Work[], genCount: 0, imgCount: 0, csCount: null as number | null,
  items: [] as InboxItem[], sketches: [] as Sketch[], lib: [] as LibItem[],
  libTab: (localStorage.getItem("studio.libTab") as LibTab) || "palette",
  built: { palettes: builtinPalettes(), pens: [], tools: builtinTools() } as Builtins,
  editing: null as string | null, unmount: null as null | (() => void),
  pending: null as number | null, boardCount: null as number | null, mods: { editions: 0, plots: 0, posts: 0, gallery: 0 }, moves: { sketches: 0, inbox: 0, editions: 0 }, latestArt: null as null | { title: string; project: string; created: number },
  syncing: false,
  storage: "" as string, persisted: false,
};

// ---------------------------------------------------------------- helpers
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const pad = (n: number) => String(n).padStart(2, "0");
const ago = (t: number) => {
  if (!t) return "never";
  const s = (Date.now() - t) / 1000;
  if (s < 60) return "just now"; if (s < 3600) return `${Math.floor(s / 60)} min ago`; if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  const d = new Date(t); return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};
const clock = (t: number) => (t ? new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : "—");
const lastSync = () => Number(localStorage.getItem("appls.lastSync") || 0);
const greeting = () => { const h = new Date().getHours(); return h < 12 ? "Good morning, Michal" : h < 18 ? "Good afternoon, Michal" : "Good evening, Michal"; };
function toast(msg: string, ms = 5000) {
  const t = document.createElement("div"); t.className = "toast"; t.setAttribute("role", "status"); t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), ms);
}
const icon = { search: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="7" cy="7" r="5"/><path d="M11 11l3.5 3.5"/></svg>',
  theme: '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor"/><path d="M8 1.5a6.5 6.5 0 0 1 0 13z" fill="currentColor"/></svg>' };

// ---------------------------------------------------------------- opening modules
function openGenerative(id?: string) {
  if (id) { localStorage.setItem("appls.current", id); localStorage.setItem("appls.mode", "studio"); }
  else localStorage.setItem("appls.mode", "gallery");
  location.href = "./generative/";
}
function openImage(id?: string) {
  if (id) { localStorage.setItem("applsimg.last", id); localStorage.setItem("applsimg.mode", "studio"); }
  else localStorage.setItem("applsimg.mode", "gallery");
  location.href = "./image/";
}
async function countMods() { const [e, p, q, g] = await Promise.all([editions.list(), plots.list(), posts.list(), gallery.list()]); const l = g.sort((a, b) => b.created - a.created)[0]; S.latestArt = l ? { title: l.title, project: l.project, created: l.created } : null; return { editions: e.length, plots: p.length, posts: q.length, gallery: g.length }; }
function updateModCounts(m: { editions: number; plots: number; posts: number; gallery: number }) { S.mods = m; for (const [k, v] of Object.entries(m)) { const el = document.querySelector(`[data-mc="${k}"]`); if (el) el.textContent = String(v); } }
function openContactSheet() { location.href = "./contact-sheet/"; }
function openBoard() { location.href = "./board/"; }
/** Board connection on this device: the Worker's address and the Cloudflare Access service token. */
interface BoardConn { url: string; id: string; secret: string }
const BOARD_URL = "https://boards.wojtkiewicz-michal.workers.dev";
function boardConn(): BoardConn | null { try { const c = JSON.parse(localStorage.getItem("studio.board") || "null"); return c?.url && c?.id && c?.secret ? c : null; } catch { return null; } }
async function testBoard(c: BoardConn): Promise<string> {
  let r: Response;
  try { r = await fetch(c.url.replace(/\/+$/, "") + "/api/ping", { mode: "cors", credentials: "omit", redirect: "manual", cache: "no-store", headers: { "CF-Access-Client-Id": c.id, "CF-Access-Client-Secret": c.secret } }); }
  catch { throw new Error(navigator.onLine ? "Could not get in. Check the Client ID and secret, the Service Auth policy on the board’s Access application, “Bypass OPTIONS requests to origin”, and that the updated worker.js is deployed." : "You are offline."); }
  if (r.type === "opaqueredirect" || r.status === 401 || r.status === 403) throw new Error("Access refused the token. Check the Client ID and Secret, and that the Service Auth policy is on the board's Access application.");
  if (!r.ok) throw new Error(`The Worker answered ${r.status}.`);
  const j = await r.json(); if (!j.db || !j.bucket) throw new Error("Reached the Worker, but its database or image storage is not connected.");
  return `Connected · Worker build ${j.version}`;
}
/** Boards on this device, from the board's own storage (null before the board has been opened here). */
function boardCount(): Promise<number | null> {
  return new Promise((res) => {
    try {
      const r = indexedDB.open("project-boards");
      r.onsuccess = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains("boards")) { db.close(); return res(null); }
        const q = db.transaction("boards").objectStore("boards").getAll();
        q.onsuccess = () => { res((q.result as { deleted?: boolean }[]).filter((b) => !b.deleted).length); db.close(); }; q.onerror = () => { res(null); db.close(); };
      };
      r.onupgradeneeded = () => { r.transaction?.abort(); };
      r.onerror = () => res(null);
    } catch { res(null); }
  });
}
/** Photo count from Contact Sheet's own library on this device (null if it has not been opened here yet). */
function contactSheetCount(): Promise<number | null> {
  return new Promise((res) => {
    try {
      const r = indexedDB.open("contact-sheet");
      r.onsuccess = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains("photos")) { db.close(); return res(null); }
        const c = db.transaction("photos").objectStore("photos").count();
        c.onsuccess = () => { res(c.result); db.close(); }; c.onerror = () => { res(null); db.close(); };
      };
      r.onupgradeneeded = () => { /* not created yet: leave it to Contact Sheet */ r.transaction?.abort(); };
      r.onerror = () => res(null);
    } catch { res(null); }
  });
}
const openWork = (w: Work) => (w.module === "generative" ? openGenerative(w.id) : w.module === "image" ? openImage(w.id) : openSketch(w.id));
const moduleName = { generative: "Generative", image: "Image", sketchbook: "Sketchbook" };
function openSketch(id: string) { location.hash = "#sketch/" + id; }

// ---------------------------------------------------------------- data
async function loadData() {
  const [gen, img, items, sks, lib] = await Promise.all([genStore.list().catch(() => []), imgStore.list().catch(() => []), inbox.list().catch(() => []), sketches.list().catch(() => []), library.list().catch(() => [])]);
  S.genCount = gen.length; S.imgCount = img.length; S.items = items; S.sketches = sks; S.lib = lib; S.csCount = await contactSheetCount(); S.boardCount = await boardCount(); S.mods = await countMods(); S.moves = await pendingMoves().catch(() => S.moves);
  try { localStorage.setItem("studio.palettes", JSON.stringify(allPalettes())); } catch { /* full */ }
  S.built.pens = await builtinPens().catch(() => []);
  S.works = [
    ...gen.map((p) => ({ module: "generative" as const, id: p.id, name: genName(p), updated: p.updated, thumb: p.thumb })),
    ...img.map((p) => ({ module: "image" as const, id: p.id, name: `${imgTag(p)} ${p.name}`, updated: p.updated, thumb: p.thumb })),
    ...(localStorage.getItem("studio.migrated.sketches") === "1" ? [] : sks).map((k) => ({ module: "sketchbook" as const, id: k.id, name: sketchTitle(k), updated: k.updated, thumb: k.thumb })),
  ].sort((a, b) => b.updated - a.updated);
  try {
    const e = await navigator.storage?.estimate?.(); if (e?.usage !== undefined) S.storage = (e.usage / 1048576).toFixed(e.usage > 1048576 * 100 ? 0 : 1) + " MB";
    S.persisted = (await navigator.storage?.persisted?.()) ?? false;
  } catch { /* not available */ }
}
async function loadPending() {
  try { S.pending = getConfig() ? (await pendingCount()) + (await Promise.all(STORES.map((n) => pendingColl(n)))).reduce((a, b) => a + b, 0) : null; } catch { S.pending = null; }
  updateCounters();
}

// ---------------------------------------------------------------- render
const viewName: Record<View, string> = { home: "Home", inbox: "Inbox", settings: "Settings", sketchbook: "Sketchbook", library: "Library", editions: "Editions", plotlog: "Plot log", publish: "Publish", gallery: "Gallery" };
function render(): void {
  if (S.editing) return renderEditor();
  if (S.unmount) { S.unmount(); S.unmount = null; }
  app.innerHTML = `<div class="sheet"><div class="layout">
    <header class="top">
      <button class="search" data-act="palette" aria-label="Search or run a command">${icon.search}<span>Search everything or type a command</span><span class="m" style="margin-left:auto">⌘K</span></button>
      <button class="btn" data-act="theme" aria-label="Switch theme">${icon.theme}<span>${getTheme() === "dark" ? "Light" : "Dark"}</span></button>
      <button class="btn primary" data-act="sync" data-sync>Sync</button>
    </header>
    <aside class="pn rail">
      <button class="brand" data-act="go" data-v="home" ${S.view === "home" ? 'aria-current="page"' : ""} aria-label="APPLS Studio, home"><span class="w">APPLS<br>Studio</span><span class="s m">${S.view === "home" ? "Home" : "← Home"}</span></button>
      <nav aria-label="Modules">
        <button class="item" data-act="open-gen"><span class="n">01</span><span>Generative</span><span class="x">${S.genCount}</span></button>
        <button class="item" data-act="open-img"><span class="n">02</span><span>Image</span><span class="x">${S.imgCount}</span></button>
        <button class="item" data-act="open-cs"><span class="n">03</span><span>Contact Sheet</span><span class="x">${S.csCount ?? "PC"}</span></button>
        <button class="item" data-act="open-board"><span class="n">04</span><span>Board</span><span class="x">${S.boardCount ?? (boardConn() ? "–" : "Set up")}</span></button>
        <button class="item" data-act="go" data-v="gallery" ${S.view === "gallery" ? 'aria-current="page"' : ""}><span class="n">05</span><span>Gallery</span><span class="x" data-mc="gallery">${S.mods.gallery}</span></button>
        <button class="item" data-act="go" data-v="library" ${S.view === "library" ? 'aria-current="page"' : ""}><span class="n">06</span><span>Library</span><span class="x">${S.lib.length}</span></button>
        <button class="item" data-act="go" data-v="plotlog" ${S.view === "plotlog" ? 'aria-current="page"' : ""}><span class="n">07</span><span>Plot log</span><span class="x" data-mc="plots">${S.mods.plots}</span></button>
        <button class="item" data-act="go" data-v="settings" ${S.view === "settings" ? 'aria-current="page"' : ""}><span class="n">99</span><span>Settings</span><span class="x"></span></button>
      </nav>
      <div class="tblock"><div class="cells">
        <div class="cell"><div class="m">Sheet</div><div>${viewName[S.view]}</div></div>
        <div class="cell"><div class="m">Rev</div><div>1.0</div></div>
        <div class="cell"><div class="m">Sync</div><div data-pending-short>—</div></div>
        <div class="cell"><div class="m">Last</div><div>${clock(lastSync())}</div></div>
      </div></div>
    </aside>
    <main class="main" id="main" aria-label="${viewName[S.view]}">${S.view === "inbox" ? viewInbox() : S.view === "settings" ? viewSettings() : S.view === "sketchbook" ? viewSketchbook() : S.view === "library" ? viewLibrary(S.lib, S.libTab, S.built) : S.view === "editions" || S.view === "plotlog" || S.view === "publish" || S.view === "gallery" ? '<div class="mod-host"></div>' : viewHome()}</main>
  </div></div>`;
  updateCounters();
  const mh = app.querySelector<HTMLElement>(".mod-host");
  if (mh) { const mc = { toast, changed: () => { loadPending(); countMods().then(updateModCounts); } }; (S.view === "editions" ? mountEditions : S.view === "plotlog" ? mountPlotLog : S.view === "gallery" ? mountGallery : mountPublish)(mh, mc); }
  const wh = app.querySelector<HTMLElement>(".wheel-host");
  if (wh) mountWheel(wh, { palettes: allPalettes(), toast, save: async (name, colors, rule) => { const t = Date.now(); await library.save({ id: newId(), created: t, updated: t, kind: "palette", name, colors, rule }); S.lib = await library.list(); loadPending(); } });
}
function updateCounters() {
  const n = S.pending;
  const sb = app.querySelector<HTMLButtonElement>("[data-sync]");
  if (sb) { sb.disabled = S.syncing; sb.textContent = S.syncing ? "Syncing…" : !getConfig() ? "Set up sync" : n ? `Sync · ${n}` : "Sync"; }
  const ps = app.querySelector("[data-pending-short]"); if (ps) ps.textContent = !getConfig() ? "Off" : n === null ? "…" : n ? `${n} waiting` : "Up to date";
  const pv = app.querySelector("[data-pending]"); if (pv) pv.textContent = !getConfig() ? "–" : n === null ? "…" : String(n);
}
const head = (c: string, t: string, r = "") => `<div class="head"><span class="c">${c}</span><span class="t">${t}</span>${r ? `<span class="r m">${r}</span>` : ""}</div>`;
function viewHome() {
  const works = S.works.slice(0, 8);
  const cards = works.map((w, i) => `<button class="card" data-act="open-work" data-i="${i}" aria-label="Open ${esc(w.name)}">
      <div class="img">${w.thumb ? `<img src="${esc(w.thumb)}" alt="">` : ""}</div>
      <div class="cap"><span class="no">${pad(i + 1)}</span><div class="tx"><div>${esc(w.name)}</div><div class="m muted" style="font-size:11px;margin-top:2px">${moduleName[w.module]} · ${ago(w.updated)}</div></div></div></button>`).join("");
  const cfg = getConfig();
  return `<section class="pn work span12">${head("B.01", "Continue", greeting())}
      ${cards ? `<div class="cards">${cards}</div>` : `<p class="empty">No projects on this device yet. Start one in Generative or Image, or Sync to bring your work from GitHub.</p>`}
      <div class="row" style="padding:0 16px 20px"><button class="btn small" data-act="open-gen">All Generative projects</button><button class="btn small" data-act="open-img">All Image projects</button><button class="btn small" data-act="open-board">Board</button><button class="btn small" data-act="go" data-v="gallery">Gallery</button></div></section>
    <section class="pn zone span4">${head("C.01", "Gallery")}<div class="body">
      <div class="stat"><span class="v">${S.mods.gallery}</span><span class="u">artworks</span></div><p class="t">${S.latestArt ? `Latest: ${esc(S.latestArt.title)} · ${esc(S.latestArt.project)} · ${ago(S.latestArt.created)}` : "Exports from Generative and Image land here."}</p>
      <button class="link" data-act="go" data-v="gallery">Open Gallery ↗</button></div></section>
    <section class="pn zone span4">${head("C.02", "Sync")}<div class="body">
      <div class="stat"><span class="v" data-pending>…</span><span class="u">changes waiting</span></div>
      <p class="t">${cfg ? `GitHub: ${esc(cfg.repo)}<br>Last sync ${lastSync() ? `${ago(lastSync())}, ${clock(lastSync())}` : "not yet on this device"}` : "Sync is not set up on this device."}</p>
      <button class="link" data-act="${cfg ? "sync" : "go"}" data-v="settings">${cfg ? "Sync now" : "Set up sync"} ↗</button></div></section>
    <section class="pn zone span4">${head("C.03", "This device")}<div class="body">
      <div class="stat"><span class="v">${esc(S.storage.split(" ")[0] || "–")}</span><span class="u">${S.storage ? "MB stored" : "storage"}</span></div>
      <p class="t">${navigator.serviceWorker?.controller ? "Works offline" : "Opens offline after this first visit"} · ${S.persisted ? "storage kept" : "storage may be cleared by the browser; sync to keep a copy"}<br>Version ${esc(VERSION)}</p>
      <button class="link" data-act="go" data-v="settings">Settings ↗</button></div></section>`;
}
function viewInbox() {
  const list = S.items.map((i) => {
    const img = i.kind === "photo" && i.blob ? `<div class="img"><img data-blob="${esc(i.id)}" alt="Photo from ${esc(i.device || "device")}"></div>` : "";
    const body = i.kind === "link" ? `<a href="${esc(i.url)}" target="_blank" rel="noopener">${esc(i.url)}</a>${i.text ? `<p>${esc(i.text)}</p>` : ""}` : i.text ? `<p>${esc(i.text)}</p>` : "";
    const acts = [
      i.kind === "photo" ? `<button class="btn small" data-act="ib-download" data-id="${esc(i.id)}">Download</button>` : "",
      i.kind !== "photo" ? `<button class="btn small" data-act="ib-copy" data-id="${esc(i.id)}">Copy</button>` : "",
      `<button class="btn small" data-act="ib-file" data-id="${esc(i.id)}">File to Library</button>`,
      `<button class="btn small danger" data-act="ib-delete" data-id="${esc(i.id)}">Delete</button>`,
    ].join("");
    return `<div class="note">${img}<div class="tx"><span class="m muted" style="font-size:11px">${i.kind} · ${esc(i.device || "")} · ${ago(i.created)}${i.sha || i.synced ? "" : " · not synced"}</span>${body}</div><div class="act">${acts}</div></div>`;
  }).join("");
  return `<section class="pn work span12">${head("B.01", "Capture", "Photos, links and notes")}
      <div class="body"><div class="grid2">
        <div class="field"><span class="m muted">Photos</span><label class="drop" data-drop for="ib-photo">Drop photos here, or tap to choose or take one.<br><span class="m">Resized to 2400 px on this device</span></label><input id="ib-photo" type="file" accept="image/*" multiple hidden data-photo></div>
        <form class="field" data-form="note"><label for="ib-text">Note or link</label><textarea id="ib-text" name="text" placeholder="An idea, a reference, or paste a link"></textarea><div class="row"><button class="btn" type="submit">Add to Inbox</button></div></form>
      </div></div></section>
    <section class="pn work span12">${head("B.02", "Inbox", `${S.items.length} items · file each one into the Library`)}
      ${list ? `<div class="inbox-list">${list}</div>` : `<p class="empty">The Inbox is empty. Anything captured here on the iPad appears on the PC after a sync, and the other way round.</p>`}</section>`;
}
function viewSketchbook() {
  const cards = S.sketches.map((k, i) => `<div class="card skc"><button class="open" data-act="open-sketch" data-id="${esc(k.id)}" aria-label="Open ${esc(k.name)}">
      <div class="img" style="background:#FFFFFF">${k.thumb ? `<img src="${esc(k.thumb)}" alt="">` : ""}</div>
      <div class="cap"><span class="no">${pad(i + 1)}</span><div class="tx"><div>${esc(sketchTitle(k))}</div><div class="m muted" style="font-size:11px;margin-top:2px">${esc(pageLabel(k))} · ${ago(k.updated)}</div></div></div></button>
      <button class="del" data-act="sk-del" data-id="${esc(k.id)}" aria-label="Delete ${esc(k.name)}" title="Delete">×</button></div>`).join("");
  return `<section class="pn work span12">${head("S.01", "New sketch", "Apple Pencil, mouse or finger")}
      <div class="body"><div class="row">${PAGES.map((p, i) => `<button class="btn ${i === 0 ? "primary" : ""}" data-act="sk-new" data-v="${p.id}">${p.label}</button>`).join("")}</div>
      <p class="t">Strokes are saved in millimetres: export a plottable SVG (one layer per colour), a 300 dpi PNG, or send a sketch into a Generative project as an SVG asset.</p></div></section>
    <section class="pn work span12">${head("S.02", "Sketches", `${S.sketches.length}`)}
      ${cards ? `<div class="cards">${cards}</div>` : `<p class="empty">No sketches yet.</p>`}</section>`;
}
function renderEditor(): void {
  const sk = S.sketches.find((k) => k.id === S.editing);
  if (!sk) { S.editing = null; history.replaceState(null, "", "#sketchbook"); S.view = "sketchbook"; return render(); }
  if (S.unmount) return; // already open
  S.unmount = mountEditor(app, sk, allPalettes(), toast, () => { history.replaceState(null, "", "#sketchbook"); S.editing = null; S.view = "sketchbook"; if (S.unmount) { S.unmount(); S.unmount = null; } refresh(); });
}
function viewSettings() {
  const c = getConfig() || { repo: "wojtkiewicz-michal/appls-projects", branch: "main", token: "" };
  return `<section class="pn work span12">${head("99", "Settings")}
      <div class="body" style="max-width:860px">
        <span class="m">Sync with GitHub</span>
        <p class="t">One connection for everything in Studio: projects, variations, assets and the Inbox. It is the same connection Generative uses, so if Generative already syncs on this device, there is nothing to do here.</p>
        <form class="grid2" data-form="sync">
          <div class="field"><label for="s-repo">Repository</label><input id="s-repo" name="repo" value="${esc(c.repo)}" autocomplete="off"></div>
          <div class="field"><label for="s-branch">Branch</label><input id="s-branch" name="branch" value="${esc(c.branch)}" autocomplete="off"></div>
          <div class="field" style="grid-column:1 / -1"><label for="s-token">Access token${c.token ? " (saved; paste a new one to replace it)" : ""}</label><input id="s-token" name="token" type="password" autocomplete="off" placeholder="${c.token ? "••••••••" : "Fine-grained token: appls-projects only, Contents read and write"}"></div>
          <div class="row" style="grid-column:1 / -1"><button class="btn primary" type="submit">Save and test</button>${getConfig() ? '<button class="btn danger" type="button" data-act="sync-off">Turn off sync on this device</button>' : ""}<span class="m muted" data-test></span></div>
        </form>
        <span class="m" style="margin-top:12px">Board</span>
        <p class="t">Your boards live on your Cloudflare Worker (database and image storage), behind Cloudflare Access. Studio reaches them with an Access service token. Enter it once on each device; it stays in this browser only.</p>
        <form class="grid2" data-form="board">
          <div class="field" style="grid-column:1 / -1"><label for="b-url">Worker address</label><input id="b-url" name="url" value="${esc(boardConn()?.url || BOARD_URL)}" autocomplete="off"></div>
          <div class="field"><label for="b-id">Client ID</label><input id="b-id" name="id" value="${esc(boardConn()?.id || "")}" autocomplete="off" placeholder="ends in .access"></div>
          <div class="field"><label for="b-secret">Client secret${boardConn() ? " (saved; paste a new one to replace it)" : ""}</label><input id="b-secret" name="secret" type="password" autocomplete="off" placeholder="${boardConn() ? "••••••••" : "Shown once when the token is made"}"></div>
          <div class="row" style="grid-column:1 / -1"><button class="btn primary" type="submit">Save and test</button>${boardConn() ? '<button class="btn danger" type="button" data-act="board-off">Remove from this device</button>' : ""}<span class="m muted" data-btest></span></div>
        </form>
        ${S.moves.sketches + S.moves.inbox + S.moves.editions ? `<span class="m" style="margin-top:12px">Moving older modules</span>
        <p class="t">Sketchbook and Inbox are now part of the Board, and Editions part of the Gallery. Move what you have; the old records stay on this device until you clear them.</p>
        <div class="row">${S.moves.sketches ? `<button class="btn" data-act="move" data-v="sketches">Move ${S.moves.sketches} sketch${S.moves.sketches === 1 ? "" : "es"} to a board</button>` : ""}${S.moves.inbox ? `<button class="btn" data-act="move" data-v="inbox">Move ${S.moves.inbox} Inbox item${S.moves.inbox === 1 ? "" : "s"} to a board</button>` : ""}${S.moves.editions ? `<button class="btn" data-act="move" data-v="editions">Move ${S.moves.editions} edition${S.moves.editions === 1 ? "" : "s"} into the Gallery</button>` : ""}</div>` : ""}
        <span class="m" style="margin-top:12px">Appearance</span>
        <div class="row"><button class="btn ${getTheme() === "light" ? "primary" : ""}" data-act="theme-set" data-t="light">Light</button><button class="btn ${getTheme() === "dark" ? "primary" : ""}" data-act="theme-set" data-t="dark">Dark</button><span class="t">Applies to Studio and every module on this device.</span></div>
        <span class="m" style="margin-top:12px">Install</span>
        <p class="t">iPad: open Studio in Safari, Share › Add to Home Screen. PC: the install icon at the right of Chrome's or Edge's address bar. Once installed, Studio and its modules open offline.</p>
        <span class="m" style="margin-top:12px">About</span>
        <p class="t">APPLS Studio ${esc(VERSION)}. Modules: Generative, Image, Contact Sheet (photo library; needs Chrome or Edge on the PC for folder access), Inbox, Sketchbook, Library, Board (your Cloudflare boards), Editions, Plot log and Publish (website and Instagram).</p>
      </div></section>`;
}

/** Your palettes first, then the built-in ones. */
function allPalettes() {
  return [...S.lib.filter((i) => i.kind === "palette").map((i) => ({ name: i.name, colors: i.colors || [] })), ...S.built.palettes.map((p) => ({ name: `${p.name} (${p.source})`, colors: p.colors }))];
}
// ---------------------------------------------------------------- photos in the inbox list
function fillBlobs() {
  app.querySelectorAll<HTMLImageElement>("img[data-libimg]").forEach((im) => {
    const it = S.lib.find((i) => i.id === im.dataset.libimg); if (it?.blob) { const u = URL.createObjectURL(it.blob); im.src = u; im.onload = () => URL.revokeObjectURL(u); }
  });
  app.querySelectorAll<HTMLImageElement>("img[data-blob]").forEach((im) => {
    const it = S.items.find((i) => i.id === im.dataset.blob); if (it?.blob) { const u = URL.createObjectURL(it.blob); im.src = u; im.onload = () => URL.revokeObjectURL(u); }
  });
}
async function addPhotos(files: FileList | File[]) {
  let n = 0; const fails: string[] = [];
  for (const f of [...files]) {
    try { const p = await preparePhoto(f); await inbox.save({ id: newId(), kind: "photo", created: Date.now(), updated: Date.now(), blob: p.blob, w: p.w, h: p.h, device: device() }); n++; }
    catch { fails.push(f.name); }
  }
  await refresh();
  toast(fails.length ? `Could not read ${fails.join(", ")}. Export as JPEG and try again.` : `${n} photo${n === 1 ? "" : "s"} added to the Inbox.`);
}

// ---------------------------------------------------------------- sync
async function syncNow() {
  const c = getConfig();
  if (!c) { go("settings"); return; }
  if (!navigator.onLine) { toast("Offline. Sync when you are back online."); return; }
  S.syncing = true; updateCounters();
  try {
    const r = await syncAll(c);
    const reps: Awaited<ReturnType<typeof syncCollection>>[] = []; for (const n of STORES) reps.push(await syncCollection(n));
    const sum = (k: "sent" | "received" | "copies") => reps.reduce((t, x) => t + x[k], 0);
    const ib = { sent: sum("sent"), received: sum("received"), copies: sum("copies") }, sk = { sent: 0, received: 0, copies: 0 }, lb = sk;
    const gf = await uploadPending((m) => toast(m, 2000));
    if (gf.failed) toast(`${gf.failed} Gallery file(s) could not be uploaded; they stay on this device and are tried again next Sync.`, 8000);
    localStorage.setItem("appls.lastSync", String(Date.now()));
    const parts = [r.sent && `${r.sent} sent`, r.received && `${r.received} updated`, r.added && `${r.added} new`, r.removed && `${r.removed} removed`, ib.sent + sk.sent + lb.sent && `${ib.sent + sk.sent + lb.sent} items sent`, ib.received + sk.received + lb.received && `${ib.received + sk.received + lb.received} items received`].filter(Boolean);
    if (ib.copies + sk.copies + lb.copies) toast(`Changed on both devices: ${ib.copies + sk.copies + lb.copies} item(s) kept twice, marked “(other device)”.`, 8000);
    toast(parts.length ? "Synced: " + parts.join(", ") + "." : "Everything was already up to date.");
    if (r.kept.length) toast(`Both devices changed ${r.kept.length} item(s); both versions were kept as variations.`, 8000);
  } catch (e) {
    toast("Sync failed: " + (e as Error).message + ". Nothing was lost; try again.", 9000);
  } finally {
    S.syncing = false; await refresh(); loadPending();
  }
}

// ---------------------------------------------------------------- command palette
interface Opt { group: string; label: string; hint: string; run: () => void }
function options(): Opt[] {
  const o: Opt[] = [
    { group: "Go to", label: "Home", hint: "Studio", run: () => go("home") },
    { group: "Go to", label: "Generative", hint: `${S.genCount} projects`, run: () => openGenerative() },
    { group: "Go to", label: "Image", hint: `${S.imgCount} projects`, run: () => openImage() },
    { group: "Go to", label: "Board", hint: S.boardCount === null ? "Your boards" : `${S.boardCount} boards`, run: () => openBoard() },
    { group: "Go to", label: "Contact Sheet", hint: S.csCount === null ? "Photo library (PC)" : `${S.csCount} photos`, run: () => openContactSheet() },
    { group: "Go to", label: "Sketchbook", hint: `${S.sketches.length} sketches`, run: () => go("sketchbook") },
    { group: "Go to", label: "Library", hint: `${S.lib.length} items`, run: () => go("library") },
    { group: "Actions", label: "Colour wheel", hint: "Library", run: () => { S.libTab = "wheel"; localStorage.setItem("studio.libTab", "wheel"); go("library"); } },
    { group: "Actions", label: "New sketch, A4 landscape", hint: "Sketchbook", run: () => createSketch("a4l") },
    { group: "Actions", label: "New palette", hint: "Library", run: () => { S.libTab = "palette"; addLib("palette"); } },
    { group: "Go to", label: "Inbox", hint: `${S.items.length} items`, run: () => go("inbox") },
    { group: "Go to", label: "Settings", hint: "Sync, theme, install", run: () => go("settings") },
    { group: "Actions", label: "Sync now", hint: "Projects and Inbox", run: () => syncNow() },
    { group: "Go to", label: "Gallery", hint: `${S.mods.gallery} artworks`, run: () => go("gallery") },
    { group: "Go to", label: "Plot log", hint: `${S.mods.plots} plots`, run: () => go("plotlog") },
    { group: "Actions", label: "Add photos to Inbox", hint: "Inbox", run: () => { go("inbox"); setTimeout(() => (document.getElementById("ib-photo") as HTMLInputElement | null)?.click(), 50); } },
    { group: "Actions", label: "New Generative project", hint: "Opens the project gallery", run: () => openGenerative() },
    { group: "Actions", label: "New Image project", hint: "Opens the project gallery", run: () => openImage() },
    { group: "Actions", label: getTheme() === "dark" ? "Switch to light" : "Switch to dark", hint: "Theme", run: () => toggleTheme() },
  ];
  S.works.forEach((w) => o.push({ group: "Projects", label: w.name, hint: `${moduleName[w.module]} · ${ago(w.updated)}`, run: () => openWork(w) }));
  S.lib.forEach((i) => o.push({ group: "Library", label: i.name || (i.text || "").slice(0, 60), hint: i.kind, run: () => { S.libTab = i.kind; localStorage.setItem("studio.libTab", i.kind); go("library"); } }));
  S.items.filter((i) => i.kind !== "photo").forEach((i) => o.push({ group: "Inbox", label: (i.url || i.text || "").slice(0, 90), hint: ago(i.created), run: () => go("inbox") }));
  return o;
}
function openPalette() {
  if (document.querySelector(".palette-bg")) return;
  const bg = document.createElement("div"); bg.className = "palette-bg";
  bg.innerHTML = `<div class="palette" role="dialog" aria-modal="true" aria-label="Search and commands"><label>${icon.search}<input aria-label="Search" placeholder="Search projects, inbox, actions" autocomplete="off" role="combobox" aria-expanded="true" aria-controls="pal-list"><span class="m muted">Esc</span></label><ul id="pal-list" role="listbox"></ul></div>`;
  document.body.appendChild(bg);
  const input = bg.querySelector("input")!; const ul = bg.querySelector("ul")!;
  const all = options(); let shown: Opt[] = []; let sel = 0;
  const close = () => { bg.remove(); document.removeEventListener("keydown", keys, true); };
  const draw = () => {
    const q = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    shown = all.filter((o) => q.every((w) => (o.label + " " + o.hint + " " + o.group).toLowerCase().includes(w))).slice(0, 60);
    sel = Math.min(sel, Math.max(0, shown.length - 1));
    let g = ""; ul.innerHTML = shown.map((o, i) => { const h = o.group !== g ? `<li class="grp m muted" role="presentation">${esc(o.group)}</li>` : ""; g = o.group; return h + `<li class="opt" role="option" id="opt-${i}" data-i="${i}" aria-selected="${i === sel}"><span>${esc(o.label)}</span><span class="m muted">${esc(o.hint)}</span></li>`; }).join("") || `<li class="grp muted">Nothing matches.</li>`;
    input.setAttribute("aria-activedescendant", `opt-${sel}`);
    ul.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  };
  const keys = (e: KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); sel = Math.min(sel + 1, shown.length - 1); draw(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(sel - 1, 0); draw(); }
    else if (e.key === "Enter") { e.preventDefault(); const o = shown[sel]; close(); o?.run(); }
  };
  document.addEventListener("keydown", keys, true);
  input.addEventListener("input", () => { sel = 0; draw(); });
  ul.addEventListener("click", (e) => { const li = (e.target as HTMLElement).closest<HTMLElement>("li.opt"); if (li) { const o = shown[+li.dataset.i!]; close(); o?.run(); } });
  bg.addEventListener("click", (e) => { if (e.target === bg) close(); });
  draw(); input.focus();
}

// ---------------------------------------------------------------- events
function go(v: View) { S.editing = null; S.view = v; history.replaceState(null, "", v === "home" ? "./" : "#" + v); render(); fillBlobs(); (document.getElementById("main") as HTMLElement | null)?.scrollTo(0, 0); }
function toggleTheme() { setTheme(getTheme() === "dark" ? "light" : "dark"); render(); fillBlobs(); }
async function refresh() { await loadData(); render(); fillBlobs(); }
async function createSketch(page: string) { const k = await newSketch(page, S.sketches.length); await loadData(); openSketch(k.id); }
async function addLib(kind: LibKind) { await library.save(blank(kind)); S.libTab = kind; localStorage.setItem("studio.libTab", kind); S.lib = await library.list(); go("library"); }
const libSaveT = new Map<string, number>();
function libSave(id: string) { clearTimeout(libSaveT.get(id)); libSaveT.set(id, window.setTimeout(async () => { const it = S.lib.find((i) => i.id === id); if (it) { await library.save(it); loadPending(); } }, 500)); }
function routeFromHash() {
  const h = location.hash.replace("#", "");
  if (h.startsWith("sketch/")) { S.editing = h.slice(7); return; }
  S.editing = null;
  if (VIEWS.includes(h as View)) S.view = h as View;
}

app.addEventListener("click", async (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-act]"); if (!b) return;
  const act = b.dataset.act;
  if (act === "go") go(b.dataset.v as View);
  else if (act === "palette") openPalette();
  else if (act === "theme") toggleTheme();
  else if (act === "theme-set") { setTheme(b.dataset.t === "dark" ? "dark" : "light"); render(); }
  else if (act === "sync") syncNow();
  else if (act === "open-gen") openGenerative();
  else if (act === "open-img") openImage();
  else if (act === "open-cs") openContactSheet();
  else if (act === "open-board") { if (boardConn() || S.boardCount) openBoard(); else { go("settings"); setTimeout(() => document.getElementById("b-id")?.scrollIntoView({ block: "center" }), 50); toast("Connect your board first: its address and the Access service token."); } }
  else if (act === "board-off") { if (confirm("Remove the board connection from this device? Nothing on the board is deleted.")) { localStorage.removeItem("studio.board"); render(); } }
  else if (act === "open-work") { const w = S.works[+b.dataset.i!]; if (w) openWork(w); }
  else if (act === "open-sketch") openSketch(b.dataset.id!);
  else if (act === "sk-new") createSketch(b.dataset.v!);
  else if (act === "move") {
    const v = b.dataset.v; (b as HTMLButtonElement).disabled = true; b.textContent = "Moving…";
    try { const m = v === "sketches" ? await sketchesToBoard() : v === "inbox" ? await inboxToBoard() : await editionsToGallery(); toast(m, 8000); S.moves = await pendingMoves(); S.mods = await countMods(); render(); loadPending(); }
    catch (err) { toast((err as Error).message, 9000); render(); }
  }
  else if (act === "sk-del") { const k = S.sketches.find((x) => x.id === b.dataset.id); if (k && confirm(`Delete “${k.name}” on all devices?`)) { await sketches.remove(k.id); await refresh(); loadPending(); toast(`“${k.name}” deleted.`); } }
  else if (act === "lib-bcopy" || act === "lib-bdup") {
    const p = S.built.palettes.find((x) => x.id === b.dataset.id); if (!p) return;
    if (act === "lib-bcopy") { const text = `[${p.colors.map((c) => `'${c}'`).join(", ")}]`; navigator.clipboard?.writeText(text).then(() => toast("Copied: " + text), () => toast(text)); }
    else { const t = Date.now(); await library.save({ id: newId(), created: t, updated: t, kind: "palette", name: `${p.name} (copy)`, colors: [...p.colors] }); S.lib = await library.list(); render(); loadPending(); toast(`“${p.name}” copied to your palettes.`); }
  }
  else if (act === "lib-towheel") {
    const own = S.lib.find((i) => i.id === b.dataset.id); const bp = S.built.palettes.find((x) => x.id === b.dataset.id);
    const name = own?.name ?? bp?.name ?? "Palette"; const cols = own?.colors ?? bp?.colors ?? [];
    presetWheel(name, cols); S.libTab = "wheel"; localStorage.setItem("studio.libTab", "wheel"); render();
  }
  else if (act === "lib-bpen") {
    const p = S.built.pens.find((x) => x.id === b.dataset.id); if (!p) return;
    const t = Date.now(); await library.save({ id: newId(), created: t, updated: t, kind: "pen", name: p.name, color: p.color, width: p.width, brand: "", stock: "ok" }); S.lib = await library.list(); render(); loadPending(); toast(`${p.name} added to your pens.`);
  }
  else if (act === "lib-tab") { S.libTab = b.dataset.v as LibTab; localStorage.setItem("studio.libTab", S.libTab); render(); fillBlobs(); }
  else if (act === "lib-new") addLib(b.dataset.v as LibKind);
  else if (act === "lib-del") { const it = S.lib.find((i) => i.id === b.dataset.id); if (it && confirm(`Delete “${it.name || it.kind}” from the Library on all devices?`)) { await library.remove(it.id); await refresh(); loadPending(); } }
  else if (act === "lib-col-add" || act === "lib-col-del") {
    const it = S.lib.find((i) => i.id === b.dataset.id); if (!it) return;
    it.colors = it.colors || [];
    if (act === "lib-col-add") it.colors.push(it.colors[it.colors.length - 1] || "#1C1C1B"); else it.colors.splice(+b.dataset.n!, 1);
    await library.save(it); render(); loadPending();
  }
  else if (act === "lib-copy") {
    const it = S.lib.find((i) => i.id === b.dataset.id); if (!it) return;
    const text = b.dataset.what === "palette" ? `[${(it.colors || []).map((c) => `'${c}'`).join(", ")}]` : it.code || "";
    try { await navigator.clipboard.writeText(text); toast("Copied."); } catch { toast("Copy is not allowed here; select the text instead."); }
  }
  else if (act === "lib-download") { const it = S.lib.find((i) => i.id === b.dataset.id); if (it?.blob) { const a = document.createElement("a"); a.href = URL.createObjectURL(it.blob); a.download = `${(it.name || "reference").replace(/[^A-Za-z0-9 ._-]+/g, "")}.jpg`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); } }
  else if (act === "ib-file") {
    const it = S.items.find((i) => i.id === b.dataset.id); if (!it) return;
    const t = Date.now(); const base = { id: newId(), created: t, updated: t };
    const rec: LibItem = it.kind === "photo" ? { ...base, kind: "reference", name: it.text || `Photo from ${it.device || "Inbox"}`, blob: it.blob, w: it.w, h: it.h, tags: "" }
      : it.kind === "link" ? { ...base, kind: "reference", name: it.text || it.url || "Link", url: it.url, tags: "" }
      : { ...base, kind: "note", name: (it.text || "Note").slice(0, 60), text: it.text };
    await library.save(rec); await inbox.remove(it.id); await refresh(); loadPending();
    toast(`Filed in the Library under ${rec.kind === "note" ? "Notes" : "References"}.`);
  }
  else if (act === "ib-delete") { if (confirm("Delete this item from the Inbox on all devices?")) { await inbox.remove(b.dataset.id!); await refresh(); loadPending(); } }
  else if (act === "ib-copy") { const it = S.items.find((i) => i.id === b.dataset.id); try { await navigator.clipboard.writeText(it?.url || it?.text || ""); toast("Copied."); } catch { toast("Copy is not allowed here; select the text instead."); } }
  else if (act === "ib-download") {
    const it = S.items.find((i) => i.id === b.dataset.id); if (!it?.blob) return;
    const file = new File([it.blob], `inbox-${new Date(it.created).toISOString().slice(0, 10)}-${it.id}.jpg`, { type: "image/jpeg" });
    if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); } catch { /* cancelled */ } }
    else { const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
  }
  else if (act === "sync-off") { if (confirm("Turn off sync on this device? Nothing is deleted, here or on GitHub.")) { setConfig(null); render(); loadPending(); } }
});
app.addEventListener("change", async (e) => {
  const t = e.target as HTMLInputElement;
  if (t.matches("[data-photo]") && t.files?.length) { addPhotos(t.files); t.value = ""; }
  if (t.matches("[data-libup]") && t.files?.length) {
    for (const f of [...t.files]) { try { const p = await preparePhoto(f); const n = Date.now(); await library.save({ id: newId(), created: n, updated: n, kind: "reference", name: f.name.replace(/\.[^.]+$/, ""), blob: p.blob, w: p.w, h: p.h, tags: "" }); } catch { toast(`Could not read ${f.name}.`); } }
    t.value = ""; await refresh(); loadPending();
  }
  if (t.matches("select[data-lib]")) libField(t);
});
function libField(t: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement) {
  const it = S.lib.find((i) => i.id === t.dataset.lib) as unknown as Record<string, unknown> | undefined; if (!it) return;
  const field = t.dataset.field!;
  if (field.startsWith("colors.")) { (it.colors as string[])[+field.slice(7)] = t.value.toUpperCase(); const h = t.closest(".lib-card")?.querySelector(".hexes"); if (h) h.textContent = (it.colors as string[]).join("  "); }
  else it[field] = field === "width" ? Number(t.value) : t.value;
  libSave(t.dataset.lib!);
}
app.addEventListener("input", (e) => { const t = e.target as HTMLInputElement; if (t.dataset.lib) libField(t); });
app.addEventListener("submit", async (e) => {
  e.preventDefault(); const f = e.target as HTMLFormElement;
  if (f.dataset.form === "lib-link") {
    const url = String(new FormData(f).get("url") || "").trim(); if (!url) return;
    const n = Date.now(); await library.save({ id: newId(), created: n, updated: n, kind: "reference", name: url.replace(/^https?:\/\//, "").slice(0, 60), url, tags: "" }); await refresh(); loadPending();
  }
  if (f.dataset.form === "note") {
    const text = String(new FormData(f).get("text") || "").trim(); if (!text) return;
    const m = text.match(/^(https?:\/\/\S+)\s*([\s\S]*)$/);
    await inbox.save(m ? { id: newId(), kind: "link", created: Date.now(), updated: Date.now(), url: m[1], text: m[2].trim(), device: device() } : { id: newId(), kind: "note", created: Date.now(), updated: Date.now(), text, device: device() });
    await refresh(); loadPending(); toast("Added to the Inbox.");
  }
  if (f.dataset.form === "board") {
    const d = new FormData(f); const old = boardConn(); const out = f.querySelector("[data-btest]")!;
    const c: BoardConn = { url: String(d.get("url") || "").trim().replace(/\/+$/, ""), id: String(d.get("id") || "").trim(), secret: String(d.get("secret") || "").trim() || old?.secret || "" };
    if (!c.url || !c.id || !c.secret) { out.textContent = "The address, Client ID and Client secret are all needed."; return; }
    out.textContent = "Testing…";
    try { out.textContent = await testBoard(c); localStorage.setItem("studio.board", JSON.stringify(c)); toast("Board connected on this device."); }
    catch (err) { out.textContent = (err as Error).message; }
  }
  if (f.dataset.form === "sync") {
    const d = new FormData(f); const old = getConfig();
    const c: SyncConfig = { repo: String(d.get("repo")).trim(), branch: String(d.get("branch")).trim() || "main", token: String(d.get("token")).trim() || old?.token || "" };
    const out = f.querySelector("[data-test]")!;
    if (!c.repo || !c.token) { out.textContent = "Repository and token are both needed."; return; }
    out.textContent = "Testing…";
    try { out.textContent = await testConfig(c); setConfig(c); loadPending(); toast("Sync is set up on this device."); render(); }
    catch (err) { out.textContent = (err as Error).message; }
  }
});
app.addEventListener("dragover", (e) => { const d = (e.target as HTMLElement).closest("[data-drop]"); if (d) { e.preventDefault(); d.classList.add("over"); } });
app.addEventListener("dragleave", (e) => { (e.target as HTMLElement).closest("[data-drop]")?.classList.remove("over"); });
app.addEventListener("drop", (e) => { const d = (e.target as HTMLElement).closest("[data-drop]"); if (d && e.dataTransfer?.files.length) { e.preventDefault(); d.classList.remove("over"); addPhotos(e.dataTransfer.files); } });
document.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openPalette(); }
  else if (e.key === "/" && !S.editing && !(e.target as HTMLElement).closest("input, textarea")) { e.preventDefault(); openPalette(); }
});
window.addEventListener("hashchange", async () => { const was = S.editing; routeFromHash(); if (S.editing && S.editing !== was) { await loadData(); render(); } else if (!S.editing) { render(); fillBlobs(); } });
window.addEventListener("focus", () => { if (S.view === "home" && !S.editing) { refresh(); loadPending(); } });

// ---------------------------------------------------------------- start
(async () => {
  routeFromHash(); if (!VIEWS.includes(S.view)) S.view = "home";
  await loadData(); render(); fillBlobs();
  loadPending();
  try { await navigator.storage?.persist?.(); } catch { /* fine */ }
  if ("serviceWorker" in navigator && import.meta.env.PROD) {
    // the shell's worker, plus each module's, so every part opens offline after this visit
    navigator.serviceWorker.register("./sw.js").catch(() => {});
    navigator.serviceWorker.register("./generative/sw.js", { scope: "./generative/" }).catch(() => {});
    navigator.serviceWorker.register("./image/sw.js", { scope: "./image/" }).catch(() => {});
    navigator.serviceWorker.register("./contact-sheet/sw.js", { scope: "./contact-sheet/" }).catch(() => {});
    navigator.serviceWorker.register("./board/sw.js", { scope: "./board/" }).catch(() => {});
  }
})();
