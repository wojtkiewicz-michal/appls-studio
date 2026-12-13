// Small helpers shared by the Editions, Plot log and Publish modules.
export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export const pad = (n: number) => String(n).padStart(2, "0");
export const today = () => new Date().toISOString().slice(0, 10);
export const fmtDate = (d: string) => { if (!d) return ""; const t = new Date(d + "T12:00:00"); return isNaN(+t) ? d : t.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }); };
export interface ModCtx { toast: (m: string, ms?: number) => void; changed: () => void }

const urls = new Map<Blob, string>();
export function blobUrl(b?: Blob): string { if (!b) return ""; let u = urls.get(b); if (!u) { u = URL.createObjectURL(b); urls.set(b, u); } return u; }

/** Saves a record a moment after the last change, so typing does not write on every key. */
export function saver<T>(save: (r: T) => Promise<unknown>, after: () => void, ms = 500) {
  const t = new Map<string, number>();
  return (id: string, get: () => T | undefined) => {
    clearTimeout(t.get(id));
    t.set(id, window.setTimeout(async () => { const r = get(); if (r) { await save(r); after(); } }, ms));
  };
}

export const field = (label: string, name: string, value: unknown, opts: { type?: string; ph?: string; wide?: boolean; list?: string; step?: string } = {}) =>
  `<div class="field${opts.wide ? " wide" : ""}"><label>${esc(label)}</label><input data-f="${name}" value="${esc(value)}" type="${opts.type || "text"}"${opts.ph ? ` placeholder="${esc(opts.ph)}"` : ""}${opts.list ? ` list="${opts.list}"` : ""}${opts.step ? ` step="${opts.step}"` : ""} autocomplete="off"></div>`;
export const select = (label: string, name: string, value: string, options: [string, string][]) =>
  `<div class="field"><label>${esc(label)}</label><select data-f="${name}">${options.map(([v, l]) => `<option value="${esc(v)}" ${v === value ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></div>`;
export const area = (label: string, name: string, value: unknown, ph = "") =>
  `<div class="field wide"><label>${esc(label)}</label><textarea data-f="${name}" placeholder="${esc(ph)}">${esc(value)}</textarea></div>`;

export function pickFile(accept = "image/*", multiple = false): Promise<File[]> {
  return new Promise((res) => {
    const i = document.createElement("input"); i.type = "file"; i.accept = accept; i.multiple = multiple;
    i.onchange = () => res([...(i.files || [])]); i.click();
  });
}
export function download(blob: Blob, name: string) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 8000);
}
export const csv = (rows: (string | number)[][]) => rows.map((r) => r.map((c) => { const s = String(c ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(",")).join("\r\n") + "\r\n";

/** Redraw guard: replacing the DOM can blur a field, whose change handler may ask to redraw again; defer that one. */
export function guarded(fn: () => void): () => void {
  let busy = false;
  const g = () => { if (busy) { setTimeout(g, 0); return; } busy = true; try { fn(); } finally { busy = false; } };
  return g;
}
