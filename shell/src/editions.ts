// 08 Editions: each artwork offered as prints, with every numbered print and artist's proof, its status, buyer and
// price, the plot that made it (Plot log) and a printable certificate of authenticity. Synced like the Library.
import { table, newId, type Rec } from "./db";
import { preparePhoto } from "./inbox";
import { esc, field, select, area, blobUrl, saver, pickFile, download, csv, fmtDate, guarded, type ModCtx } from "./modkit";
import type { Plot } from "./plotlog";

export type PrintStatus = "available" | "reserved" | "sold" | "gift" | "kept" | "void";
export interface Print { n: string; status: PrintStatus; buyer?: string; date?: string; price?: string; plot?: string; notes?: string }
export interface Edition extends Rec {
  title: string; year: string; medium: string; size: string; paper: string; source: string;
  editionSize: number; ap: number; price: string; notes: string; prints: Print[]; w?: number; h?: number;
}
export const editions = table<Edition>("editions");
const plots = table<Plot>("plots");
const STATUS: [PrintStatus, string][] = [["available", "Available"], ["reserved", "Reserved"], ["sold", "Sold"], ["gift", "Gift"], ["kept", "Kept"], ["void", "Void"]];
const MEDIA = ["Pen plot", "Giclée print", "Photograph", "Mixed"];
const SIZES = ["A0", "A1", "A2", "A3", "A4", "50 × 70 cm", "70 × 100 cm"];

/** Print list for the edition size and proofs, keeping what is already recorded. */
export function fitPrints(e: { editionSize: number; ap: number; prints: Print[] }) {
  const want = [...Array.from({ length: Math.max(0, e.editionSize) }, (_, i) => `${i + 1}/${e.editionSize}`), ...Array.from({ length: Math.max(0, e.ap) }, (_, i) => `AP ${i + 1}/${e.ap}`)];
  const old = new Map(e.prints.map((p) => [p.n.startsWith("AP") ? "AP" + p.n.split(" ")[1].split("/")[0] : "N" + p.n.split("/")[0], p] as const));
  e.prints = want.map((n) => { const k = n.startsWith("AP") ? "AP" + n.split(" ")[1].split("/")[0] : "N" + n.split("/")[0]; const o = old.get(k); return o ? { ...o, n } : { n, status: "available" }; });
}
const counts = (e: Edition) => { const c: Record<string, number> = {}; for (const p of e.prints) c[p.status] = (c[p.status] || 0) + 1; return c; };

export function certificate(e: { title: string; medium: string; size: string; paper: string; year: string; editionSize: number; ap: number; blob?: Blob }, p: Print, toast: (m: string) => void) {
  const w = window.open("", "_blank"); if (!w) { toast("Allow pop-ups to print the certificate."); return; }
  const img = e.blob ? blobUrl(e.blob) : "";
  w.document.write(`<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><title>Certificate · ${esc(e.title)} ${esc(p.n)}</title>
    <link rel="stylesheet" href="${location.origin + location.pathname.replace(/[^/]*$/, "")}fonts/fonts.css">
    <style>@page{size:A5 portrait;margin:14mm}body{font-family:'Inter Tight',system-ui,sans-serif;color:#1C1C1B;margin:0}
    .c{display:flex;flex-direction:column;gap:6mm;min-height:180mm}.k{font:500 8pt 'IBM Plex Mono',monospace;letter-spacing:.1em;text-transform:uppercase;color:#66635C}
    h1{font-size:20pt;margin:0;font-weight:600;letter-spacing:-.01em}img{max-width:100%;max-height:70mm;object-fit:contain;align-self:flex-start;border:.2mm solid #B9B6AF}
    dl{display:grid;grid-template-columns:32mm 1fr;gap:2mm 4mm;margin:0;font-size:10pt}dt{font:500 8pt 'IBM Plex Mono',monospace;letter-spacing:.06em;text-transform:uppercase;color:#66635C;padding-top:1mm}dd{margin:0}
    .sig{margin-top:auto;display:grid;grid-template-columns:1fr 1fr;gap:10mm;font-size:9pt}.sig div{border-top:.2mm solid #1C1C1B;padding-top:2mm}</style></head>
    <body><div class="c"><div class="k">Certificate of authenticity</div><h1>${esc(e.title)}</h1>${img ? `<img src="${img}" alt="">` : ""}
    <dl><dt>Print</dt><dd>${esc(p.n)}</dd><dt>Medium</dt><dd>${esc(e.medium)}</dd><dt>Size</dt><dd>${esc(e.size)}</dd>${e.paper ? `<dt>Paper</dt><dd>${esc(e.paper)}</dd>` : ""}<dt>Year</dt><dd>${esc(e.year)}</dd>${p.buyer ? `<dt>Collector</dt><dd>${esc(p.buyer)}</dd>` : ""}${p.date ? `<dt>Date</dt><dd>${esc(fmtDate(p.date))}</dd>` : ""}</dl>
    <p style="font-size:9pt;color:#66635C;margin:0">This print is one of an edition of ${e.editionSize}${e.ap ? `, with ${e.ap} artist's proof${e.ap > 1 ? "s" : ""}` : ""}. No further prints of this edition will be made at this size.</p>
    <div class="sig"><div>Michal Wojtkiewicz</div><div>Date</div></div></div><script>setTimeout(()=>print(),400)<\/script></body></html>`);
  w.document.close();
}

export async function countEditions() { return (await editions.list()).length; }

export function mountEditions(host: HTMLElement, ctx: ModCtx) {
  let list: Edition[] = [], plotList: Plot[] = [], open: string | null = sessionStorage.getItem("studio.ed.open");
  const save = saver<Edition>((r) => editions.save(r), ctx.changed);
  const cur = () => list.find((e) => e.id === open);
  async function load() { list = (await editions.list()).sort((a, b) => b.updated - a.updated); plotList = (await plots.list()).sort((a, b) => (b.date || "").localeCompare(a.date || "")); if (open && !cur()) open = null; draw(); }

  const draw = guarded(drawNow);
  function drawNow() {
    const e = cur();
    if (!e) {
      host.innerHTML = `<section class="pn work span12"><div class="head"><span class="c">E.01</span><span class="t">Editions</span><span class="r m">${list.length} editions · ${list.reduce((t, x) => t + (counts(x).sold || 0), 0)} sold</span></div>
        <div class="body"><p class="t">One entry per artwork you sell as prints. Numbered prints and artist's proofs are listed for you; record status, buyer, price and the plot that made each one, and print a certificate.</p>
        <div class="row"><button class="btn primary" data-x="new">New edition</button>${list.length ? '<button class="btn" data-x="csv-all">Export all prints (CSV)</button>' : ""}</div>
        ${list.length ? `<div class="ed-grid">${list.map((x) => { const c = counts(x); return `<button class="ed-card" data-x="open" data-id="${esc(x.id)}">
          <div class="img">${x.blob ? `<img src="${blobUrl(x.blob)}" alt="">` : '<span class="m muted">No picture</span>'}</div>
          <div class="tx"><div class="nm">${esc(x.title || "Untitled")}</div><div class="m muted">${esc([x.medium, x.size, x.year].filter(Boolean).join(" · "))}</div>
          <div class="m">${x.editionSize ? `${c.sold || 0} sold · ${c.reserved || 0} reserved · ${c.available || 0} available` : "No prints set"}</div></div></button>`; }).join("")}</div>` : '<p class="empty" style="padding:8px 0">No editions yet.</p>'}</div></section>`;
      return;
    }
    const c = counts(e);
    host.innerHTML = `<section class="pn work span12"><div class="head"><span class="c">E.02</span><span class="t">${esc(e.title || "Untitled edition")}</span><span class="r m">${c.sold || 0} sold of ${e.editionSize}${e.ap ? ` + ${e.ap} AP` : ""}</span></div>
      <div class="body"><div class="row"><button class="btn" data-x="back">← All editions</button><button class="btn" data-x="csv">Export prints (CSV)</button><button class="btn danger" data-x="del">Delete edition</button></div>
      <div class="ed-top">
        <div class="ed-pic">${e.blob ? `<img src="${blobUrl(e.blob)}" alt="">` : ""}<button class="btn small" data-x="pic">${e.blob ? "Replace picture" : "Add picture"}</button></div>
        <div class="grid2 ed-fields">
          ${field("Title", "title", e.title, { wide: true })}
          ${select("Medium", "medium", e.medium, MEDIA.map((m) => [m, m]))}
          ${field("Size", "size", e.size, { list: "ed-sizes" })}
          ${field("Paper", "paper", e.paper, { ph: "e.g. Somerset Velvet 300 g" })}
          ${field("Year", "year", e.year)}
          ${field("Edition size", "editionSize", e.editionSize, { type: "number" })}
          ${field("Artist's proofs", "ap", e.ap, { type: "number" })}
          ${field("Standard price", "price", e.price, { ph: "e.g. £450" })}
          ${field("Made from", "source", e.source, { ph: "Generative project, photo or series" })}
          ${area("Notes", "notes", e.notes, "Framing, signing, where it shows")}
        </div></div>
      <datalist id="ed-sizes">${SIZES.map((s) => `<option value="${s}">`).join("")}</datalist>
      <div class="ed-prints" role="table" aria-label="Prints">
        <div class="pr-row head m" role="row"><span>Print</span><span>Status</span><span>Buyer</span><span>Date</span><span>Price</span><span>Plot</span><span>Notes</span><span></span></div>
        ${e.prints.map((p, i) => `<div class="pr-row" role="row" data-i="${i}">
          <span class="m">${esc(p.n)}</span>
          <select data-p="status" aria-label="Status of ${esc(p.n)}">${STATUS.map(([v, l]) => `<option value="${v}" ${p.status === v ? "selected" : ""}>${l}</option>`).join("")}</select>
          <input data-p="buyer" value="${esc(p.buyer)}" aria-label="Buyer" placeholder="Name">
          <input data-p="date" type="date" value="${esc(p.date)}" aria-label="Date">
          <input data-p="price" value="${esc(p.price)}" aria-label="Price" placeholder="${esc(e.price)}">
          <select data-p="plot" aria-label="Plot"><option value="">–</option>${plotList.map((pl) => `<option value="${esc(pl.id)}" ${p.plot === pl.id ? "selected" : ""}>${esc(fmtDate(pl.date))} · ${esc(pl.title || "Plot")}</option>`).join("")}</select>
          <input data-p="notes" value="${esc(p.notes)}" aria-label="Notes">
          <button class="btn small" data-x="cert" data-i="${i}">Certificate</button></div>`).join("") || '<p class="empty" style="padding:8px 0">Set the edition size to list the prints.</p>'}
      </div></div></section>`;
  }

  const printRows = (es: Edition[]) => csv([["Edition", "Print", "Status", "Buyer", "Date", "Price", "Medium", "Size", "Paper", "Year", "Notes"], ...es.flatMap((e) => e.prints.map((p) => [e.title, p.n, p.status, p.buyer || "", p.date || "", p.price || e.price || "", e.medium, e.size, e.paper, e.year, p.notes || ""]))]);

  host.onclick = async (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLElement>("[data-x]"); if (!b) return;
    const x = b.dataset.x, e = cur();
    if (x === "new") { const t = Date.now(); const n: Edition = { id: newId(), created: t, updated: t, title: "", year: String(new Date().getFullYear()), medium: "Pen plot", size: "A1", paper: "", source: "", editionSize: 20, ap: 2, price: "", notes: "", prints: [] }; fitPrints(n); await editions.save(n); open = n.id; sessionStorage.setItem("studio.ed.open", n.id); await load(); ctx.changed(); host.querySelector<HTMLInputElement>('[data-f="title"]')?.focus(); }
    else if (x === "open") { open = b.dataset.id!; sessionStorage.setItem("studio.ed.open", open); draw(); scrollTo(0, 0); }
    else if (x === "back") { open = null; sessionStorage.removeItem("studio.ed.open"); await load(); }
    else if (x === "pic" && e) { const [f] = await pickFile(); if (!f) return; const p = await preparePhoto(f, 1600); e.blob = p.blob; e.w = p.w; e.h = p.h; await editions.save(e); ctx.changed(); draw(); }
    else if (x === "del" && e) { if (!confirm(`Delete “${e.title || "this edition"}” and its print records on all devices?`)) return; await editions.remove(e.id); open = null; sessionStorage.removeItem("studio.ed.open"); await load(); ctx.changed(); ctx.toast("Edition deleted."); }
    else if (x === "cert" && e) certificate(e, e.prints[+b.dataset.i!], ctx.toast);
    else if (x === "csv" && e) download(new Blob([printRows([e])], { type: "text/csv" }), `${(e.title || "edition").replace(/[^\w -]+/g, "")} prints.csv`);
    else if (x === "csv-all") download(new Blob([printRows(list)], { type: "text/csv" }), "Editions prints.csv");
  };
  const onEdit = (ev: Event) => {
    const t = ev.target as HTMLInputElement; const e = cur(); if (!e) return;
    if (t.dataset.f) {
      const k = t.dataset.f as keyof Edition;
      if (k === "editionSize" || k === "ap") { (e as unknown as Record<string, number>)[k] = Math.max(0, Math.min(999, Math.round(+t.value || 0))); if (ev.type === "change") { fitPrints(e); save(e.id, cur); draw(); return; } }
      else (e as unknown as Record<string, string>)[k] = t.value;
      save(e.id, cur);
      if (k === "title") host.querySelector(".head .t")!.textContent = t.value || "Untitled edition";
    } else if (t.dataset.p) {
      const i = +(t.closest<HTMLElement>("[data-i]")!.dataset.i!); (e.prints[i] as unknown as Record<string, string>)[t.dataset.p] = t.value;
      if (t.dataset.p === "status" && t.value === "sold" && !e.prints[i].date) { e.prints[i].date = new Date().toISOString().slice(0, 10); draw(); }
      save(e.id, cur);
    }
  };
  host.oninput = onEdit; host.onchange = onEdit;
  load();
}
