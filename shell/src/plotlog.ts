// 09 Plot log: a record of every plot on the iDraw: what, on which paper, with which pens, how long, plotter settings,
// how it came out and a photo. Pens come from the Library; a plot can be tied to an edition print. Synced like the Library.
import { table, newId, type Rec } from "./db";
import { preparePhoto } from "./inbox";
import { library, type LibItem } from "./library";
import { esc, field, select, area, blobUrl, saver, pickFile, download, csv, fmtDate, today, guarded, type ModCtx } from "./modkit";
import type { Edition } from "./editions";

export interface Plot extends Rec {
  date: string; title: string; project: string; edition: string; print: string; paper: string; size: string;
  pens: string[]; penNote: string; minutes: number; speed: string; outcome: "keep" | "test" | "fail"; notes: string; w?: number; h?: number;
}
export const plots = table<Plot>("plots");
const eds = table<Edition>("editions");
const OUTCOME: [Plot["outcome"], string][] = [["keep", "Keep"], ["test", "Test"], ["fail", "Failed"]];

export function mountPlotLog(host: HTMLElement, ctx: ModCtx) {
  let list: Plot[] = [], pens: LibItem[] = [], edList: Edition[] = [], open: string | null = null, filter = "";
  const save = saver<Plot>((r) => plots.save(r), ctx.changed);
  const cur = () => list.find((p) => p.id === open);
  async function load() {
    list = (await plots.list()).sort((a, b) => (b.date || "").localeCompare(a.date || "") || b.created - a.created);
    pens = (await library.list()).filter((i) => i.kind === "pen");
    edList = (await eds.list()).sort((a, b) => a.title.localeCompare(b.title));
    draw();
  }
  const penOf = (id: string) => pens.find((p) => p.id === id);
  function stats() {
    const m = today().slice(0, 7), mins = list.reduce((t, p) => t + (p.minutes || 0), 0), month = list.filter((p) => (p.date || "").startsWith(m));
    const use = new Map<string, number>(); for (const p of list) for (const id of p.pens) use.set(id, (use.get(id) || 0) + 1);
    const top = [...use].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id, n]) => `${penOf(id)?.name || "Pen"} ×${n}`).join(", ");
    const keep = list.length ? Math.round((list.filter((p) => p.outcome === "keep").length / list.length) * 100) : 0;
    return `<div class="pl-stats">
      <div><div class="m muted">Plots</div><div class="v">${list.length}</div></div>
      <div><div class="m muted">Plotting time</div><div class="v">${Math.floor(mins / 60)} h ${mins % 60} min</div></div>
      <div><div class="m muted">This month</div><div class="v">${month.length} · ${Math.round(month.reduce((t, p) => t + (p.minutes || 0), 0) / 60 * 10) / 10} h</div></div>
      <div><div class="m muted">Kept</div><div class="v">${keep}%</div></div>
      <div class="wide"><div class="m muted">Most used pens</div><div class="v small">${esc(top || "–")}</div></div></div>`;
  }
  function editor(p: Plot) {
    const ed = edList.find((e) => e.id === p.edition);
    return `<div class="pl-edit">
      <div class="ed-pic">${p.blob ? `<img src="${blobUrl(p.blob)}" alt="">` : ""}<button class="btn small" data-x="pic">${p.blob ? "Replace photo" : "Add photo"}</button></div>
      <div class="grid2">
        ${field("Date", "date", p.date, { type: "date" })}
        ${field("What", "title", p.title, { ph: "Artwork or test" })}
        ${field("Generative project", "project", p.project, { ph: "e.g. 261213 Flow Fields 01" })}
        ${select("Edition", "edition", p.edition, [["", "–"], ...edList.map((e) => [e.id, e.title || "Untitled"] as [string, string])])}
        ${ed ? select("Print", "print", p.print, [["", "–"], ...ed.prints.map((x) => [x.n, x.n] as [string, string])]) : ""}
        ${field("Paper", "paper", p.paper, { ph: "e.g. Bristol 250 g" })}
        ${field("Size", "size", p.size, { ph: "A1" })}
        ${field("Time (minutes)", "minutes", p.minutes, { type: "number" })}
        ${field("Plotter settings", "speed", p.speed, { ph: "Speed, pen height, passes" })}
        ${select("Outcome", "outcome", p.outcome, OUTCOME)}
        <div class="field wide"><label>Pens</label><div class="pl-pens">${pens.length ? pens.map((x) => `<label class="pl-pen"><input type="checkbox" data-pen="${esc(x.id)}" ${p.pens.includes(x.id) ? "checked" : ""}><span class="dot" style="background:${esc(x.color || "#888")}"></span>${esc(x.name)} <span class="m muted">${x.width ?? ""} mm</span>${x.stock && x.stock !== "ok" ? `<span class="m warn">${x.stock === "low" ? "low" : "used up"}</span>` : ""}</label>`).join("") : '<span class="m muted">Add your pens in Library › Pens to pick them here.</span>'}</div></div>
        ${field("Other pens", "penNote", p.penNote, { wide: true, ph: "Pens not in the Library" })}
        ${area("Notes", "notes", p.notes, "What worked, what to change next time")}
      </div>
      <div class="row" style="grid-column:1 / -1">${p.pens.length ? '<button class="btn small" data-x="low">Mark these pens running low</button>' : ""}<button class="btn small danger" data-x="del">Delete entry</button></div></div>`;
  }
  const draw = guarded(drawNow);
  function drawNow() {
    const shown = filter ? list.filter((p) => p.outcome === filter) : list;
    host.innerHTML = `<section class="pn work span12"><div class="head"><span class="c">P.01</span><span class="t">Plot log</span><span class="r m">${list.length} plots</span></div>
      <div class="body">${stats()}
      <div class="row"><button class="btn primary" data-x="new">Log a plot</button>
        <div class="sk-seg" role="group" aria-label="Show">${[["", "All"], ...OUTCOME].map(([v, l]) => `<button data-x="filter" data-v="${v}" aria-pressed="${filter === v}">${l}</button>`).join("")}</div>
        ${list.length ? '<button class="btn" data-x="csv">Export (CSV)</button>' : ""}</div>
      ${shown.length ? `<div class="pl-list">${shown.map((p) => `<div class="pl-item ${open === p.id ? "open" : ""}">
        <button class="pl-row" data-x="open" data-id="${esc(p.id)}" aria-expanded="${open === p.id}">
          <span class="m">${esc(fmtDate(p.date))}</span><span class="nm">${esc(p.title || "Untitled plot")}</span><span class="muted">${esc([p.paper, p.size].filter(Boolean).join(" · "))}</span>
          <span class="dots">${p.pens.map((id) => `<span class="dot" style="background:${esc(penOf(id)?.color || "#888")}" title="${esc(penOf(id)?.name || "")}"></span>`).join("")}</span>
          <span class="m">${p.minutes ? `${p.minutes} min` : ""}</span><span class="m oc ${p.outcome}">${OUTCOME.find((o) => o[0] === p.outcome)![1]}</span></button>
        ${open === p.id ? editor(p) : ""}</div>`).join("")}</div>` : '<p class="empty" style="padding:8px 0">No plots logged yet.</p>'}</div></section>`;
  }
  host.onclick = async (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLElement>("[data-x]"); if (!b) return;
    const x = b.dataset.x, p = cur();
    if (x === "new") {
      const t = Date.now(), last = list[0];
      const n: Plot = { id: newId(), created: t, updated: t, date: today(), title: "", project: "", edition: "", print: "", paper: last?.paper || "", size: last?.size || "A1", pens: [], penNote: "", minutes: 0, speed: last?.speed || "", outcome: "keep", notes: "" };
      await plots.save(n); open = n.id; filter = ""; await load(); ctx.changed(); host.querySelector<HTMLInputElement>('.pl-edit [data-f="title"]')?.focus();
    }
    else if (x === "open") { open = open === b.dataset.id ? null : b.dataset.id!; draw(); }
    else if (x === "filter") { filter = b.dataset.v || ""; draw(); }
    else if (x === "pic" && p) { const [f] = await pickFile(); if (!f) return; const r = await preparePhoto(f, 1600); p.blob = r.blob; p.w = r.w; p.h = r.h; await plots.save(p); ctx.changed(); draw(); }
    else if (x === "del" && p) { if (!confirm("Delete this plot entry on all devices?")) return; await plots.remove(p.id); open = null; await load(); ctx.changed(); }
    else if (x === "low" && p) { for (const id of p.pens) { const pen = penOf(id); if (pen && pen.stock !== "out") { pen.stock = "low"; await library.save(pen); } } ctx.changed(); ctx.toast("Marked running low in Library › Pens."); await load(); }
    else if (x === "csv") download(new Blob([csv([["Date", "What", "Project", "Edition", "Print", "Paper", "Size", "Pens", "Minutes", "Settings", "Outcome", "Notes"], ...list.map((p) => [p.date, p.title, p.project, edList.find((e) => e.id === p.edition)?.title || "", p.print, p.paper, p.size, [...p.pens.map((id) => penOf(id)?.name || ""), p.penNote].filter(Boolean).join("; "), p.minutes, p.speed, p.outcome, p.notes])])], { type: "text/csv" }), "Plot log.csv");
  };
  const onEdit = (ev: Event) => {
    const t = ev.target as HTMLInputElement; const p = cur(); if (!p) return;
    if (t.dataset.f) {
      const k = t.dataset.f;
      if (k === "minutes") p.minutes = Math.max(0, Math.round(+t.value || 0)); else (p as unknown as Record<string, string>)[k] = t.value;
      save(p.id, cur);
      if (ev.type === "change" && t.tagName === "SELECT") { if (k === "edition") p.print = ""; draw(); }
    } else if (t.dataset.pen && ev.type === "change") {
      p.pens = t.checked ? [...new Set([...p.pens, t.dataset.pen])] : p.pens.filter((id) => id !== t.dataset.pen); save(p.id, cur); draw();
    }
  };
  host.oninput = onEdit; host.onchange = onEdit;
  load();
}
