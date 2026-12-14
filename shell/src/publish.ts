// 10 Publish: put work on the website and on Instagram (one or several accounts) from one post.
// Website: one commit to the website repo (same token as the website's /admin portal; it is the same browser storage).
// Instagram: through the board Worker on Cloudflare, which keeps each account's token in its database and never
// sends it back; Studio reaches it with the same Access service token as the Board. Share… hands the pictures to any
// app on the device (the share sheet), for anything else.
import { table, newId, type Rec } from "./db";
import { preparePhoto } from "./inbox";
import { gallery, fullFile, uploadPending } from "./gallery-store";
import { esc, blobUrl, saver, pickFile, fmtDate, guarded, type ModCtx } from "./modkit";

export interface Post extends Rec {
  title: string; caption: string; media: string[]; fit: "pad" | "crop";
  web: boolean; series: string; newSeries: string; ig: string[];
  history: { at: number; target: string; ok: boolean; url?: string; note?: string }[]; kind?: "feed" | "reel";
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
      return `https://${c.owner.toLowerCase()}.github.io/${c.repo}/#/series/${s.id}`;
    } catch (e) { if ((e as { status?: number }).status === 422 && attempt === 0) continue; throw e; }
  }
  throw new Error("The website changed while publishing; try again.");
}

/** Instagram takes JPEG between 4:5 and 1.91:1; a carousel uses the first picture's shape for all. */
/** Instagram keeps pictures at most 1440 px wide, ratio 4:5 to 1.91:1, as JPEG. Made from the full-resolution file:
 *  stepwise halving before the last resize keeps fine plotter lines from breaking up (moiré), SVG is drawn at size. */
async function igJpeg(src: Blob, isSvg: boolean, r: number, fit: Post["fit"]): Promise<string> {
  const url = URL.createObjectURL(src); const im = new Image(); im.src = url; await im.decode(); URL.revokeObjectURL(url);
  const W = 1440, H = Math.round(1440 / r);
  const iw = im.naturalWidth || 1440, ih = im.naturalHeight || 1440;
  const k = fit === "crop" ? Math.max(W / iw, H / ih) : Math.min(W / iw, H / ih);
  const dw = iw * k, dh = ih * k;
  let source: CanvasImageSource = im, sw = iw, sh = ih;
  if (!isSvg) while (sw / 2 >= dw * 1.5) { // halve until close to the target, then one high-quality resize
    const c = document.createElement("canvas"); c.width = Math.round(sw / 2); c.height = Math.round(sh / 2);
    const cx = c.getContext("2d")!; cx.imageSmoothingQuality = "high"; cx.drawImage(source, 0, 0, c.width, c.height);
    source = c; sw = c.width; sh = c.height;
  }
  const cv = document.createElement("canvas"); cv.width = W; cv.height = H; const x = cv.getContext("2d")!;
  x.fillStyle = "#FFFFFF"; x.fillRect(0, 0, W, H); x.imageSmoothingQuality = "high";
  x.drawImage(source, (W - dw) / 2, (H - dh) / 2, dw, dh);
  for (const q of [0.95, 0.92, 0.88]) { const b = await new Promise<Blob>((res) => cv.toBlob((bb) => res(bb!), "image/jpeg", q)); if (b.size < 8e6) return b64(b); }
  throw new Error("The picture is too detailed for Instagram's 8 MB limit.");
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
async function forInstagram(pics: Media[], fit: Post["fit"]): Promise<({ image: string } | { video: string })[]> {
  const clampR = (r: number) => Math.min(1.91, Math.max(0.8, r));
  const R = clampR(pics[0].w / pics[0].h);
  const out: ({ image: string } | { video: string })[] = [];
  await checkPublicLink();
  if (pics.some((m) => m.video && !m.video.uploaded)) { await uploadPending(); for (const m of pics) if (m.video && m.art) { const a = await gallery.get(m.art); if (a) m.video.uploaded = a.file.uploaded; } }
  for (const m of pics) {
    const a = m.art ? await gallery.get(m.art) : undefined;
    const full = a ? await fullFile(a) : m.blob!;
    if (!full) throw new Error(`The full-size file of “${a?.title}” is not on this device or in storage yet. Sync on the device that made it.`);
    if (m.video) { if (!m.video.uploaded) throw new Error("The video is not in storage yet (it uploads from the device that made it when you Sync)."); await checkVideo(full); out.push({ video: m.video.key }); continue; }
    const r = pics.length > 1 ? R : clampR(m.w / m.h);
    out.push({ image: await igJpeg(full, a?.kind === "svg" || full.type === "image/svg+xml", r, fit) });
  }
  return out;
}
async function toInstagram(p: Post, pics: Media[], account: { id: string; username: string }, log: (m: string) => void): Promise<string> {
  log(`@${account.username}: preparing…`);
  const items = await forInstagram(pics.slice(0, 10), p.fit);
  const prep = await worker<{ container: string; keys: string[] }>("ig/prepare", { method: "POST", body: { account: account.id, caption: p.caption, items, kind: p.kind === "reel" && pics.length === 1 && pics[0].video ? "reel" : "feed" } });
  for (let i = 0; i < 100; i++) {
    const st = await worker<{ status: string; detail: string }>(`ig/status?account=${encodeURIComponent(account.id)}&container=${encodeURIComponent(prep.container)}`);
    if (st.status === "FINISHED") break;
    if (st.status === "ERROR" || st.status === "EXPIRED") throw new Error(`Instagram could not take the pictures (${st.detail || st.status}).`);
    log(`@${account.username}: Instagram is processing…`); await new Promise((r) => setTimeout(r, 3000));
  }
  const done = await worker<{ permalink: string }>("ig/publish", { method: "POST", body: { account: account.id, container: prep.container, keys: prep.keys } });
  return done.permalink;
}

// ---------------------------------------------------------------- view
export function mountPublish(host: HTMLElement, ctx: ModCtx) {
  let list: Post[] = [], pics: Media[] = [], open: string | null = sessionStorage.getItem("studio.pub.open");
  let series: Series[] | null = null, accounts: { id: string; username: string; expires: number }[] | null = null, accErr = "", siteErr = "";
  let picker: "" | "gallery" = "", pickItems: { id: string; label: string; src: string; get: () => Promise<Blob> }[] = [];
  let busy = "", working = false;
  const save = saver<Post>((r) => posts.save(r), ctx.changed);
  const cur = () => list.find((p) => p.id === open);
  async function load() {
    list = (await posts.list()).sort((a, b) => b.updated - a.updated);
    if (open && !cur()) open = null;
    const p = cur(); pics = [];
    if (p) {
      const own = new Map((await media.list()).filter((m) => m.post === p.id).map((m) => [m.id, m]));
      for (const id of p.media) {
        if (!id.startsWith("a:")) { const m = own.get(id); if (m) pics.push(m); continue; }
        const a = await gallery.get(id.slice(2)); if (!a) continue;
        const isV = a.kind === "video", blob = isV ? a.blob : (await fullFile(a)) || a.blob;
        pics.push({ id, created: a.created, updated: a.updated, post: p.id, name: a.file.name, w: a.file.w || a.w || 1, h: a.file.h || a.h || 1, blob, art: a.id, ...(isV ? { video: { key: a.file.key, uploaded: a.file.uploaded, size: a.file.size } } : {}) });
      }
    }
    draw();
  }
  async function loadTargets() {
    const c = webCfg();
    if (c) { try { const ref = await gh<{ object: { sha: string } }>(c, `/git/ref/heads/${encodeURIComponent(c.branch)}`); series = (await readSite(c, ref.object.sha)).series; siteErr = ""; } catch (e) { siteErr = (e as Error).message; series = null; } }
    if (boardConn()) { try { accounts = (await worker<{ accounts: { id: string; username: string; expires: number }[] }>("ig/accounts")).accounts; accErr = ""; } catch (e) { accErr = (e as Error).message; accounts = null; } }
    draw();
  }
  const caption = (p: Post) => { const tags = (p.caption.match(/#[\p{L}\p{N}_]+/gu) || []).length; return `${p.caption.length} / 2200 characters · ${tags} / 30 hashtags`; };

  function connections() {
    const c = webCfg();
    return `<section class="pn work span12"><div class="head"><span class="c">P.03</span><span class="t">Where it can go</span></div><div class="body pub-conn">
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
      host.innerHTML = `<section class="pn work span12"><div class="head"><span class="c">P.01</span><span class="t">Publish</span><span class="r m">${list.length} posts</span></div>
        <div class="body"><div class="row"><button class="btn primary" data-x="new">New post</button></div>
        ${list.length ? `<div class="pub-list">${list.map((x) => { const last = x.history[x.history.length - 1]; return `<button class="pub-row" data-x="open" data-id="${esc(x.id)}"><span class="nm">${esc(x.title || x.caption.slice(0, 60) || "Untitled post")}</span><span class="m muted">${x.media.length} picture${x.media.length === 1 ? "" : "s"}</span><span class="m">${x.history.some((h) => h.ok) ? "Published" : "Draft"}</span><span class="m muted">${last ? esc(new Date(last.at).toLocaleDateString("en-GB")) : ""}</span></button>`; }).join("")}</div>` : '<p class="empty" style="padding:8px 0">No posts yet.</p>'}
        </div></section>${connections()}`;
      return;
    }
    const canShare = !!navigator.canShare;
    host.innerHTML = `<section class="pn work span12"><div class="head"><span class="c">P.02</span><span class="t">${esc(p.title || "New post")}</span><span class="r m">${p.history.some((h) => h.ok) ? "Published" : "Draft"}</span></div>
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
        <div class="pub-t"><span class="m">Instagram</span>${accounts?.length ? accounts.map((a) => `<label class="pl-pen"><input type="checkbox" data-ig="${esc(a.id)}" ${p.ig.includes(a.id) ? "checked" : ""}> @${esc(a.username)}</label>`).join("") : '<span class="m muted">No accounts connected</span>'}
          <div class="sk-seg" role="group" aria-label="Fit"><button data-x="fit" data-v="pad" aria-pressed="${p.fit === "pad"}">Fit on white</button><button data-x="fit" data-v="crop" aria-pressed="${p.fit === "crop"}">Crop</button></div>
          ${pics.some((m) => m.video) ? `<span class="m muted">${pics.length === 1 ? "One video goes up as a Reel, also shown in your feed." : "Videos go into the carousel as they are; Instagram takes MP4 (H.264), 3 s to 15 min."}</span>` : ""}</div>
      </div>
      <div class="row"><button class="btn primary" data-x="go" ${working || !pics.length ? "disabled" : ""}>Publish to selected</button>${canShare ? `<button class="btn" data-x="share" ${pics.length ? "" : "disabled"}>Share…</button>` : ""}<span class="m" data-busy>${esc(busy)}</span></div>
      ${p.history.length ? `<div class="pub-hist">${p.history.slice().reverse().map((h) => `<div class="row"><span class="m muted">${esc(new Date(h.at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }))}</span><span>${esc(h.target)}</span><span class="m ${h.ok ? "" : "warn"}">${h.ok ? "Published" : "Failed"}</span>${h.url ? `<a href="${esc(h.url)}" target="_blank" rel="noopener">Open ↗</a>` : ""}${h.note ? `<span class="m muted">${esc(h.note)}</span>` : ""}</div>`).join("")}</div>` : ""}
      </div></section>${connections()}`;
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
    else if (x === "share" && p) {
      const files: File[] = [];
      for (const [i, m] of pics.entries()) { const a = m.art ? await gallery.get(m.art) : undefined; const f = a ? (await fullFile(a)) || m.blob! : m.blob!; files.push(new File([f], a ? a.file.name : `${(p.title || "studio").replace(/[^\w -]+/g, "") || "studio"} ${i + 1}.jpg`, { type: a ? a.file.type : "image/jpeg" })); }
      try { await navigator.share({ files, text: p.caption, title: p.title }); } catch (e) { if ((e as Error).name !== "AbortError") ctx.toast("This device cannot share these files."); }
    }
    else if (x === "go" && p) {
      const targets = [...(p.web && webCfg() ? ["web"] : []), ...p.ig.filter((id) => accounts?.some((a) => a.id === id))];
      if (!targets.length) { ctx.toast("Pick the website or an Instagram account first."); return; }
      if (p.ig.length && pics.length > 10) { ctx.toast("Instagram takes ten pictures at most."); return; }
      working = true; draw();
      for (const t of targets) {
        const name = t === "web" ? "Website" : `Instagram @${accounts!.find((a) => a.id === t)!.username}`;
        try {
          const url = t === "web" ? await toWebsite(p, pics, setBusy) : await toInstagram(p, pics, accounts!.find((a) => a.id === t)!, setBusy);
          p.history.push({ at: Date.now(), target: name, ok: true, url, note: t === "web" ? "Live in about a minute" : "" });
          for (const m of pics) if (m.art) { const a = await gallery.get(m.art); if (a) { a.history.push({ at: Date.now(), target: name, ok: true, url }); await gallery.save(a); } }
        }
        catch (e) { p.history.push({ at: Date.now(), target: name, ok: false, note: (e as Error).message }); }
        await posts.save(p); ctx.changed();
      }
      working = false; setBusy("");
      const bad = p.history.slice(-targets.length).filter((h) => !h.ok);
      ctx.toast(bad.length ? `${targets.length - bad.length} of ${targets.length} published. ${bad[0].target}: ${bad[0].note}` : "Published.", 9000);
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
    else if (t.dataset.ig && ev.type === "change") { p.ig = t.checked ? [...new Set([...p.ig, t.dataset.ig])] : p.ig.filter((id) => id !== t.dataset.ig); save(p.id, cur); }
  };
  host.oninput = onEdit; host.onchange = onEdit;
  load().then(loadTargets);
}
