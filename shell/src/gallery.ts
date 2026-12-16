// 05 Gallery: every finished artwork in one place (images, SVG plots, videos), grouped and sorted by project.
// Generative adds its exports here; files can also be added by hand. An artwork can be sold as an edition
// (numbered prints, certificates). Select artworks and publish them to the website and Instagram (Posts tab).
import { gallery, galleryFiles, addToGallery, fullFile, uploadPending, canUpload, type Artwork, type ArtEdition } from "./gallery-store";
import { fitPrints, certificate, type Print, type PrintStatus } from "./editions";
import { mountPublish, posts, type Post } from "./publish";
import { newId } from "./db";
import { esc, blobUrl, saver, pickFile, download, csv, fmtDate, guarded, type ModCtx } from "./modkit";

type Sort = "project" | "new" | "old" | "title";
const STATUS: [PrintStatus, string][] = [["available", "Available"], ["reserved", "Reserved"], ["sold", "Sold"], ["gift", "Gift"], ["kept", "Kept"], ["void", "Void"]];
const dur = (s?: number) => (s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}` : "");
const size = (b: number) => (b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.round(b / 1e3)} kB`);

export async function countGallery() { return (await gallery.list()).length; }

export function mountGallery(host: HTMLElement, ctx: ModCtx) {
  let tab: "art" | "posts" = (sessionStorage.getItem("studio.gal.tab") as "art" | "posts") || "art";
  let list: Artwork[] = [], open: string | null = sessionStorage.getItem("studio.gal.open"), sel = new Set<string>(), selecting = false;
  let sort: Sort = (localStorage.getItem("studio.gal.sort") as Sort) || "project", proj = "", kind = "", q = "";
  let fileUrl = "", fileFor = "";
  const save = saver<Artwork>((r) => gallery.save(r), ctx.changed);
  const cur = () => list.find((a) => a.id === open);
  const projects = () => [...new Set(list.map((a) => a.project))].sort((a, b) => b.localeCompare(a));
  async function load() { list = await gallery.list(); if (open && !cur()) open = null; draw(); }

  const card = (a: Artwork) => {
    const ed = a.edition, sold = ed ? ed.prints.filter((p) => p.status === "sold").length : 0;
    const pub = [...new Set(a.history.filter((h) => h.ok).map((h) => (h.target.startsWith("Website") ? "Web" : "IG")))];
    return `<div class="g-card ${sel.has(a.id) ? "sel" : ""}">
      <button class="g-open" data-x="${selecting ? "pick" : "open"}" data-id="${esc(a.id)}" aria-label="${esc(a.title)}">
        <div class="img">${a.blob ? `<img src="${blobUrl(a.blob)}" alt="" loading="lazy">` : `<span class="m muted">${esc(a.kind.toUpperCase())}</span>`}
          ${a.kind === "video" ? `<span class="badge m">▶ ${dur(a.file.dur)}</span>` : a.kind === "svg" ? '<span class="badge m">SVG</span>' : ""}
          ${selecting ? `<span class="tick" aria-hidden="true">${sel.has(a.id) ? "✓" : ""}</span>` : ""}</div>
        <div class="tx"><div class="nm">${esc(a.title)}</div><div class="m muted">${esc(fmtDate(a.date))}${a.variation ? " · " + esc(a.variation) : ""}</div>
        <div class="m">${ed ? `Edition ${sold}/${ed.size} sold` : ""}${pub.length ? `<span class="pubs">${pub.join(" · ")}</span>` : ""}${!a.file.uploaded && !a.file.tooBig ? '<span class="muted"> · this device only</span>' : ""}</div></div></button></div>`;
  };
  function shown() {
    let l = list.filter((a) => (!proj || a.project === proj) && (!kind || a.kind === kind) && (!q || (a.title + " " + a.project + " " + a.tags + " " + a.notes).toLowerCase().includes(q)));
    l = l.sort(sort === "old" ? (a, b) => a.date.localeCompare(b.date) || a.created - b.created : sort === "title" ? (a, b) => a.title.localeCompare(b.title) : (a, b) => b.date.localeCompare(a.date) || b.created - a.created);
    return l;
  }
  function drawList() {
    const l = shown();
    let body: string;
    if (!list.length) body = `<p class="empty" style="padding:8px 0">Nothing here yet. Exports from Generative land here (tick “Add to Studio Gallery” when exporting), or add files.</p>`;
    else if (sort === "project") {
      const groups = new Map<string, Artwork[]>(); for (const a of l) { if (!groups.has(a.project)) groups.set(a.project, []); groups.get(a.project)!.push(a); }
      body = [...groups].sort((a, b) => b[0].localeCompare(a[0])).map(([p, as]) => `<div class="g-proj"><div class="g-ph"><span class="nm">${esc(p)}</span><span class="m muted">${as.length} · latest ${esc(fmtDate(as[0].date))}</span>${selecting ? `<button class="btn small" data-x="pick-proj" data-v="${esc(p)}">Select all</button>` : ""}</div><div class="g-grid">${as.map(card).join("")}</div></div>`).join("") || '<p class="empty">No artworks match.</p>';
    } else body = l.length ? `<div class="g-grid">${l.map(card).join("")}</div>` : '<p class="empty">No artworks match.</p>';
    return `<div class="row g-tools">
        <button class="btn primary" data-x="add">Add files</button>
        <select data-g="proj" aria-label="Project"><option value="">All projects (${projects().length})</option>${projects().map((p) => `<option ${p === proj ? "selected" : ""}>${esc(p)}</option>`).join("")}</select>
        <select data-g="sort" aria-label="Sort">${([["project", "By project"], ["new", "Newest first"], ["old", "Oldest first"], ["title", "By title"]] as [Sort, string][]).map(([v, t]) => `<option value="${v}" ${sort === v ? "selected" : ""}>${t}</option>`).join("")}</select>
        <select data-g="kind" aria-label="Type"><option value="">All types</option>${[["image", "Images"], ["video", "Videos"], ["svg", "SVG plots"]].map(([v, t]) => `<option value="${v}" ${kind === v ? "selected" : ""}>${t}</option>`).join("")}</select>
        <input data-g="q" value="${esc(q)}" placeholder="Search" aria-label="Search" style="max-width:200px">
        <button class="btn" data-x="select">${selecting ? "Done" : "Select"}</button>
        ${selecting ? `<span class="m">${sel.size} selected</span><button class="btn primary" data-x="publish" ${sel.size ? "" : "disabled"}>Publish…</button><button class="btn" data-x="move" ${sel.size ? "" : "disabled"}>Move to project…</button><button class="btn danger" data-x="del-sel" ${sel.size ? "" : "disabled"}>Delete</button>` : ""}
      </div>${body}`;
  }
  function edBlock(a: Artwork) {
    const e = a.edition;
    if (!e) return `<div class="row"><button class="btn" data-x="ed-on">Sell as an edition…</button><span class="m muted">Numbered prints, artist's proofs, buyers and certificates.</span></div>`;
    const sold = e.prints.filter((p) => p.status === "sold").length;
    return `<div class="g-ed"><div class="row"><span class="m">Edition · ${sold} of ${e.size} sold${e.ap ? ` · ${e.ap} AP` : ""}</span><button class="btn small" data-x="ed-csv">Export prints (CSV)</button><button class="btn small danger" data-x="ed-off">Stop selling as an edition</button></div>
      <div class="grid2">${([["Medium", "medium", e.medium], ["Size", "sheet", e.sheet], ["Paper", "paper", e.paper], ["Standard price", "price", e.price]] as [string, string, string][]).map(([l, k, v]) => `<div class="field"><label>${l}</label><input data-e="${k}" value="${esc(v)}"></div>`).join("")}
      <div class="field"><label>Edition size</label><input data-e="size" type="number" value="${e.size}"></div><div class="field"><label>Artist's proofs</label><input data-e="ap" type="number" value="${e.ap}"></div></div>
      <div class="ed-prints"><div class="pr-row head m"><span>Print</span><span>Status</span><span>Buyer</span><span>Date</span><span>Price</span><span></span><span>Notes</span><span></span></div>
      ${e.prints.map((p, i) => `<div class="pr-row" data-i="${i}"><span class="m">${esc(p.n)}</span>
        <select data-p="status">${STATUS.map(([v, l]) => `<option value="${v}" ${p.status === v ? "selected" : ""}>${l}</option>`).join("")}</select>
        <input data-p="buyer" value="${esc(p.buyer)}" placeholder="Name" aria-label="Buyer"><input data-p="date" type="date" value="${esc(p.date)}" aria-label="Date">
        <input data-p="price" value="${esc(p.price)}" placeholder="${esc(e.price)}" aria-label="Price"><span></span><input data-p="notes" value="${esc(p.notes)}" aria-label="Notes">
        <button class="btn small" data-x="cert" data-i="${i}">Certificate</button></div>`).join("")}</div></div>`;
  }
  function drawDetail(a: Artwork) {
    const isVid = a.kind === "video";
    return `<div class="row"><button class="btn" data-x="back">← Gallery</button><button class="btn primary" data-x="publish-one">Publish…</button><button class="btn" data-x="dl">Download</button><button class="btn danger" data-x="del">Delete</button></div>
      <div class="g-detail">
        <div class="g-view">${isVid ? `<video controls playsinline ${fileFor === a.id && fileUrl ? `src="${fileUrl}"` : ""} poster="${blobUrl(a.blob)}"></video>` : `<img src="${fileFor === a.id && fileUrl ? fileUrl : blobUrl(a.blob)}" alt="">`}
          <span class="m muted">${esc(a.file.name)} · ${size(a.file.size)}${a.file.w ? ` · ${a.file.w} × ${a.file.h}` : ""}${a.file.dur ? ` · ${dur(a.file.dur)}` : ""} · ${a.file.tooBig ? "too large to sync (kept on the device that made it)" : a.file.uploaded ? "in storage, on all devices" : canUpload() ? "uploads on next Sync" : "on this device only (connect the board to sync files)"}</span></div>
        <div class="grid2">
          <div class="field wide"><label>Title</label><input data-f="title" value="${esc(a.title)}"></div>
          <div class="field"><label>Project</label><input data-f="project" value="${esc(a.project)}" list="g-projects"></div>
          <div class="field"><label>Date</label><input data-f="date" type="date" value="${esc(a.date)}"></div>
          <div class="field wide"><label>Tags</label><input data-f="tags" value="${esc(a.tags)}" placeholder="e.g. A1, ink, blue"></div>
          <div class="field wide"><label>Notes</label><textarea data-f="notes">${esc(a.notes)}</textarea></div>
          ${a.history.length ? `<div class="field wide"><label>Published</label><div class="pub-hist">${a.history.slice().reverse().map((h) => `<div class="row"><span class="m muted">${esc(new Date(h.at).toLocaleDateString("en-GB"))}</span><span>${esc(h.target)}</span>${h.url ? `<a href="${esc(h.url)}" target="_blank" rel="noopener">Open ↗</a>` : ""}</div>`).join("")}</div></div>` : ""}
        </div></div>
      <datalist id="g-projects">${projects().map((p) => `<option value="${esc(p)}">`).join("")}</datalist>
      ${edBlock(a)}`;
  }
  const drawNow = () => {
    const a = cur();
    host.innerHTML = `<section class="pn work span12"><div class="head"><span class="c">G.01</span><span class="t">Gallery${a && tab === "art" ? " · " + esc(a.title) : ""}</span><span class="r m">${list.length} artworks · ${projects().length} projects</span></div>
      <div class="body"><div class="row"><button class="btn small ${tab === "art" ? "primary" : ""}" data-x="tab" data-v="art">Artworks</button><button class="btn small ${tab === "posts" ? "primary" : ""}" data-x="tab" data-v="posts">Posts</button></div>
      ${tab === "posts" ? "" : a ? drawDetail(a) : drawList()}</div></section>${tab === "posts" ? '<div class="pub-host" style="display:contents"></div>' : ""}`;
    if (tab === "posts") mountPublish(host.querySelector<HTMLElement>(".pub-host")!, ctx);
    if (a && fileFor !== a.id) { fileFor = a.id; if (fileUrl) URL.revokeObjectURL(fileUrl); fileUrl = ""; fullFile(a).then((b) => { if (b && open === a.id) { fileUrl = URL.createObjectURL(b); draw(); } }); }
  };
  const draw = guarded(drawNow);

  async function startPost(ids: string[]) {
    const all = ids.map((id) => list.find((a) => a.id === id)!).filter(Boolean);
    // sound files are not posted themselves: the first one becomes the reel's sound
    const arts = all.filter((a) => a.kind !== "sound"), snd = all.find((a) => a.kind === "sound");
    if (!arts.length) { ctx.toast("Pick a picture or a video to post. A sound file goes with a reel made from them."); return; }
    const t = Date.now();
    const p: Post = { id: newId(), created: t, updated: t, title: arts[0]?.title || "", caption: "", media: arts.map((a) => "a:" + a.id), fit: "pad", web: true, series: "", newSeries: arts[0]?.project.replace(/^\d{6}\s+/, "") || "", ig: [], history: [], kind: (arts.length === 1 && arts[0].kind === "video") || snd ? "reel" : "feed", ...(snd ? { sound: snd.id, rtpl: "sequence" as const } : {}) };
    await posts.save(p); sessionStorage.setItem("studio.pub.open", p.id); tab = "posts"; sessionStorage.setItem("studio.gal.tab", tab); selecting = false; sel.clear(); ctx.changed(); draw();
  }
  host.onclick = async (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLElement>("[data-x]"); if (!b || !host.contains(b) || b.closest(".pub-host")) return;
    const x = b.dataset.x, a = cur();
    if (x === "tab") { tab = b.dataset.v as "art" | "posts"; sessionStorage.setItem("studio.gal.tab", tab); if (tab === "art") await load(); else draw(); }
    else if (x === "add") {
      const files = await pickFile("image/*,video/*,.svg", true); if (!files.length) return;
      const project = prompt("Which project are these from?", proj || projects()[0] || "") ?? ""; if (!project.trim()) return;
      for (const f of files) await addToGallery({ blob: f, name: f.name, project: project.trim(), source: "upload" });
      ctx.toast(`${files.length} added to ${project.trim()}.`); ctx.changed(); await load();
      if (canUpload()) uploadPending().then((r) => { if (r.sent) load(); });
    }
    else if (x === "open") { open = b.dataset.id!; sessionStorage.setItem("studio.gal.open", open); draw(); scrollTo(0, 0); }
    else if (x === "back") { open = null; sessionStorage.removeItem("studio.gal.open"); draw(); }
    else if (x === "select") { selecting = !selecting; if (!selecting) sel.clear(); draw(); }
    else if (x === "pick") { const id = b.dataset.id!; sel.has(id) ? sel.delete(id) : sel.add(id); draw(); }
    else if (x === "pick-proj") { for (const a2 of shown().filter((y) => y.project === b.dataset.v)) sel.add(a2.id); draw(); }
    else if (x === "publish") startPost([...sel]);
    else if (x === "publish-one" && a) startPost([a.id]);
    else if (x === "move") { const p = prompt("Move to which project?", proj || ""); if (!p?.trim()) return; for (const id of sel) { const y = list.find((z) => z.id === id); if (y) { y.project = p.trim(); await gallery.save(y); } } sel.clear(); selecting = false; ctx.changed(); await load(); }
    else if (x === "del-sel" || (x === "del" && a)) {
      const ids = x === "del" ? [a!.id] : [...sel]; if (!confirm(`Delete ${ids.length} artwork${ids.length > 1 ? "s" : ""} from the Gallery on all devices? Files already published stay online.`)) return;
      for (const id of ids) { const y = list.find((z) => z.id === id); if (!y) continue; await galleryFiles.remove(y.file.key); await gallery.remove(y.id); deleteRemote(y.file.key); }
      sel.clear(); selecting = false; open = null; ctx.changed(); await load();
    }
    else if (x === "dl" && a) { const f = await fullFile(a); if (f) download(f, a.file.name); else ctx.toast("The full file is not on this device yet. Sync on the device that made it."); }
    else if (x === "ed-on" && a) { a.edition = { size: 20, ap: 2, medium: a.kind === "svg" ? "Pen plot" : "Giclée print", sheet: "A1", paper: "", price: "", prints: [] }; fitEd(a.edition); await gallery.save(a); ctx.changed(); draw(); }
    else if (x === "ed-off" && a) { if (!confirm("Remove the edition and its print records from this artwork?")) return; delete a.edition; await gallery.save(a); ctx.changed(); draw(); }
    else if (x === "cert" && a?.edition) { const e = a.edition; certificate({ title: a.title, medium: e.medium, size: e.sheet, paper: e.paper, year: a.date.slice(0, 4), editionSize: e.size, ap: e.ap, blob: a.blob }, e.prints[+b.dataset.i!], ctx.toast); }
    else if (x === "ed-csv" && a?.edition) { const e = a.edition; download(new Blob([csv([["Artwork", "Print", "Status", "Buyer", "Date", "Price", "Medium", "Size", "Paper", "Notes"], ...e.prints.map((p) => [a.title, p.n, p.status, p.buyer || "", p.date || "", p.price || e.price, e.medium, e.sheet, e.paper, p.notes || ""])])], { type: "text/csv" }), `${a.title.replace(/[^\w -]+/g, "")} prints.csv`); }
  };
  const fitEd = (e: ArtEdition) => { const o = { editionSize: e.size, ap: e.ap, prints: e.prints }; fitPrints(o); e.prints = o.prints; };
  const onEdit = (ev: Event) => {
    const t = ev.target as HTMLInputElement; if (t.closest(".pub-host")) return;
    if (t.dataset.g) {
      if (ev.type !== "change" && t.dataset.g !== "q") return;
      if (t.dataset.g === "proj") proj = t.value; else if (t.dataset.g === "sort") { sort = t.value as Sort; localStorage.setItem("studio.gal.sort", sort); } else if (t.dataset.g === "kind") kind = t.value; else { q = t.value.toLowerCase(); if (ev.type === "input") { clearTimeout(qt); qt = window.setTimeout(() => { draw(); const i = host.querySelector<HTMLInputElement>('[data-g="q"]'); i?.focus(); i?.setSelectionRange(i.value.length, i.value.length); }, 250); return; } }
      draw(); return;
    }
    const a = cur(); if (!a) return;
    if (t.dataset.f) { (a as unknown as Record<string, string>)[t.dataset.f] = t.value; save(a.id, cur); }
    else if (t.dataset.e && a.edition) {
      const e = a.edition, k = t.dataset.e;
      if (k === "size" || k === "ap") { (e as unknown as Record<string, number>)[k] = Math.max(0, Math.min(999, Math.round(+t.value || 0))); if (ev.type === "change") { fitEd(e); save(a.id, cur); draw(); return; } }
      else (e as unknown as Record<string, string>)[k] = t.value;
      save(a.id, cur);
    } else if (t.dataset.p && a.edition) {
      const i = +(t.closest<HTMLElement>("[data-i]")!.dataset.i!); const p = a.edition.prints[i] as Print;
      (p as unknown as Record<string, string>)[t.dataset.p] = t.value;
      if (t.dataset.p === "status" && t.value === "sold" && !p.date) { p.date = new Date().toISOString().slice(0, 10); draw(); }
      save(a.id, cur);
    }
  };
  let qt = 0;
  host.oninput = onEdit; host.onchange = onEdit;
  load();
  if (canUpload()) uploadPending().then((r) => { if (r.sent) { ctx.changed(); load(); } });
}
function deleteRemote(key: string) {
  try {
    const c = JSON.parse(localStorage.getItem("studio.board") || "null"); if (!c?.url) return;
    fetch(`${c.url.replace(/\/+$/, "")}/api/assets/${key}`, { method: "DELETE", mode: "cors", credentials: "omit", headers: { "CF-Access-Client-Id": c.id, "CF-Access-Client-Secret": c.secret } }).catch(() => {});
  } catch { /* offline */ }
}
