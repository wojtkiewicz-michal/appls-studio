// 10 Publish: put work on the website and on Instagram (one or several accounts) from one post.
// Website: one commit to the website repo (same token as the website's /admin portal; it is the same browser storage).
// Instagram: through the board Worker on Cloudflare, which keeps each account's token in its database and never
// sends it back; Studio reaches it with the same Access service token as the Board. Share… hands the pictures to any
// app on the device (the share sheet), for anything else.
import { table, newId, type Rec } from "./db";
import { preparePhoto } from "./inbox";
import { gallery, fullFile, uploadPending, addToGallery, type Artwork } from "./gallery-store";
import * as IG from "./igkit";
import { esc, blobUrl, saver, pickFile, fmtDate, guarded, type ModCtx } from "./modkit";

export interface Post extends Rec {
  title: string; caption: string; media: string[]; fit: "pad" | "crop";
  web: boolean; series: string; newSeries: string; ig: string[];
  history: { at: number; target: string; ok: boolean; url?: string; note?: string; sid?: string }[]; kind?: "feed" | "reel";
  when?: "now" | "later"; at?: number; sound?: string; igAudio?: { id: string; title: string; volume: number; videoVolume: number } | null;
  tpl?: IG.CarouselId; rtpl?: IG.ReelId; ratio?: IG.Ratio; paper?: IG.Paper; seed?: number; hook?: string;
}
export interface Media extends Rec { post: string; name: string; w: number; h: number; art?: string; video?: { key: string; uploaded: boolean; size: number } }
export const posts = table<Post>("posts");
const media = table<Media>("media");

// ---------------------------------------------------------------- connections
interface WebCfg { owner: string; repo: string; branch: string; token: string }
const webCfg = (): WebCfg | null => { try { const c = JSON.parse(localStorage.getItem("portal-v1") || "null"); return c?.token && c.owner && c.repo ? { branch: "main", ...c } : null; } catch { return null; } };
const boardConn = (): { url: string; id: string; secret: string } | null => { try { const c = JSON.parse(localStorage.getItem("studio.board") || "null"); return c?.url && c.id && c.secret ? c : null; } catch { return null; } };
async function gh<T>(c: WebCfg, path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const r = await fetch(`https://api.github.com/repos/${encodeURIComponent(c.owner)}/${encodeURIComponent(c.repo)}${path}`, { method: opts.method || "GET", cache: "no-store",
    headers: { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", Authorization: `Bearer ${c.token}`, ...(opts.body ? { "Content-Type": "application/json" } : {}) }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  if (!r.ok) { const e = new Error(r.status === 401 || r.status === 403 ? "GitHub refused the website token (it needs Contents: read and write on the website repository)." : `GitHub answered ${r.status}.`) as Error & { status?: number }; e.status = r.status; throw e; }
  return r.json() as Promise<T>;
}
async function worker<T>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const c = boardConn(); if (!c) throw new Error("Connect the board first (Settings › Board): Instagram goes through the same Worker.");
  let r: Response;
  try { r = await fetch(c.url.replace(/\/+$/, "") + "/api/" + path, { method: opts.method || "GET", mode: "cors", credentials: "omit", redirect: "manual", cache: "no-store",
    headers: { "CF-Access-Client-Id": c.id, "CF-Access-Client-Secret": c.secret, ...(opts.body ? { "content-type": "application/json" } : {}) }, body: opts.body ? JSON.stringify(opts.body) : undefined }); }
  catch { throw new Error(navigator.onLine ? "Could not reach the Worker. Is the updated worker.js deployed?" : "You are offline."); }
  if (r.type === "opaqueredirect" || r.status === 401 || r.status === 403) throw new Error("Cloudflare Access refused Studio's service token.");
  const j = await r.json().catch(() => ({})) as T & { error?: string };
  if (!r.ok || j.error) throw new Error(j.error || `The Worker answered ${r.status}.`);
  return j;
}
interface Series { id: string; name: string; year?: string; works: { id: string; file: string; thumb: string; w: number; h: number; caption: string; alt: string; video?: string }[]; [k: string]: unknown }
interface Site { site: Record<string, unknown>; series: Series[] }
const b64 = (b: Blob) => new Promise<string>((res, rej) => { const f = new FileReader(); f.onload = () => res(String(f.result).split(",")[1]); f.onerror = rej; f.readAsDataURL(b); });
const utf8 = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\n/g, "")), (c) => c.charCodeAt(0)));
const slug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/ł/g, "l").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "series";
async function readSite(c: WebCfg, ref: string): Promise<Site> { const f = await gh<{ content: string }>(c, `/contents/content/site.json?ref=${encodeURIComponent(ref)}`); return JSON.parse(utf8(f.content)); }

/** One commit: the pictures (2400 px and 800 px) and site.json with the new works added to the series. */
async function toWebsite(p: Post, pics: Media[], log: (m: string) => void): Promise<string> {
  const c = webCfg(); if (!c) throw new Error("Connect the website first (below).");
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const ref = await gh<{ object: { sha: string } }>(c, `/git/ref/heads/${encodeURIComponent(c.branch)}`);
      const head = ref.object.sha, commit = await gh<{ tree: { sha: string } }>(c, `/git/commits/${head}`);
      const site = await readSite(c, head);
      let s = site.series.find((x) => x.id === p.series);
      if (!s) {
        const name = p.newSeries.trim() || p.title.trim() || "New series"; let id = slug(name), k = 2; while (site.series.some((x) => x.id === id)) id = `${slug(name)}-${k++}`;
        s = { id, name, year: String(new Date().getFullYear()), medium: "", sheet: "", edition: "", intro: p.caption.replace(/#\S+/g, "").trim(), published: true, works: [] };
        site.series.push(s);
      }
      const tree: { path: string; mode: string; type: string; sha?: string; content?: string }[] = [];
      let n = 0;
      for (const m of pics) {
        log(`Website: ${m.video ? "video" : "picture"} ${++n} of ${pics.length}…`);
        let vid: Blob | null = null;
        if (m.video) {
          const art = m.art ? await gallery.get(m.art) : undefined; vid = art ? await fullFile(art) : null;
          if (!vid) throw new Error("The video file is not on this device and not in storage yet. Sync on the device that made it.");
          if (vid.size > 50 * 1024 * 1024) throw new Error("That video is over 50 MB, too large for the website. Export a smaller one (1080 px).");
        }
        const big = await preparePhoto(m.blob!, 2400), th = await preparePhoto(m.blob!, 800);
        const id = "w" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), file = `images/${s.id}/${id}.jpg`, thumb = `images/${s.id}/${id}-t.jpg`, video = `images/${s.id}/${id}.mp4`;
        const files: [string, Blob][] = [[file, big.blob], [thumb, th.blob]]; if (vid) files.push([video, vid]);
        for (const [path, blob] of files) {
          const bl = await gh<{ sha: string }>(c, "/git/blobs", { method: "POST", body: { content: await b64(blob), encoding: "base64" } });
          tree.push({ path, mode: "100644", type: "blob", sha: bl.sha });
        }
        s.works.push({ id, file, thumb, w: m.w || big.w, h: m.h || big.h, caption: pics.length === 1 ? p.title : "", alt: p.title || s.name, ...(vid ? { video } : {}) });
      }
      tree.push({ path: "content/site.json", mode: "100644", type: "blob", content: JSON.stringify(site, null, 2) + "\n" });
      log("Website: publishing…");
      const t = await gh<{ sha: string }>(c, "/git/trees", { method: "POST", body: { base_tree: commit.tree.sha, tree } });
      const cm = await gh<{ sha: string }>(c, "/git/commits", { method: "POST", body: { message: `Publish from Studio: ${p.title || s.name}`, tree: t.sha, parents: [head] } });
      await gh(c, `/git/refs/heads/${encodeURIComponent(c.branch)}`, { method: "PATCH", body: { sha: cm.sha } });
      p.series = s.id; p.newSeries = "";
      return `https://${c.owner.toLowerCase()}.github.io/${c.repo}/#/p/${s.id}`;
    } catch (e) { if ((e as { status?: number }).status === 422 && attempt === 0) continue; throw e; }
  }
  throw new Error("The website changed while publishing; try again.");
}

/** Instagram takes H.264 video with AAC sound in MP4; VP9 or Opus (made by some browsers) is refused. */
async function checkVideo(b: Blob) {
  const head = new TextDecoder("latin1").decode(new Uint8Array(await b.slice(0, Math.min(b.size, 4e6)).arrayBuffer()));
  const tail = b.size > 4e6 ? new TextDecoder("latin1").decode(new Uint8Array(await b.slice(-4e6).arrayBuffer())) : "";
  const t = head + tail;
  if (/vp09|av01/.test(t)) throw new Error("This video is VP9 or AV1, which Instagram does not take. Export it again in Chrome or Edge on the PC (H.264).");
  if (/Opus|opus/.test(t)) throw new Error("This video's sound is Opus, which Instagram does not take. Export it again in Chrome or Edge on the PC (AAC sound).");
}
/** The public link Instagram fetches from must answer without the Cloudflare login. */
async function checkPublicLink() {
  const ping = await worker<{ pub?: string }>("ping");
  if (!ping.pub) throw new Error("Deploy the latest board worker.js first (it tells Studio where Instagram fetches from).");
  let ok = false;
  try { const r = await fetch(`${ping.pub}/pub/${"0".repeat(32)}.jpg`, { mode: "cors", credentials: "omit", redirect: "manual", cache: "no-store" }); ok = r.status === 404 && r.headers.get("x-boards-pub") === "1"; } catch { ok = false; }
  if (!ok) throw new Error(`Instagram cannot fetch from ${ping.pub}: it is not set up yet or still behind the Cloudflare login. Set up the “boards-pub” Worker (see the steps in Studio's build notes).`);
}
// Instagram settings with their defaults.
const igSet = (p: Post) => ({ kind: p.kind || "feed", tpl: p.tpl || (p.fit === "crop" ? "bleed" : "plate") as IG.CarouselId, rtpl: p.rtpl || "pan" as IG.ReelId, ratio: p.ratio || "4:5" as IG.Ratio, paper: p.paper || "white" as IG.Paper });
const ymd = (t: number) => { const d = new Date(t); return `${String(d.getFullYear()).slice(2)}/${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}`; };
function factsOf(p: Post, arts: (Artwork | undefined)[], slides: number): IG.Facts {
  const a = arts.find(Boolean), e = a?.edition;
  const v = arts.map((x) => +((x?.title || "").match(/\bv(\d{2,4})\b/i)?.[1] || 0)).reduce((m, n) => Math.max(m, n), 0);
  return { title: p.title || a?.title || "Untitled", project: a?.project || "", year: (a?.date || new Date().toISOString()).slice(0, 4), source: a?.source || "upload", medium: e?.medium || (a?.source === "generative" && a.kind === "svg" ? "Pen plot" : ""), paper: e?.paper || "", sheet: e?.sheet || "", edition: e?.size || 0, ap: e?.ap || 0, tags: (a?.tags || "").split(/[,;]+/).map((t) => t.trim()).filter(Boolean), version: v, count: arts.length, slides };
}
const infoOf = (f: IG.Facts): IG.Info => ({ title: f.title, line: [f.year, f.medium].filter(Boolean).join(", ") });
async function srcsOf(pics: Media[], arts: (Artwork | undefined)[], full: boolean): Promise<IG.Src[]> {
  const out: IG.Src[] = [];
  for (const [i, m] of pics.entries()) {
    const a = arts[i], title = a?.title || m.name.replace(/\.[^.]+$/, "");
    if (m.video) { out.push(await IG.loadSrc(m.blob!, { title, video: true })); continue; }
    const blob = full && a ? await fullFile(a) : m.blob!;
    if (!blob) throw new Error(`The full-size file of “${title}” is not on this device or in storage yet. Sync on the device that made it.`);
    out.push(await IG.loadSrc(blob, { title, svg: a?.kind === "svg" || blob.type === "image/svg+xml" }));
  }
  return out;
}
async function jpegOf(cv: HTMLCanvasElement) {
  for (const q of [0.95, 0.92, 0.88]) { const b = await new Promise<Blob>((res) => cv.toBlob((bb) => res(bb!), "image/jpeg", q)); if (b.size < 8e6) return b64(b); }
  throw new Error("A slide is too detailed for Instagram's 8 MB limit.");
}
/** What goes to Instagram: the slides drawn at 1440 px wide, or a reel recorded to MP4 and stored in the Gallery. */
async function igItems(p: Post, pics: Media[], arts: (Artwork | undefined)[], log: (m: string) => void): Promise<{ items: ({ image: string } | { video: string })[]; kind: "feed" | "reel" }> {
  const S = igSet(p);
  await checkPublicLink();
  const needVideo = async (i: number) => {
    const m = pics[i];
    if (m.video && !m.video.uploaded) { await uploadPending(); const a = m.art ? await gallery.get(m.art) : undefined; if (a) m.video.uploaded = a.file.uploaded; }
    if (!m.video?.uploaded) throw new Error("The video is not in storage yet (it uploads from the device that made it when you Sync).");
    const a = m.art ? await gallery.get(m.art) : undefined; const f = a ? await fullFile(a) : null; if (f) await checkVideo(f);
    return { video: m.video.key };
  };
  if (S.kind === "reel" && S.rtpl === "asis") {
    if (pics.length !== 1 || !pics[0].video) throw new Error("“As exported” posts one video. Pick a single video, or another reel template for pictures.");
    return { items: [await needVideo(0)], kind: "reel" };
  }
  log("Preparing the full-size pictures…");
  const srcs = await srcsOf(pics, arts, true); await IG.fontsReady();
  const f = factsOf(p, arts, 0), info = infoOf(f);
  if (S.kind === "reel") {
    if (!srcs.some((s) => !s.video)) throw new Error("This reel template is made from pictures. For a video, use “As exported”.");
    let sound: Blob | undefined;
    if (p.sound) { const sa = await gallery.get(p.sound); const f = sa ? await fullFile(sa) : null; if (!f) throw new Error("The chosen sound is not on this device or in storage yet. Sync, or choose another."); sound = f; }
    const blob = await IG.recordReel(IG.reel(S.rtpl, srcs, S.paper, info), log, sound);
    const first = arts.find(Boolean);
    const art = await addToGallery({ blob, name: `${(f.title || "studio").replace(/[^\w -]+/g, "").trim() || "studio"} reel.mp4`, project: first?.project || "Unsorted", projectId: first?.projectId, title: `${f.title} reel`, source: "upload", type: "video/mp4" });
    log("Reel saved to the Gallery. Uploading it…"); await uploadPending();
    const fresh = await gallery.get(art.id);
    if (!fresh?.file.uploaded) throw new Error("The reel is saved in the Gallery but could not reach storage. Check Settings › Board, then post it with “As exported”.");
    pics.push({ id: "a:" + art.id, created: art.created, updated: art.updated, post: p.id, name: art.file.name, w: 1080, h: 1920, art: art.id });
    return { items: [{ video: fresh.file.key }], kind: "reel" };
  }
  const R = IG.RATIOS[S.ratio], W = 1440, H = Math.round(W / R);
  const slides = IG.carousel(S.tpl, srcs, S.paper, info, R).slice(0, 10), items: ({ image: string } | { video: string })[] = [];
  for (const [i, sl] of slides.entries()) {
    log(`Drawing slide ${i + 1} of ${slides.length}…`);
    if ("video" in sl) { items.push(await needVideo(sl.video)); continue; }
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H; sl.draw(cv.getContext("2d")!, W, H);
    items.push({ image: await jpegOf(cv) });
  }
  return { items, kind: "feed" };
}
async function toInstagram(p: Post, pics: Media[], arts: (Artwork | undefined)[], account: { id: string; username: string }, log: (m: string) => void, made?: { items: ({ image: string } | { video: string })[]; kind: "feed" | "reel" }): Promise<{ url: string; made: { items: ({ image: string } | { video: string })[]; kind: "feed" | "reel" } }> {
  log(`@${account.username}: preparing…`);
  const m = made || await igItems(p, pics, arts, log);
  const prep = await worker<{ container: string; keys: string[] }>("ig/prepare", { method: "POST", body: { account: account.id, caption: p.caption, items: m.items, kind: m.kind, audio: m.kind === "reel" ? p.igAudio || undefined : undefined } });
  for (let i = 0; i < 100; i++) {
    const st = await worker<{ status: string; detail: string }>(`ig/status?account=${encodeURIComponent(account.id)}&container=${encodeURIComponent(prep.container)}`);
    if (st.status === "FINISHED") break;
    if (st.status === "ERROR" || st.status === "EXPIRED") throw new Error(`Instagram could not take the post (${st.detail || st.status}).`);
    log(`@${account.username}: Instagram is processing…`); await new Promise((r) => setTimeout(r, 3000));
  }
  const done = await worker<{ permalink: string }>("ig/publish", { method: "POST", body: { account: account.id, container: prep.container, keys: prep.keys } });
  return { url: done.permalink, made: m };
}

// ---------------------------------------------------------------- view
export function mountPublish(host: HTMLElement, ctx: ModCtx) {
  let list: Post[] = [], pics: Media[] = [], arts: (Artwork | undefined)[] = [], open: string | null = sessionStorage.getItem("studio.pub.open");
  let slide = 0, prevSrcs: IG.Src[] | null = null, prevKey = "", grid: Blob[] = [];
  let soundArts: Artwork[] = [], sched: { id: string; account: string; kind: string; title: string; caption: string; at: number; status: string; note: string; permalink: string; post: string }[] = [];
  let audioOpen = false, audioRes: { id: string; title: string; artist: string; ms: number; preview: string }[] | null = null, audioErr = "";
  // scheduled posts live in the Worker; posts that went out since are marked published here
  async function loadSched() {
    if (!boardConn()) return;
    try { sched = (await worker<{ posts: typeof sched }>("ig/schedule")).posts || []; } catch { return; }
    for (const r of sched) {
      if (r.status !== "published" && r.status !== "failed") continue;
      const q = list.find((x) => x.id === r.post); const h = q?.history.find((y) => y.sid === r.id); if (!q || !h) continue;
      h.sid = undefined; h.ok = r.status === "published"; h.url = r.permalink || undefined; h.note = r.status === "published" ? "Published on schedule" : r.note; h.at = r.at;
      await posts.save(q); ctx.changed();
    }
    if (!open) draw();
  }
  let series: Series[] | null = null, accounts: { id: string; username: string; expires: number; host?: string }[] | null = null, accErr = "", siteErr = "";
  let picker: "" | "gallery" = "", pickItems: { id: string; label: string; src: string; get: () => Promise<Blob> }[] = [];
  let busy = "", working = false;
  const save = saver<Post>((r) => posts.save(r), ctx.changed);
  const cur = () => list.find((p) => p.id === open);
  async function load() {
    list = (await posts.list()).sort((a, b) => b.updated - a.updated);
    if (open && !cur()) open = null;
    const p = cur(); pics = []; arts = [];
    if (p) {
      const own = new Map((await media.list()).filter((m) => m.post === p.id).map((m) => [m.id, m]));
      for (const id of p.media) {
        if (!id.startsWith("a:")) { const m = own.get(id); if (m) { pics.push(m); arts.push(undefined); } continue; }
        const a = await gallery.get(id.slice(2)); if (!a) continue;
        const isV = a.kind === "video", blob = isV ? a.blob : (await fullFile(a)) || a.blob;
        arts.push(a);
        pics.push({ id, created: a.created, updated: a.updated, post: p.id, name: a.file.name, w: a.file.w || a.w || 1, h: a.file.h || a.h || 1, blob, art: a.id, ...(isV ? { video: { key: a.file.key, uploaded: a.file.uploaded, size: a.file.size } } : {}) });
      }
    }
    const ids = new Set(p?.media.map((m) => m.slice(2)) || []);
    const allArt = await gallery.list();
    grid = allArt.filter((a) => a.blob && !ids.has(a.id)).sort((a, b) => b.created - a.created).slice(0, 5).map((a) => a.blob!);
    soundArts = allArt.filter((a) => a.kind === "sound" || a.kind === "video").sort((a, b) => b.created - a.created);
    draw();
  }
  async function loadTargets() {
    const c = webCfg();
    if (c) { try { const ref = await gh<{ object: { sha: string } }>(c, `/git/ref/heads/${encodeURIComponent(c.branch)}`); series = (await readSite(c, ref.object.sha)).series; siteErr = ""; } catch (e) { siteErr = (e as Error).message; series = null; } }
    if (boardConn()) { try { accounts = (await worker<{ accounts: { id: string; username: string; expires: number; host?: string }[] }>("ig/accounts")).accounts; loadSched(); accErr = ""; } catch (e) { accErr = (e as Error).message; accounts = null; } }
    draw();
  }
  const caption = (p: Post) => { const tags = (p.caption.match(/#[\p{L}\p{N}_]+/gu) || []).length; return `${p.caption.length} / 2200 characters, ${tags} / 5 hashtags${tags > 5 ? " (Instagram refuses more than 5)" : ""}`; };

  let showPub = false, pubAll = false, showConn = false;
  function connections() {
    const c = webCfg();
    const ok = !!c && !!accounts?.length;
    const sum = [c ? `website ${c.repo}` : "website not connected", accounts?.length ? accounts.map((a) => "@" + a.username).join(", ") : boardConn() ? "no Instagram account" : "Instagram needs the board"].join(", ");
    if (ok && !showConn) return `<div class="pub-fold"><button class="btn small" data-x="conn" aria-expanded="false">Connections</button><span class="m muted">${esc(sum)}</span></div>`;
    return `<section class="pn work span12"><div class="head"><span class="c">P.03</span><span class="t">Where it can go</span>${ok ? '<button class="btn small r" data-x="conn" aria-expanded="true">Hide</button>' : ""}</div><div class="body pub-conn">
      <div><div class="m">Website</div>${c ? `<p class="t">${esc(c.owner)}/${esc(c.repo)} · ${series ? `${series.length} series` : siteErr ? `<span class="warn">${esc(siteErr)}</span>` : "checking…"}</p><button class="btn small" data-x="web-off">Disconnect</button>`
        : `<p class="t">Same connection as the website's /admin portal (shared on this device). A fine-grained token for the website repository only, Contents: read and write.</p>
        <form class="grid2" data-x="web-form"><div class="field"><label>Owner</label><input name="owner" value="wojtkiewicz-michal"></div><div class="field"><label>Repository</label><input name="repo" value="website"></div>
        <div class="field wide"><label>Token</label><input name="token" type="password" autocomplete="off"></div><div class="row"><button class="btn primary" type="submit">Save and test</button></div></form>`}</div>
      <div><div class="m">Instagram</div>${!boardConn() ? '<p class="t">Connect the board first (Settings › Board): Instagram posts go through the same Cloudflare Worker, which keeps the account tokens.</p>'
        : accErr ? `<p class="t warn">${esc(accErr)}</p>` : !accounts ? '<p class="t">Checking…</p>'
        : `${accounts.length ? `<div class="pub-acc">${accounts.map((a) => `<div class="row"><span>@${esc(a.username)}</span><span class="m muted">token until ${esc(fmtDate(new Date(a.expires).toISOString().slice(0, 10)))}</span><button class="btn small" data-x="acc-del" data-id="${esc(a.id)}">Remove</button></div>`).join("")}</div>` : '<p class="t">No accounts yet.</p>'}
        <form class="row" data-x="acc-form"><input name="token" type="password" autocomplete="off" placeholder="Paste an account's access token" style="max-width:340px"><button class="btn small primary" type="submit">Add account</button></form>
        <p class="t">Tokens go straight to your Worker and stay there; Studio never stores them. Each account must be a professional (Business or Creator) account.</p>`}</div>
    </div></section>`;
  }
  const draw = guarded(drawNow);
  function drawNow() {
    const p = cur();
    if (!p) {
      const done = (x: Post) => x.history.some((h) => h.ok && !h.sid);
      const when = (x: Post) => x.history[x.history.length - 1]?.at || x.updated || x.created;
      const waiting = (x: Post) => x.history.some((h) => h.sid);
      const drafts = list.filter((x) => !done(x) && !waiting(x)).sort((a, b) => (b.updated || b.created) - (a.updated || a.created));
      const pub = list.filter(done).sort((a, b) => when(b) - when(a));
      const name = (x: Post) => esc(x.title || x.caption.split("\n")[0].slice(0, 60) || "Untitled post");
      const dated = (x: Post, t: number) => `<span class="nm"><span class="m muted pub-d">${ymd(t)}</span>${name(x)}</span>`;
      const n = (x: Post) => `${x.media.length} ${x.media.length === 1 ? "work" : "works"}`;
      const where = (x: Post) => [...new Set(x.history.filter((h) => h.ok).map((h) => h.target === "web" ? "website" : "Instagram"))].join(", ");
      const draftRows = drafts.map((x) => `<div class="pub-row2"><button class="pub-open" data-x="open" data-id="${esc(x.id)}">${dated(x, x.updated || x.created)}<span class="m muted">${n(x)}${x.kind === "reel" ? ", reel" : ""}</span></button><button class="btn small" data-x="del-row" data-id="${esc(x.id)}" aria-label="Delete draft ${name(x)}">Delete</button></div>`).join("");
      const shownPub = pubAll ? pub : pub.slice(0, 8);
      const pubRows = shownPub.map((x) => { const link = [...x.history].reverse().find((h) => h.ok && h.url)?.url; return `<div class="pub-row2 done"><button class="pub-open" data-x="open" data-id="${esc(x.id)}">${dated(x, when(x))}<span class="m muted">${esc(where(x))}</span></button>${link ? `<a class="btn small" href="${esc(link)}" target="_blank" rel="noopener">View</a>` : ""}<button class="btn small" data-x="del-row" data-id="${esc(x.id)}" aria-label="Remove ${name(x)} from the list">Remove</button></div>`; }).join("");
      host.innerHTML = `<section class="pn work span12"><div class="head"><span class="c">P.01</span><span class="t">Posts</span><span class="r m">${drafts.length} ${drafts.length === 1 ? "draft" : "drafts"}</span></div>
        <div class="body"><div class="row"><button class="btn primary" data-x="new">New post</button>${drafts.length > 1 ? '<button class="btn small" data-x="del-drafts">Delete all drafts</button>' : ""}</div>
        ${(() => { const up = sched.filter((r) => r.status === "scheduled" || r.status === "working" || (r.status === "failed" && Date.now() - r.at < 7 * 864e5)).sort((a, b) => a.at - b.at); if (!up.length) return ""; const acc = (id: string) => accounts?.find((a) => a.id === id)?.username || "account"; const when = (t: number) => { const d = new Date(t); return `${ymd(t)} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
          return `<div class="pub-fold"><span class="m">Scheduled for Instagram</span></div><div class="pub-list">${up.map((r) => `<div class="pub-row2"><span class="pub-open" style="cursor:default"><span class="nm"><span class="m muted pub-d">${when(r.at)}</span>${esc(r.title || r.caption.split("\n")[0].slice(0, 60) || "Untitled post")}</span><span class="m muted">@${esc(acc(r.account))}, ${r.kind === "reel" ? "reel" : "post"}${r.status === "working" ? ", going out now" : r.status === "failed" ? `, failed: ${esc(r.note)}` : ""}</span></span>${r.status === "scheduled" ? `<button class="btn small" data-x="sched-del" data-id="${esc(r.id)}">Cancel</button>` : ""}</div>`).join("")}</div>`; })()}
        ${drafts.length ? `<div class="pub-list">${draftRows}</div>` : '<p class="t muted" style="margin:4px 0 0">No drafts. Select works in Artworks and choose Publish, or start a new post.</p>'}
        ${pub.length ? `<div class="pub-fold"><button class="btn small" data-x="pubfold" aria-expanded="${showPub}">${showPub ? "Hide published" : `Published (${pub.length})`}</button></div>
        ${showPub ? `<div class="pub-list">${pubRows}</div>${pub.length > 8 ? `<div class="row"><button class="btn small" data-x="puball">${pubAll ? "Show the latest 8" : `Show all ${pub.length}`}</button><button class="btn small" data-x="pubclear">Remove published older than 30 days</button></div>` : ""}<p class="t muted" style="margin:6px 0 0">Removing a post here only clears it from Studio; what is on Instagram and the website stays.</p>` : ""}` : ""}
        </div></section>${connections()}`;
      return;
    }
    const canShare = !!navigator.canShare;
    host.innerHTML = `<section class="pn work span12"><div class="head"><span class="c">P.02</span><span class="t">${esc(p.title || "New post")}</span><span class="r m">${p.history.some((h) => h.ok && !h.sid) ? "Published" : p.history.some((h) => h.sid) ? "Scheduled" : "Draft"}</span></div>
      <div class="body"><div class="row"><button class="btn" data-x="back">← All posts</button><button class="btn danger" data-x="del">Delete post</button></div>
      <div class="m muted">Pictures (up to 10; Instagram shows them in this order)</div>
      <div class="pub-pics">${pics.map((m, i) => `<div class="pub-pic"><img src="${blobUrl(m.blob)}" alt=""><div class="row"><button class="btn small" data-x="left" data-i="${i}" aria-label="Move left" ${i ? "" : "disabled"}>←</button><button class="btn small" data-x="right" data-i="${i}" aria-label="Move right" ${i < pics.length - 1 ? "" : "disabled"}>→</button><button class="btn small" data-x="rm" data-i="${i}" aria-label="Remove">×</button></div><span class="m muted">${m.w}×${m.h}${m.video ? " · video" : (m.w / m.h < 0.8 || m.w / m.h > 1.91) ? " · outside Instagram's shape" : ""}</span></div>`).join("")}</div>
      <div class="row"><button class="btn" data-x="add-files">Add files</button><button class="btn" data-x="pick" data-v="gallery">From Gallery</button></div>
      ${picker ? `<div class="pub-picker"><div class="row"><span class="m">Gallery</span><button class="btn small" data-x="pick-close">Close</button></div><div class="pick-grid">${pickItems.length ? pickItems.map((it) => `<button data-x="pick-add" data-id="${esc(it.id)}">${it.src ? `<img src="${esc(it.src)}" alt="">` : ""}<span class="m">${esc(it.label)}</span></button>`).join("") : '<p class="empty">Nothing with a picture here.</p>'}</div></div>` : ""}
      <div class="grid2">
        <div class="field wide"><label>Title (website caption and series name)</label><input data-f="title" value="${esc(p.title)}"></div>
        <div class="field wide"><label>Caption (Instagram; also the intro of a new website series)</label><textarea data-f="caption" rows="6">${esc(p.caption)}</textarea><span class="m muted" data-count>${caption(p)}</span></div>
      </div>
      <div class="pub-targets">
        <div class="pub-t"><label class="pl-pen"><input type="checkbox" data-t="web" ${p.web ? "checked" : ""} ${webCfg() ? "" : "disabled"}> Website</label>
          ${webCfg() ? `<select data-f="series" aria-label="Series">${(series || []).map((s) => `<option value="${esc(s.id)}" ${p.series === s.id ? "selected" : ""}>${esc(s.name)} (${s.works.length})</option>`).join("")}<option value="" ${!p.series || !(series || []).some((s) => s.id === p.series) ? "selected" : ""}>New series…</option></select>${!p.series || !(series || []).some((s) => s.id === p.series) ? `<input data-f="newSeries" value="${esc(p.newSeries)}" placeholder="New series name">` : ""}` : '<span class="m muted">Connect below</span>'}</div>
        <div class="pub-t"><span class="m">Instagram</span>${accounts?.length ? accounts.map((a) => `<label class="pl-pen"><input type="checkbox" data-ig="${esc(a.id)}" ${p.ig.includes(a.id) ? "checked" : ""}> @${esc(a.username)}</label>`).join("") : '<span class="m muted">No accounts connected</span>'}</div>
      </div>
      </div>
      ${igSection(p)}
      <div class="row"><button class="btn primary" data-x="go" ${working || !pics.length ? "disabled" : ""}>${p.when === "later" && p.ig.length ? "Schedule" : "Publish to selected"}</button>${canShare ? `<button class="btn" data-x="share" ${pics.length ? "" : "disabled"}>Share…</button>` : ""}<span class="m" data-busy>${esc(busy)}</span></div>
      ${p.history.length ? `<div class="pub-hist">${p.history.slice().reverse().map((h) => `<div class="row"><span class="m muted">${esc(new Date(h.at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }))}</span><span>${esc(h.target)}</span><span class="m ${h.ok ? "" : "warn"}">${h.sid ? "Scheduled" : h.ok ? "Published" : "Failed"}</span>${h.url ? `<a href="${esc(h.url)}" target="_blank" rel="noopener">Open ↗</a>` : ""}${h.note ? `<span class="m muted">${esc(h.note)}</span>` : ""}</div>`).join("")}</div>` : ""}
      </div></section>${connections()}`;
    paintIg();
  }
  // ------------------------------------------------ Instagram: format, template, preview, words
  function igSection(p: Post) {
    const S = igSet(p), reelOn = S.kind === "reel";
    const list = reelOn ? IG.REEL : IG.CAROUSEL, curT = reelOn ? S.rtpl : S.tpl, note = list.find((t) => t.id === curT)?.note || "";
    const f = factsOf(p, arts, 0), seed = p.seed || 1;
    const hk = pics.length ? IG.hooks(f, S.kind, curT, seed) : [];
    const have = new Set(IG.tagsIn(p.caption).map((t) => t.toLowerCase()));
    const tags = pics.length ? IG.hashtags(f, S.kind, arts.some((a) => a && (a.source === "image" || a.source === "contact-sheet"))) : [];
    const seg = (x: string, cur: string, opts: [string, string][]) => `<div class="sk-seg" role="group">${opts.map(([v, l]) => `<button data-x="${x}" data-v="${v}" aria-pressed="${cur === v}">${esc(l)}</button>`).join("")}</div>`;
    const stage = reelOn
      ? `<div class="ig-phone reel"><canvas data-ig="reel" width="270" height="480" aria-label="Reel preview"></canvas><div class="ig-safe" aria-hidden="true"><span>Instagram's buttons and caption sit here</span></div></div>`
      : `<div class="ig-phone"><div class="ig-bar"><span class="ig-av"></span><span>@${esc(accounts?.find((a) => p.ig.includes(a.id))?.username || "account")}</span></div><canvas data-ig="slide" width="320" height="${Math.round(320 / IG.RATIOS[S.ratio])}" aria-label="Slide preview"></canvas>
          <div class="ig-nav"><button class="btn small" data-x="igslide" data-v="-1" aria-label="Previous slide">←</button><span class="m" data-ig="dots"></span><button class="btn small" data-x="igslide" data-v="1" aria-label="Next slide">→</button></div>
          <p class="ig-cap"><b>${esc(accounts?.find((a) => p.ig.includes(a.id))?.username || "account")}</b> ${esc((p.caption.split("\n")[0] || "").slice(0, 125))}${p.caption.length > 125 || p.caption.includes("\n") ? ' <span class="muted">more</span>' : ""}</p></div>`;
    return `<div class="ig">
      <div class="ig-ctl">
        <div class="ig-row"><span class="m">Post as</span>${seg("igkind", S.kind, [["feed", "Carousel"], ["reel", "Reel"]])}</div>
        <div class="ig-row"><span class="m">Template</span><div class="ig-chips">${list.map((t) => `<button class="ig-chip" data-x="igtpl" data-v="${t.id}" aria-pressed="${curT === t.id}">${esc(t.name)}</button>`).join("")}</div></div>
        <p class="t ig-note">${esc(note)}</p>
        ${reelOn ? `<p class="t ig-note">Reels are 1080 × 1920. Made in your browser in real time, saved to the Gallery, then posted. Instagram adds music only in its app.</p>` : `<div class="ig-row"><span class="m">Shape</span>${seg("igratio", S.ratio, [["4:5", "4:5 tall"], ["1:1", "1:1"], ["1.91:1", "1.91:1 wide"]])}</div>`}
        ${reelOn ? soundBlock(p, S.rtpl) : ""}
        <div class="ig-row"><span class="m">When</span>${seg("igwhen", p.when || "now", [["now", "Post now"], ["later", "Schedule"]])}${p.when === "later" ? `<input type="datetime-local" data-x="igat" value="${esc(localDT(p.at || nextHour()))}" aria-label="Date and time">` : ""}</div>
        ${p.when === "later" ? '<p class="t ig-note">Your board Worker posts it at that time, with Studio closed. The website, if ticked, still gets it now.</p>' : ""}
        <div class="ig-row"><span class="m">Sheet</span>${seg("igpaper", S.paper, [["white", "White"], ["warm", "Warm"], ["black", "Black"]])}</div>
        <div class="ig-words">
          <div class="ig-row"><span class="m">Hook</span><button class="btn small" data-x="shuffle">Other ideas</button></div>
          ${hk.map((h, i) => `<button class="ig-hook" data-x="hook" data-i="${i}">${esc(h)}</button>`).join("") || '<p class="t muted">Add work to get ideas.</p>'}
          <div class="ig-row"><span class="m">Caption</span><button class="btn small" data-x="details" ${pics.length ? "" : "disabled"}>Add title, medium and edition</button></div>
          <div class="ig-row"><span class="m">Hashtags ${have.size} / 5</span></div>
          <div class="ig-chips">${tags.map((t) => `<button class="ig-chip" data-x="tag" data-v="${esc(t)}" aria-pressed="${have.has(t.toLowerCase())}">${esc(t)}</button>`).join("")}</div>
          <p class="t ig-note">Five at most since December 2025. Specific beats popular: two about the work, two about the medium, one local.</p>
        </div>
      </div>
      <div class="ig-prev">
        ${stage}
        <div class="ig-gridwrap"><span class="m muted">Profile grid (cropped to 3:4)</span><div class="ig-grid"><canvas data-ig="cover" width="120" height="160" aria-label="How the post sits on your profile grid"></canvas>${grid.slice(0, 5).map((b) => `<img src="${blobUrl(b)}" alt="">`).join("")}</div></div>
        <p class="t muted" data-ig="msg"></p>
      </div>
    </div>`;
  }
  function soundBlock(p: Post, rtpl: IG.ReelId) {
    const own = rtpl === "asis"
      ? '<div class="ig-row"><span class="m">Sound</span><span class="t">Your video\'s own sound, as exported.</span></div>'
      : `<div class="ig-row"><span class="m">Sound</span><select data-x="igsound" aria-label="Sound for the reel"><option value="">Silent</option>${soundArts.map((a) => `<option value="${esc(a.id)}" ${p.sound === a.id ? "selected" : ""}>${esc(a.title)}${a.kind === "video" ? " (sound of the video)" : ""}</option>`).join("")}</select></div>${soundArts.length ? "" : '<p class="t ig-note">Add a sound file (WAV, MP3, M4A) to the Gallery to use it here.</p>'}`;
    const fb = accounts?.filter((a) => p.ig.includes(a.id) && a.host === "facebook") || [];
    const a = p.igAudio;
    const lib = a
      ? `<div class="ig-row"><span class="m">Instagram sound</span><span class="t">${esc(a.title)}</span><button class="btn small" data-x="igaudio-off">Remove</button></div>
         <div class="ig-row"><span class="m">Its level</span><input type="range" min="0" max="100" step="5" value="${a.volume}" data-x="igvol" aria-label="Instagram sound level"><span class="m">${a.volume}</span></div>
         <div class="ig-row"><span class="m">Your sound</span><input type="range" min="0" max="100" step="5" value="${a.videoVolume}" data-x="igvvol" aria-label="Your sound level"><span class="m">${a.videoVolume}</span></div>`
      : !fb.length ? "" : !audioOpen ? '<div class="ig-row"><span class="m"></span><button class="btn small" data-x="igaudio-open">Add an Instagram sound (optional)</button></div>'
      : `<div class="ig-row"><span class="m">Instagram sound</span><input type="search" data-x="igq" placeholder="ambient piano" aria-label="Search Instagram sounds"><button class="btn small" data-x="igaudio-find">Search</button><button class="btn small" data-x="igaudio-close">Close</button></div>
         ${audioErr ? `<p class="t warn">${esc(audioErr)}</p>` : ""}
         ${audioRes ? (audioRes.length ? `<div class="ig-sounds">${audioRes.map((r, i) => `<div class="ig-snd"><span class="t">${esc(r.title)}${r.artist ? `, ${esc(r.artist)}` : ""}</span>${r.preview ? `<audio controls preload="none" src="${esc(r.preview)}"></audio>` : ""}<button class="btn small" data-x="igaudio-use" data-i="${i}">Use</button></div>`).join("")}</div>` : '<p class="t muted">No sounds found.</p>') : ""}`;
    return own + lib;
  }
  const nextHour = () => { const d = new Date(Date.now() + 3600e3); d.setMinutes(0, 0, 0); return d.getTime(); };
  const localDT = (t: number) => { const d = new Date(t - new Date(t).getTimezoneOffset() * 60e3); return d.toISOString().slice(0, 16); };
  async function paintIg() {
    const p = cur(); if (!p) return;
    const msg = host.querySelector<HTMLElement>('[data-ig="msg"]'); const S = igSet(p);
    if (!pics.length) { if (msg) msg.textContent = "Add work to see the preview."; return; }
    const key = pics.map((m) => m.id).join("|");
    if (key !== prevKey || !prevSrcs) { prevKey = key; try { prevSrcs = await srcsOf(pics, arts, false); } catch (e) { if (msg) msg.textContent = (e as Error).message; return; } await IG.fontsReady(); }
    const srcs = prevSrcs!, f = factsOf(p, arts, 0), info = infoOf(f);
    const cover = host.querySelector<HTMLCanvasElement>('[data-ig="cover"]');
    const crop34 = (src: HTMLCanvasElement) => { if (!cover) return; const x = cover.getContext("2d")!; const r = 3 / 4, sw = Math.min(src.width, src.height * r), sh = sw / r; x.clearRect(0, 0, cover.width, cover.height); x.drawImage(src, (src.width - sw) / 2, (src.height - sh) / 2, sw, sh, 0, 0, cover.width, cover.height); };
    if (S.kind === "reel") {
      const cv = host.querySelector<HTMLCanvasElement>('[data-ig="reel"]'); if (!cv) return;
      if (S.rtpl === "asis") { const x = cv.getContext("2d")!; x.fillStyle = "#111"; x.fillRect(0, 0, cv.width, cv.height); const s = srcs[0]; const k = Math.min(cv.width / s.w, cv.height / s.h); x.drawImage(s.img, (cv.width - s.w * k) / 2, (cv.height - s.h * k) / 2, s.w * k, s.h * k); crop34(cv); if (msg) msg.textContent = pics.length === 1 && pics[0].video ? "Your video goes up untouched." : "As exported needs exactly one video."; return; }
      if (!srcs.some((s) => !s.video)) { if (msg) msg.textContent = "This template is made from pictures."; return; }
      const r = IG.reel(S.rtpl, srcs, S.paper, info), x = cv.getContext("2d")!; const t0 = performance.now(); let first = true;
      const tick = () => { if (!cv.isConnected) return; const t = ((performance.now() - t0) / 1000) % r.dur; r.draw(x, t, cv.width, cv.height); if (first) { first = false; crop34(cv); } requestAnimationFrame(tick); };
      tick(); if (msg) msg.textContent = `${Math.round(r.dur)} seconds, silent.`; return;
    }
    const R = IG.RATIOS[S.ratio], slides = IG.carousel(S.tpl, srcs, S.paper, info, R);
    const n = Math.min(10, slides.length); slide = Math.max(0, Math.min(slide, n - 1));
    const cv = host.querySelector<HTMLCanvasElement>('[data-ig="slide"]'); if (!cv) return;
    const draw1 = (into: HTMLCanvasElement, i: number) => { const sl = slides[i], x = into.getContext("2d")!; if ("video" in sl) { const s = srcs[sl.video]; x.fillStyle = "#111"; x.fillRect(0, 0, into.width, into.height); const k = Math.max(into.width / s.w, into.height / s.h); x.drawImage(s.img, (into.width - s.w * k) / 2, (into.height - s.h * k) / 2, s.w * k, s.h * k); x.fillStyle = "#fff"; x.font = "12px 'IBM Plex Mono', monospace"; x.fillText("video", 10, 20); } else sl.draw(x, into.width, into.height); };
    draw1(cv, slide);
    const off = document.createElement("canvas"); off.width = 320; off.height = Math.round(320 / R); draw1(off, 0); crop34(off);
    const dots = host.querySelector('[data-ig="dots"]'); if (dots) dots.textContent = `${slide + 1} / ${n}`;
    if (msg) msg.textContent = slides.length > 10 ? "Instagram takes 10 slides; the rest are left out." : `${n} slide${n === 1 ? "" : "s"} at 1440 × ${Math.round(1440 / R)}.`;
  }
  async function addBlob(blob: Blob, name: string) {
    const p = cur(); if (!p) return;
    if (pics.length >= 10) { ctx.toast("Ten pictures at most."); return; }
    const r = await preparePhoto(blob, 2400); const t = Date.now();
    const m: Media = { id: newId(), created: t, updated: t, post: p.id, name, w: r.w, h: r.h, blob: r.blob };
    await media.save(m); p.media.push(m.id); await posts.save(p); ctx.changed(); await load();
  }
  const setBusy = (m: string) => { busy = m; const el = host.querySelector("[data-busy]"); if (el) el.textContent = m; };

  host.onclick = async (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLElement>("[data-x]"); if (!b || b.tagName === "FORM") return;
    const x = b.dataset.x, p = cur();
    if (x === "new") { const t = Date.now(); const n: Post = { id: newId(), created: t, updated: t, title: "", caption: "", media: [], fit: "pad", web: !!webCfg(), series: "", newSeries: "", ig: [], history: [] }; await posts.save(n); open = n.id; sessionStorage.setItem("studio.pub.open", n.id); await load(); ctx.changed(); }
    else if (x === "open") { open = b.dataset.id!; sessionStorage.setItem("studio.pub.open", open); picker = ""; await load(); }
    else if (x === "back") { open = null; sessionStorage.removeItem("studio.pub.open"); picker = ""; await load(); }
    else if (x === "conn") { showConn = !showConn; draw(); }
    else if (x === "pubfold") { showPub = !showPub; draw(); }
    else if (x === "puball") { pubAll = !pubAll; draw(); }
    else if (x === "del-row" || x === "del-drafts" || x === "pubclear") {
      const done = (q: Post) => q.history.some((h) => h.ok);
      const cut = Date.now() - 30 * 864e5;
      const gone = x === "del-row" ? list.filter((q) => q.id === b.dataset.id) : x === "del-drafts" ? list.filter((q) => !done(q)) : list.filter((q) => done(q) && (q.history[q.history.length - 1]?.at || 0) < cut);
      if (!gone.length) { ctx.toast("Nothing to remove."); return; }
      const msg = x === "del-drafts" ? `Delete all ${gone.length} drafts on all devices?` : x === "pubclear" ? `Remove ${gone.length} published posts from Studio? They stay on Instagram and the website.` : done(gone[0]) ? "Remove this post from Studio? It stays on Instagram and the website." : "Delete this draft on all devices?";
      if (!confirm(msg)) return;
      for (const q of gone) { for (const id of q.media) if (!id.startsWith("a:")) await media.remove(id); await posts.remove(q.id); }
      await load(); ctx.changed(); ctx.toast(gone.length === 1 ? "Removed." : `${gone.length} removed.`);
    }
    else if (x === "del" && p) { if (!confirm("Delete this post from Studio on all devices? Anything already published stays online.")) return; for (const m of pics) if (!m.art) await media.remove(m.id); await posts.remove(p.id); open = null; await load(); ctx.changed(); }
    else if (x === "add-files") { for (const f of await pickFile("image/*", true)) await addBlob(f, f.name); }
    else if (x === "pick") {
      picker = b.dataset.v as typeof picker;
      pickItems = (await gallery.list()).sort((a, b) => b.created - a.created).filter((a) => a.kind !== "sound" && a.kind !== "other").map((a) => ({ id: a.id, label: `${a.title}${a.kind === "video" ? " ▶" : ""} · ${a.project}`, src: blobUrl(a.blob), get: async () => a.blob! }));
      draw();
    }
    else if (x === "pick-close") { picker = ""; draw(); }
    else if (x === "pick-add" && p) { if (p.media.length >= 10) { ctx.toast("Ten at most."); return; } if (!p.media.includes("a:" + b.dataset.id)) { p.media.push("a:" + b.dataset.id); await posts.save(p); ctx.changed(); await load(); } }
    else if ((x === "left" || x === "right" || x === "rm") && p) {
      const i = +b.dataset.i!;
      if (x === "rm") { if (!pics[i].art) await media.remove(pics[i].id); p.media = p.media.filter((id) => id !== pics[i].id); }
      else { const j = x === "left" ? i - 1 : i + 1; [p.media[i], p.media[j]] = [p.media[j], p.media[i]]; }
      await posts.save(p); ctx.changed(); await load();
    }
    else if (x === "fit" && p) { p.fit = b.dataset.v as Post["fit"]; save(p.id, cur); draw(); }
    else if (x === "igkind" && p) { p.kind = b.dataset.v as Post["kind"]; if (p.kind === "reel" && !p.rtpl) p.rtpl = pics.length === 1 && pics[0].video ? "asis" : "pan"; slide = 0; save(p.id, cur); draw(); }
    else if (x === "igtpl" && p) { if (igSet(p).kind === "reel") p.rtpl = b.dataset.v as IG.ReelId; else p.tpl = b.dataset.v as IG.CarouselId; slide = 0; save(p.id, cur); draw(); }
    else if (x === "igratio" && p) { p.ratio = b.dataset.v as IG.Ratio; save(p.id, cur); draw(); }
    else if (x === "igpaper" && p) { p.paper = b.dataset.v as IG.Paper; save(p.id, cur); draw(); }
    else if (x === "igwhen" && p) { p.when = b.dataset.v as Post["when"]; if (p.when === "later" && !p.at) p.at = nextHour(); save(p.id, cur); draw(); }
    else if (x === "igaudio-open") { audioOpen = true; draw(); }
    else if (x === "igaudio-close") { audioOpen = false; audioRes = null; audioErr = ""; draw(); }
    else if (x === "igaudio-off" && p) { p.igAudio = null; save(p.id, cur); draw(); }
    else if (x === "igaudio-find" && p) {
      const acc = accounts?.find((a) => p.ig.includes(a.id) && a.host === "facebook"); if (!acc) return;
      const q = (host.querySelector('[data-x="igq"]') as HTMLInputElement | null)?.value || "";
      try { audioRes = (await worker<{ audio: NonNullable<typeof audioRes> }>(`ig/audio?account=${encodeURIComponent(acc.id)}&q=${encodeURIComponent(q)}`)).audio; audioErr = ""; } catch (e) { audioErr = (e as Error).message; audioRes = null; }
      draw();
    }
    else if (x === "igaudio-use" && p && audioRes) { const r = audioRes[+b.dataset.i!]; p.igAudio = { id: r.id, title: [r.title, r.artist].filter(Boolean).join(", "), volume: 60, videoVolume: 100 }; audioOpen = false; save(p.id, cur); draw(); }
    else if (x === "sched-del") { if (!confirm("Cancel this scheduled post? Nothing will go out.")) return; try { await worker(`ig/schedule/${b.dataset.id}`, { method: "DELETE" }); for (const q of list) { const h = q.history.findIndex((y) => y.sid === b.dataset.id); if (h >= 0) { q.history.splice(h, 1); await posts.save(q); } } ctx.toast("Cancelled."); } catch (e) { ctx.toast((e as Error).message); } await load(); loadSched(); }
    else if (x === "igslide" && p) { slide += +b.dataset.v!; paintIg(); }
    else if (x === "shuffle" && p) { p.seed = (p.seed || 1) + 1; save(p.id, cur); draw(); }
    else if (x === "hook" && p) {
      const h = b.textContent || ""; let c = p.caption;
      if (p.hook && c.startsWith(p.hook)) c = c.slice(p.hook.length).replace(/^\n+/, "");
      p.caption = c ? `${h}\n\n${c}` : h; p.hook = h; save(p.id, cur); draw();
    }
    else if (x === "details" && p) {
      const d = IG.body(factsOf(p, arts, 0)); if (!d || p.caption.includes(d)) return;
      const tagAt = p.caption.search(/(^|\n)#/); const head = tagAt < 0 ? p.caption : p.caption.slice(0, tagAt), tail = tagAt < 0 ? "" : p.caption.slice(tagAt);
      p.caption = [head.trimEnd(), d, tail.trim()].filter(Boolean).join("\n\n"); save(p.id, cur); draw();
    }
    else if (x === "tag" && p) {
      const t = b.dataset.v!, re = new RegExp(`(^|\\s)${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=\\s|$)`, "iu");
      if (re.test(p.caption)) p.caption = p.caption.replace(re, "$1").replace(/[ \t]{2,}/g, " ").replace(/\s+$/, "");
      else { if (IG.tagsIn(p.caption).length >= 5) { ctx.toast("Instagram takes 5 hashtags at most. Take one off first."); return; } p.caption = /(^|\n)#\S/.test(p.caption) ? `${p.caption.trimEnd()} ${t}` : `${p.caption.trimEnd()}${p.caption.trim() ? "\n\n" : ""}${t}`; }
      save(p.id, cur); draw();
    }
    else if (x === "share" && p) {
      const files: File[] = [];
      for (const [i, m] of pics.entries()) { const a = m.art ? await gallery.get(m.art) : undefined; const f = a ? (await fullFile(a)) || m.blob! : m.blob!; files.push(new File([f], a ? a.file.name : `${(p.title || "studio").replace(/[^\w -]+/g, "") || "studio"} ${i + 1}.jpg`, { type: a ? a.file.type : "image/jpeg" })); }
      try { await navigator.share({ files, text: p.caption, title: p.title }); } catch (e) { if ((e as Error).name !== "AbortError") ctx.toast("This device cannot share these files."); }
    }
    else if (x === "go" && p) {
      const targets = [...(p.web && webCfg() ? ["web"] : []), ...p.ig.filter((id) => accounts?.some((a) => a.id === id))];
      if (!targets.length) { ctx.toast("Pick the website or an Instagram account first."); return; }
      if (p.ig.length && pics.length > 10) { ctx.toast("Instagram takes ten pictures at most."); return; }
      if (p.ig.length && IG.tagsIn(p.caption).length > 5) { ctx.toast("Instagram refuses more than 5 hashtags. Take some off first."); return; }
      working = true; draw();
      let made: Awaited<ReturnType<typeof toInstagram>>["made"] | undefined;
      for (const t of targets) {
        const name = t === "web" ? "Website" : `Instagram @${accounts!.find((a) => a.id === t)!.username}`;
        try {
          let url: string;
          if (t === "web") url = await toWebsite(p, pics, setBusy);
          else if (p.when === "later") {
            const at = p.at || nextHour(); if (at < Date.now() + 60e3) throw new Error("Choose a time at least a minute from now.");
            made = made || await igItems(p, pics, arts, setBusy);
            setBusy(`${name}: handing it to your Worker…`);
            const r = await worker<{ id: string }>("ig/schedule", { method: "POST", body: { account: t, caption: p.caption, items: made.items, kind: made.kind, at, audio: made.kind === "reel" ? p.igAudio || undefined : undefined, post: p.id, title: p.title } });
            p.history.push({ at, target: name, ok: true, sid: r.id, note: `Scheduled for ${new Date(at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}` });
            await posts.save(p); ctx.changed(); continue;
          }
          else { const r = await toInstagram(p, pics, arts, accounts!.find((a) => a.id === t)!, setBusy, made); url = r.url; made = r.made; }
          p.history.push({ at: Date.now(), target: name, ok: true, url, note: t === "web" ? "Live in about a minute" : "" });
          for (const m of pics) if (m.art) { const a = await gallery.get(m.art); if (a) { a.history.push({ at: Date.now(), target: name, ok: true, url }); await gallery.save(a); } }
        }
        catch (e) { p.history.push({ at: Date.now(), target: name, ok: false, note: (e as Error).message }); }
        await posts.save(p); ctx.changed();
      }
      working = false; setBusy("");
      const bad = p.history.slice(-targets.length).filter((h) => !h.ok);
      ctx.toast(bad.length ? `${targets.length - bad.length} of ${targets.length} done. ${bad[0].target}: ${bad[0].note}` : p.when === "later" && p.ig.length ? "Scheduled." : "Published.", 9000);
      loadSched();
      if (p.web) series = null; await load(); if (p.web) loadTargets();
    }
    else if (x === "web-off") { if (confirm("Remove the website token from this device? This also signs out the website's /admin portal here.")) { localStorage.removeItem("portal-v1"); series = null; draw(); } }
    else if (x === "acc-del") { if (!confirm("Remove this Instagram account from your Worker?")) return; try { await worker(`ig/accounts/${encodeURIComponent(b.dataset.id!)}`, { method: "DELETE" }); } catch (e) { ctx.toast((e as Error).message); } loadTargets(); }
  };
  host.onsubmit = async (ev) => {
    ev.preventDefault(); const f = ev.target as HTMLFormElement; const d = new FormData(f);
    if (f.dataset.x === "web-form") {
      const c: WebCfg = { owner: String(d.get("owner")).trim(), repo: String(d.get("repo")).trim(), branch: "main", token: String(d.get("token")).trim() };
      if (!c.token) return;
      try { const r = await gh<{ default_branch: string }>(c, ""); c.branch = r.default_branch || "main"; localStorage.setItem("portal-v1", JSON.stringify({ ...(JSON.parse(localStorage.getItem("portal-v1") || "{}")), ...c })); ctx.toast("Website connected."); loadTargets(); }
      catch (e) { ctx.toast((e as Error).message, 8000); }
    }
    if (f.dataset.x === "acc-form") {
      const token = String(d.get("token")).replace(/[\s"'`]+/g, ""); if (!token) return;
      try { const r = await worker<{ username: string }>("ig/accounts", { method: "POST", body: { token } }); ctx.toast(`@${r.username} connected.`); f.reset(); loadTargets(); }
      catch (e) { ctx.toast((e as Error).message, 9000); }
    }
  };
  const onEdit = (ev: Event) => {
    const t = ev.target as HTMLInputElement; const p = cur(); if (!p) return;
    if (t.dataset.f) {
      (p as unknown as Record<string, string>)[t.dataset.f] = t.value; save(p.id, cur);
      if (t.dataset.f === "caption") host.querySelector("[data-count]")!.textContent = caption(p);
      if (t.dataset.f === "series" && ev.type === "change") draw();
    } else if (t.dataset.t === "web" && ev.type === "change") { p.web = t.checked; save(p.id, cur); }
    else if (t.dataset.x === "igat" && ev.type === "change") { const v = new Date(t.value).getTime(); if (v) { p.at = v; save(p.id, cur); } }
    else if (t.dataset.x === "igsound" && ev.type === "change") { p.sound = t.value || undefined; save(p.id, cur); }
    else if ((t.dataset.x === "igvol" || t.dataset.x === "igvvol") && p.igAudio) { if (t.dataset.x === "igvol") p.igAudio.volume = +t.value; else p.igAudio.videoVolume = +t.value; (t.nextElementSibling as HTMLElement).textContent = t.value; save(p.id, cur); }
    else if (t.dataset.ig && ev.type === "change") { p.ig = t.checked ? [...new Set([...p.ig, t.dataset.ig])] : p.ig.filter((id) => id !== t.dataset.ig); save(p.id, cur); }
  };
  host.oninput = onEdit; host.onchange = onEdit;
  load().then(loadTargets);
}
