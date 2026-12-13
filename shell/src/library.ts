// Library: palettes, pens, references, code snippets and notes, shared by every module and synced
// through appls-projects/library/. Inbox items are filed here.
import { table, newId, type Rec } from "./db";

export type LibKind = "palette" | "pen" | "reference" | "snippet" | "note";
export interface LibItem extends Rec {
  kind: LibKind; name: string;
  colors?: string[]; // palette
  color?: string; width?: number; brand?: string; stock?: "ok" | "low" | "out"; // pen
  url?: string; text?: string; tags?: string; w?: number; h?: number; // reference, note
  code?: string; // snippet
}
export const library = table<LibItem>("library");
export const TABS: { kind: LibKind; label: string; code: string }[] = [
  { kind: "palette", label: "Palettes", code: "L.01" },
  { kind: "pen", label: "Pens", code: "L.02" },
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
export function viewLibrary(items: LibItem[], tab: LibKind): string {
  const of = (k: LibKind) => items.filter((i) => i.kind === k);
  const tabs = TABS.map((t) => `<button class="btn small ${t.kind === tab ? "primary" : ""}" data-act="lib-tab" data-v="${t.kind}">${t.label} · ${of(t.kind).length}</button>`).join("");
  const T = TABS.find((t) => t.kind === tab)!;
  const list = of(tab);
  const f = (i: LibItem, field: string, val: unknown, attrs = "") => `data-lib="${esc(i.id)}" data-field="${field}" value="${esc(val)}" ${attrs}`;
  const del = (i: LibItem) => `<button class="btn small danger" data-act="lib-del" data-id="${esc(i.id)}" aria-label="Delete ${esc(i.name)}">Delete</button>`;
  let body = "";
  if (tab === "palette") {
    body = list.map((i) => `<div class="lib-card">
      <input aria-label="Palette name" ${f(i, "name", i.name)}>
      <div class="sw-row">${(i.colors || []).map((c, n) => `<span class="sw"><input type="color" aria-label="Colour ${n + 1}" ${f(i, `colors.${n}`, c)}><button class="x" data-act="lib-col-del" data-id="${esc(i.id)}" data-n="${n}" aria-label="Remove colour ${n + 1}">×</button></span>`).join("")}<button class="btn small" data-act="lib-col-add" data-id="${esc(i.id)}">+ Colour</button></div>
      <code class="m hexes">${esc((i.colors || []).join("  "))}</code>
      <div class="row"><button class="btn small" data-act="lib-copy" data-id="${esc(i.id)}" data-what="palette">Copy for code</button>${del(i)}</div></div>`).join("");
  } else if (tab === "pen") {
    body = list.length ? `<div class="pen-table" role="table">
      <div class="pen-row head m" role="row"><span>Colour</span><span>Name</span><span>Brand</span><span>Width mm</span><span>Stock</span><span></span></div>
      ${list.map((i) => `<div class="pen-row" role="row"><input type="color" aria-label="Ink colour" ${f(i, "color", i.color)}><input aria-label="Pen name" ${f(i, "name", i.name)}><input aria-label="Brand" ${f(i, "brand", i.brand)}><input type="number" step="0.05" min="0.05" aria-label="Width in millimetres" ${f(i, "width", i.width)}>
        <select aria-label="Stock" data-lib="${esc(i.id)}" data-field="stock">${(["ok", "low", "out"] as const).map((s) => `<option value="${s}" ${i.stock === s ? "selected" : ""}>${s === "ok" ? "In stock" : s === "low" ? "Running low" : "Used up"}</option>`).join("")}</select>${del(i)}</div>`).join("")}</div>` : "";
  } else if (tab === "reference") {
    body = `<div class="ref-grid">${list.map((i) => `<div class="note">${i.blob ? `<div class="img"><img data-libimg="${esc(i.id)}" alt="${esc(i.name)}"></div>` : ""}
      <div class="tx"><input aria-label="Caption" ${f(i, "name", i.name)}>${i.url ? `<a href="${esc(i.url)}" target="_blank" rel="noopener">${esc(i.url)}</a>` : ""}<input aria-label="Tags" placeholder="tags, e.g. texture, Strata" ${f(i, "tags", i.tags)}></div>
      <div class="act">${i.blob ? `<button class="btn small" data-act="lib-download" data-id="${esc(i.id)}">Download</button>` : ""}${del(i)}</div></div>`).join("")}</div>`;
  } else if (tab === "snippet") {
    body = list.map((i) => `<div class="lib-card"><input aria-label="Snippet name" ${f(i, "name", i.name)}><textarea class="code" spellcheck="false" aria-label="Code" data-lib="${esc(i.id)}" data-field="code">${esc(i.code)}</textarea><div class="row"><button class="btn small" data-act="lib-copy" data-id="${esc(i.id)}" data-what="code">Copy</button>${del(i)}</div></div>`).join("");
  } else {
    body = list.map((i) => `<div class="lib-card"><textarea aria-label="Note" data-lib="${esc(i.id)}" data-field="text">${esc(i.text)}</textarea><div class="row"><span class="m muted">${new Date(i.updated).toLocaleDateString("en-GB")}</span>${del(i)}</div></div>`).join("");
  }
  const add = tab === "reference"
    ? `<label class="btn small" for="lib-up">Add pictures</label><input id="lib-up" type="file" accept="image/*" multiple hidden data-libup><form class="row" data-form="lib-link"><input name="url" placeholder="https://…" aria-label="Link" style="min-width:260px"><button class="btn small" type="submit">Add link</button></form>`
    : `<button class="btn small" data-act="lib-new" data-v="${tab}">New ${T.label.toLowerCase().replace(/s$/, "").replace("code", "snippet")}</button>`;
  const hint = { palette: "Used by Sketchbook's colours; “Copy for code” gives an array for Generative.", pen: "Your pen and ink stock, for plotting and the plot log.", reference: "Pictures and links, filed from the Inbox or added here.", snippet: "Code to reuse in Generative sketches.", note: "Notes filed from the Inbox, or written here." }[tab];
  return `<section class="pn work span12"><div class="head"><span class="c">${T.code}</span><span class="t">Library · ${T.label}</span><span class="r m">${items.length} items</span></div>
    <div class="body"><div class="row">${tabs}</div><p class="t">${hint}</p><div class="row">${add}</div>
    ${list.length ? `<div class="lib-list lib-${tab}">${body}</div>` : `<p class="empty" style="padding:8px 0">Nothing here yet.</p>`}</div></section>`;
}
