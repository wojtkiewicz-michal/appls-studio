// Library: palettes, pens, references, code snippets and notes, shared by every module and synced
// through appls-projects/library/. Inbox items are filed here.
import { table, newId, type Rec } from "./db";
import type { BuiltinPalette, BuiltinPen, BuiltinTool } from "./builtins";

export type LibKind = "palette" | "pen" | "reference" | "snippet" | "note";
export interface LibItem extends Rec {
  kind: LibKind; name: string;
  colors?: string[]; rule?: string; // palette (rule: the harmony or "shades" when built on the wheel)
  color?: string; width?: number; brand?: string; stock?: "ok" | "low" | "out"; // pen
  url?: string; text?: string; tags?: string; w?: number; h?: number; // reference, note
  code?: string; // snippet
}
export const library = table<LibItem>("library");
export type LibTab = LibKind | "tool" | "wheel";
export interface Builtins { palettes: BuiltinPalette[]; pens: BuiltinPen[]; tools: BuiltinTool[] }
export const TABS: { kind: LibTab; label: string; code: string }[] = [
  { kind: "palette", label: "Palettes", code: "L.01" },
  { kind: "wheel", label: "Colour wheel", code: "L.06" },
  { kind: "pen", label: "Pens", code: "L.02" },
  { kind: "tool", label: "Tools", code: "L.08" },
  { kind: "reference", label: "References", code: "L.03" },
  { kind: "snippet", label: "Code", code: "L.04" },
  { kind: "note", label: "Notes", code: "L.05" },
];
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const now = () => Date.now();
export function blank(kind: LibKind): LibItem {
  const t = now(); const base = { id: newId(), created: t, updated: t, kind };
  if (kind === "palette") return { ...base, name: "New palette", colors: ["#1C1C1B", "#2B3F73", "#C8462B", "#E3B23C", "#F1EDE4"] };
  if (kind === "pen") return { ...base, name: "New pen", color: "#1C1C1B", width: 0.3, brand: "", stock: "ok" };
  if (kind === "snippet") return { ...base, name: "New snippet", code: "// paste code to reuse in Generative\n" };
  if (kind === "note") return { ...base, name: "Note", text: "" };
  return { ...base, name: "Reference", url: "", tags: "" };
}

/** The Library view inside Studio's main area. */
export function viewLibrary(items: LibItem[], tab: LibTab, B: Builtins): string {
  const of = (k: LibTab) => items.filter((i) => i.kind === k);
  const count = (k: LibTab) => k === "palette" ? of(k).length + B.palettes.length : k === "pen" ? of(k).length + B.pens.length : k === "tool" ? B.tools.length : k === "wheel" ? "" : of(k).length;
  const tabs = TABS.map((t) => `<button class="btn small ${t.kind === tab ? "primary" : ""}" data-act="lib-tab" data-v="${t.kind}">${t.label}${count(t.kind) === "" ? "" : ` · ${count(t.kind)}`}</button>`).join("");
  const T = TABS.find((t) => t.kind === tab)!;
  const list = of(tab);
  const f = (i: LibItem, field: string, val: unknown, attrs = "") => `data-lib="${esc(i.id)}" data-field="${field}" value="${esc(val)}" ${attrs}`;
  const del = (i: LibItem) => `<button class="btn small danger" data-act="lib-del" data-id="${esc(i.id)}" aria-label="Delete ${esc(i.name)}">Delete</button>`;
  let body = "";
  if (tab === "palette") {
    body = list.map((i) => `<div class="lib-card">
      <input aria-label="Palette name" ${f(i, "name", i.name)}>
      <div class="sw-row">${(i.colors || []).map((c, n) => `<span class="sw"><input type="color" aria-label="Colour ${n + 1}" ${f(i, `colors.${n}`, c)}><button class="x" data-act="lib-col-del" data-id="${esc(i.id)}" data-n="${n}" aria-label="Remove colour ${n + 1}">×</button></span>`).join("")}<button class="btn small" data-act="lib-col-add" data-id="${esc(i.id)}">+ Colour</button></div>
      <code class="m hexes">${esc((i.colors || []).join("  "))}</code>${i.rule ? `<span class="m muted">${esc(i.rule === "shades" ? "Shade preset" : i.rule)}</span>` : ""}
      <div class="row"><button class="btn small" data-act="lib-copy" data-id="${esc(i.id)}" data-what="palette">Copy for code</button><button class="btn small" data-act="lib-towheel" data-id="${esc(i.id)}">Open in wheel</button>${del(i)}</div></div>`).join("");
    const bi = B.palettes.map((p) => `<div class="lib-card built"><div class="bt"><span class="nm">${esc(p.name)}</span><span class="m muted">${esc(p.source)}${p.rule ? " · " + esc(p.rule) : ""}</span></div>
      <div class="strip">${p.colors.map((c) => `<span style="background:${c}" title="${c}"></span>`).join("")}</div><code class="m hexes">${esc(p.colors.join("  "))}</code>
      <div class="row"><button class="btn small" data-act="lib-bcopy" data-id="${esc(p.id)}">Copy for code</button><button class="btn small" data-act="lib-bdup" data-id="${esc(p.id)}" title="Make an editable copy in your palettes">Duplicate</button><button class="btn small" data-act="lib-towheel" data-id="${esc(p.id)}">Open in wheel</button></div></div>`).join("");
    body = (body ? body : `<p class="empty" style="padding:0;grid-column:1/-1">No palettes of your own yet: make one with New palette or the Colour wheel, or duplicate one below.</p>`) + `</div><div class="lib-sub m">Already set up · ${B.palettes.length}</div><div class="lib-list lib-palette">${bi}`;
  } else if (tab === "pen") {
    body = list.length ? `<div class="pen-table" role="table">
      <div class="pen-row head m" role="row"><span>Colour</span><span>Name</span><span>Brand</span><span>Width mm</span><span>Stock</span><span></span></div>
      ${list.map((i) => `<div class="pen-row" role="row"><input type="color" aria-label="Ink colour" ${f(i, "color", i.color)}><input aria-label="Pen name" ${f(i, "name", i.name)}><input aria-label="Brand" ${f(i, "brand", i.brand)}><input type="number" step="0.05" min="0.05" aria-label="Width in millimetres" ${f(i, "width", i.width)}>
        <select aria-label="Stock" data-lib="${esc(i.id)}" data-field="stock">${(["ok", "low", "out"] as const).map((s) => `<option value="${s}" ${i.stock === s ? "selected" : ""}>${s === "ok" ? "In stock" : s === "low" ? "Running low" : "Used up"}</option>`).join("")}</select>${del(i)}</div>`).join("")}</div>` : "";
    body += `<div class="lib-sub m">In your Generative projects on this device · ${B.pens.length}</div>` + (B.pens.length ? `<div class="pen-table">${B.pens.map((p) => `<div class="pen-row built"><span class="dot" style="background:${p.color}"></span><span>${esc(p.name)}</span><span class="muted">${esc(p.source)}</span><span class="m">${p.width} mm · ${p.color}</span><span></span><button class="btn small" data-act="lib-bpen" data-id="${esc(p.id)}">Add to my pens</button></div>`).join("")}</div>` : `<p class="empty" style="padding:8px 0">No Generative projects on this device yet.</p>`);
  } else if (tab === "tool") {
    const groups = [...new Set(B.tools.map((t) => t.group))];
    body = groups.map((g) => `<div class="lib-sub m">${esc(g)}</div><div class="tool-grid">${B.tools.filter((t) => t.group === g).map((t) => `<div class="tool"><svg viewBox="0 0 120 24" aria-hidden="true"><path d="M6 16 C 34 2, 62 26, 114 8" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="${Math.min(10, Math.max(0.8, (t.width ?? (t.id === "t-marker" ? 2.4 : t.id === "t-pencil" ? 0.6 : 1)) * 2.2))}"${t.dash ? ` stroke-dasharray="${t.dash.map((d) => Math.max(0.6, d * 2.2)).join(" ")}"` : ""}${t.id === "t-eraser" ? ' stroke-dasharray="2 4" opacity=".5"' : ""}/></svg><div class="nm">${esc(t.name)}</div><div class="m muted">${esc(t.detail)}</div></div>`).join("")}</div>`).join("");
  } else if (tab === "wheel") {
    body = `<div class="wheel-host"></div>`;
  } else if (tab === "reference") {
    body = `<div class="ref-grid">${list.map((i) => `<div class="note">${i.blob ? `<div class="img"><img data-libimg="${esc(i.id)}" alt="${esc(i.name)}"></div>` : ""}
      <div class="tx"><input aria-label="Caption" ${f(i, "name", i.name)}>${i.url ? `<a href="${esc(i.url)}" target="_blank" rel="noopener">${esc(i.url)}</a>` : ""}<input aria-label="Tags" placeholder="tags, e.g. texture, Strata" ${f(i, "tags", i.tags)}></div>
      <div class="act">${i.blob ? `<button class="btn small" data-act="lib-download" data-id="${esc(i.id)}">Download</button>` : ""}${del(i)}</div></div>`).join("")}</div>`;
  } else if (tab === "snippet") {
    body = list.map((i) => `<div class="lib-card"><input aria-label="Snippet name" ${f(i, "name", i.name)}><textarea class="code" spellcheck="false" aria-label="Code" data-lib="${esc(i.id)}" data-field="code">${esc(i.code)}</textarea><div class="row"><button class="btn small" data-act="lib-copy" data-id="${esc(i.id)}" data-what="code">Copy</button>${del(i)}</div></div>`).join("");
  } else {
    body = list.map((i) => `<div class="lib-card"><textarea aria-label="Note" data-lib="${esc(i.id)}" data-field="text">${esc(i.text)}</textarea><div class="row"><span class="m muted">${new Date(i.updated).toLocaleDateString("en-GB")}</span>${del(i)}</div></div>`).join("");
  }
  const add = tab === "tool" || tab === "wheel" ? "" : tab === "reference"
    ? `<label class="btn small" for="lib-up">Add pictures</label><input id="lib-up" type="file" accept="image/*" multiple hidden data-libup><form class="row" data-form="lib-link"><input name="url" placeholder="https://…" aria-label="Link" style="min-width:260px"><button class="btn small" type="submit">Add link</button></form>`
    : `<button class="btn small" data-act="lib-new" data-v="${tab}">New ${T.label.toLowerCase().replace(/s$/, "").replace("code", "snippet")}</button>`;
  const hint = { wheel: "Build a palette from a harmony rule, then make shade presets from any colour. Both save here as palettes.", tool: "Sketchbook's tools and every Generative brush, with its width and how it plots.", palette: "Used by Sketchbook's colours; “Copy for code” gives an array for Generative.", pen: "Your pen and ink stock, for plotting and the plot log.", reference: "Pictures and links, filed from the Inbox or added here.", snippet: "Code to reuse in Generative sketches.", note: "Notes filed from the Inbox, or written here." }[tab];
  return `<section class="pn work span12"><div class="head"><span class="c">${T.code}</span><span class="t">Library · ${T.label}</span><span class="r m">${items.length} items</span></div>
    <div class="body"><div class="row">${tabs}</div><p class="t">${hint}</p>${add ? `<div class="row">${add}</div>` : ""}
    ${list.length || tab === "palette" || tab === "pen" || tab === "tool" || tab === "wheel" ? `<div class="lib-list lib-${tab}">${body}</div>` : `<p class="empty" style="padding:8px 0">Nothing here yet.</p>`}</div></section>`;
}
