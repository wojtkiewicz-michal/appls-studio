// Sketchbook: drawing with Apple Pencil (pressure and palm rejection), mouse or finger.
// Strokes are stored as points in millimetres on the page, so a sketch exports as a plottable SVG
// (centre lines, one layer per colour) and can be sent into a Generative project as an asset.
import { getStroke } from "perfect-freehand";
import { table, newId, type Rec } from "./db";
import { store as genStore, assetStore } from "../../apps/generative/src/store";
import { fullName as genName } from "../../apps/generative/src/project";

export type Tool = "pen" | "pencil" | "marker" | "eraser";
export interface Stroke { tool: Exclude<Tool, "eraser">; color: string; size: number; sim: boolean; pts: number[] }
export interface Sketch extends Rec { name: string; w: number; h: number; strokes: Stroke[]; thumb?: string }
export const sketches = table<Sketch>("sketches");

export const PAGES = [
  { id: "inf", label: "Infinite sheet", w: 0, h: 0 },
  { id: "a4p", label: "A4 portrait", w: 210, h: 297 },
  { id: "a4l", label: "A4 landscape", w: 297, h: 210 },
  { id: "sq", label: "Square", w: 250, h: 250 },
  { id: "a3l", label: "A3 landscape", w: 420, h: 297 },
];
export const pageLabel = (s: Sketch) => PAGES.find((p) => p.w === s.w && p.h === s.h)?.label ?? `${s.w} × ${s.h} mm`;
export const isInfinite = (s: Sketch) => !s.w || !s.h;
interface Box { x: number; y: number; w: number; h: number }
/** The area to export or preview: the page, or on an infinite sheet everything drawn plus a 10 mm margin. */
export function region(sk: Sketch, strokes = sk.strokes): Box {
  if (!isInfinite(sk)) return { x: 0, y: 0, w: sk.w, h: sk.h };
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const st of strokes) { const r = st.size * OPTS[st.tool].mul; for (let i = 0; i < st.pts.length; i += 3) { x0 = Math.min(x0, st.pts[i] - r); x1 = Math.max(x1, st.pts[i] + r); y0 = Math.min(y0, st.pts[i + 1] - r); y1 = Math.max(y1, st.pts[i + 1] + r); } }
  if (!isFinite(x0)) return { x: -105, y: -74, w: 210, h: 148 };
  const m = 10; return { x: Math.floor(x0 - m), y: Math.floor(y0 - m), w: Math.ceil(x1 - x0 + 2 * m), h: Math.ceil(y1 - y0 + 2 * m) };
}
const yymmdd = (t: number) => { const d = new Date(t); return `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`; };
export const sketchTitle = (s: Sketch) => `${yymmdd(s.created)} ${s.name}`;

export async function newSketch(pageId: string, count: number): Promise<Sketch> {
  const p = PAGES.find((x) => x.id === pageId) ?? PAGES[0];
  const now = Date.now();
  const s: Sketch = { id: newId(), name: `Sketch ${count + 1}`, created: now, updated: now, w: p.w, h: p.h, strokes: [] };
  s.thumb = thumb(s);
  await sketches.save(s);
  return s;
}

// ---------------------------------------------------------------- drawing
const OPTS = {
  pen: { thinning: 0.62, smoothing: 0.55, streamline: 0.45, mul: 1, alpha: 1 },
  pencil: { thinning: 0.35, smoothing: 0.4, streamline: 0.3, mul: 0.75, alpha: 0.72 },
  marker: { thinning: 0, smoothing: 0.6, streamline: 0.55, mul: 3, alpha: 0.55 },
};
function outline(s: Stroke): number[][] {
  const o = OPTS[s.tool]; const pts: number[][] = [];
  for (let i = 0; i < s.pts.length; i += 3) pts.push([s.pts[i], s.pts[i + 1], s.pts[i + 2]]);
  return getStroke(pts, { size: s.size * o.mul, thinning: o.thinning, smoothing: o.smoothing, streamline: o.streamline, simulatePressure: s.sim, last: true });
}
function paint(ctx: CanvasRenderingContext2D, s: Stroke) {
  const ol = outline(s); if (!ol.length) return;
  ctx.globalAlpha = OPTS[s.tool].alpha; ctx.fillStyle = s.color;
  ctx.beginPath(); ctx.moveTo(ol[0][0], ol[0][1]);
  for (let i = 1; i < ol.length; i++) { const a = ol[i - 1], b = ol[i]; ctx.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); }
  ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1;
}
/** Draw the page (or region) and strokes with a given mm → px transform. */
function drawPage(ctx: CanvasRenderingContext2D, sk: Sketch, k: number, ox: number, oy: number, strokes = sk.strokes, R: Box | null = region(sk, strokes)) {
  ctx.save(); ctx.setTransform(k, 0, 0, k, ox, oy);
  if (R) { ctx.fillStyle = "#FFFFFF"; ctx.fillRect(R.x, R.y, R.w, R.h); ctx.beginPath(); ctx.rect(R.x, R.y, R.w, R.h); ctx.clip(); }
  for (const s of strokes) paint(ctx, s);
  ctx.restore();
}
function thumb(sk: Sketch): string {
  const R = region(sk); const s = 320 / Math.max(R.w, R.h); const cv = document.createElement("canvas");
  cv.width = Math.max(1, Math.round(R.w * s)); cv.height = Math.max(1, Math.round(R.h * s));
  drawPage(cv.getContext("2d")!, sk, s, -R.x * s, -R.y * s); return cv.toDataURL("image/png");
}

// ---------------------------------------------------------------- export
export function toSvg(sk: Sketch): string {
  const R = region(sk);
  const byColour = new Map<string, Stroke[]>();
  for (const s of sk.strokes) { if (!byColour.has(s.color)) byColour.set(s.color, []); byColour.get(s.color)!.push(s); }
  let n = 0;
  const layers = [...byColour].map(([col, list]) => {
    n++;
    const paths = list.map((s) => {
      let d = ""; for (let i = 0; i < s.pts.length; i += 3) d += `${i ? "L" : "M"}${s.pts[i].toFixed(2)} ${s.pts[i + 1].toFixed(2)}`;
      const avg = list.length ? s.pts.filter((_, i) => i % 3 === 2).reduce((a, b) => a + b, 0) / Math.max(1, s.pts.length / 3) : 0.5;
      const w = (s.size * OPTS[s.tool].mul * (s.sim ? 0.6 : 0.35 + avg * 0.65)).toFixed(2);
      return `<path d="${d}" stroke-width="${w}"${s.tool === "marker" ? ' stroke-opacity="0.55"' : ""}/>`;
    }).join("\n    ");
    return `  <g inkscape:groupmode="layer" inkscape:label="${n} - ${col}" stroke="${col}">\n    ${paths}\n  </g>`;
  }).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="${R.w}mm" height="${R.h}mm" viewBox="${R.x} ${R.y} ${R.w} ${R.h}" fill="none" stroke-linecap="round" stroke-linejoin="round">
  <title>${sketchTitle(sk).replace(/[<&]/g, "")}</title>
${layers}
</svg>
`;
}
export async function toPng(sk: Sketch): Promise<Blob> {
  const R = region(sk);
  const k = Math.min(300 / 25.4, Math.sqrt(16e6 / (R.w * R.h))); // 300 dpi, capped for iPad canvas limits
  const cv = document.createElement("canvas"); cv.width = Math.round(R.w * k); cv.height = Math.round(R.h * k);
  drawPage(cv.getContext("2d")!, sk, k, -R.x * k, -R.y * k);
  return new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error("PNG"))), "image/png"));
}
const fileSafe = (s: string) => s.replace(/[^A-Za-z0-9 ._-]+/g, "").trim() || "sketch";
export async function saveFile(blob: Blob, name: string) {
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare?.({ files: [file] }) && /iPad|iPhone|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) {
    try { await navigator.share({ files: [file] }); return; } catch { /* cancelled */ return; }
  }
  const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}

// ---------------------------------------------------------------- editor
const BASE_COLOURS = ["#1C1C1B", "#66635C", "#2B3F73", "#C8462B", "#2F6B3B"];
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function mountEditor(root: HTMLElement, sk: Sketch, palettes: { name: string; colors: string[] }[], toast: (m: string) => void, onExit: () => void): () => void {
  const inf = isInfinite(sk);
  let palName = localStorage.getItem("studio.sk.palette") || "";
  const palOf = () => palettes.find((p) => p.name === palName);
  const colourList = () => [...new Set((palOf()?.colors ?? BASE_COLOURS).map((c) => c.toUpperCase()))].slice(0, 12);
  const swatches = () => colourList().map((c) => `<button data-sk="col" data-v="${c}" style="background:${c}" aria-label="Colour ${c}" aria-pressed="${st.color.toUpperCase() === c}"></button>`).join("") + `<input type="color" value="${st.color}" data-sk="custom" aria-label="Other colour">`;
  const st = { tool: (localStorage.getItem("studio.sk.tool") as Tool) || "pen", color: localStorage.getItem("studio.sk.color") || "#1C1C1B", size: Number(localStorage.getItem("studio.sk.size") || 0.8) };
  root.innerHTML = `<div class="sk">
    <header class="sk-top">
      <button class="btn quiet" data-sk="exit">← Sketchbook</button>
      <input class="sk-name" aria-label="Sketch name" value="${esc(sk.name)}">
      <div class="sk-seg" role="group" aria-label="Tool">${(["pen", "pencil", "marker", "eraser"] as Tool[]).map((t) => `<button data-sk="tool" data-v="${t}" aria-pressed="${st.tool === t}">${t[0].toUpperCase() + t.slice(1)}</button>`).join("")}</div>
      <label class="sk-size m">Size <input type="range" min="0.2" max="4" step="0.1" value="${st.size}" data-sk="size" aria-label="Line size in millimetres"><span data-size>${st.size.toFixed(1)} mm</span></label>
      <select class="sk-pal" data-sk="pal" aria-label="Palette"><option value="">Base colours</option>${palettes.map((p) => `<option ${p.name === palName ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select>
      <div class="sk-cols" role="group" aria-label="Colour">${swatches()}</div>
      <span class="sk-gap"></span>
      <button class="btn quiet" data-sk="undo" aria-label="Undo">↶</button><button class="btn quiet" data-sk="redo" aria-label="Redo">↷</button>
      <button class="btn" data-sk="svg">SVG</button><button class="btn" data-sk="png">PNG</button>
      <button class="btn primary" data-sk="gen">To Generative</button>
      <button class="btn quiet danger" data-sk="delete">Delete</button>
    </header>
    <div class="sk-stage"><canvas class="sk-base"></canvas><canvas class="sk-live"></canvas></div>
    <footer class="sk-status m"><span data-st></span><span>${esc(pageLabel(sk))}${inf ? " · draw anywhere, the sheet has no edges" : ""} · Pencil draws, fingers move and zoom · Ctrl+Z undo</span></footer>
  </div>`;
  const stage = root.querySelector<HTMLElement>(".sk-stage")!;
  const base = root.querySelector<HTMLCanvasElement>(".sk-base")!, live = root.querySelector<HTMLCanvasElement>(".sk-live")!;
  const bctx = base.getContext("2d")!, lctx = live.getContext("2d")!;
  const status = root.querySelector<HTMLElement>("[data-st]")!;
  let k = 1, ox = 0, oy = 0, dpr = 1, W = 0, H = 0;
  let strokes = sk.strokes.slice(); const undo: Stroke[][] = []; const redo: Stroke[][] = [];
  let penSeen = false;

  const KMIN = inf ? 0.05 : 0.3;
  const fit = () => {
    if (inf && !strokes.length) { k = 96 / 25.4; ox = W / 2; oy = H / 2; return; } // real size, origin in the middle
    const R = inf ? region(sk, strokes) : { x: 0, y: 0, w: sk.w, h: sk.h };
    k = Math.min((W - 64) / R.w, (H - 64) / R.h, inf ? 12 : 40); ox = (W - R.w * k) / 2 - R.x * k; oy = (H - R.h * k) / 2 - R.y * k;
  };
  const css = getComputedStyle(document.documentElement);
  const gridLines = (ctx: CanvasRenderingContext2D) => {
    // millimetre-paper grid on the endless sheet: 10 mm lines, 50 mm heavier, both fading out when zoomed far out
    ctx.save(); ctx.scale(dpr, dpr); ctx.fillStyle = "#FFFFFF"; ctx.fillRect(0, 0, W, H);
    for (const [step, col] of [[10, "#EFEEEA"], [50, "#DAD8D2"]] as [number, string][]) {
      const px = step * k; if (px < 6) continue;
      ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.beginPath();
      for (let x = ((ox % px) + px) % px; x < W; x += px) { ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, H); }
      for (let y = ((oy % px) + px) % px; y < H; y += px) { ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(W, Math.round(y) + 0.5); }
      ctx.stroke();
    }
    ctx.restore(); void css;
  };
  const size = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2); W = stage.clientWidth; H = stage.clientHeight;
    for (const c of [base, live]) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); c.style.width = W + "px"; c.style.height = H + "px"; }
  };
  const render = () => {
    bctx.setTransform(1, 0, 0, 1, 0, 0); bctx.clearRect(0, 0, base.width, base.height);
    if (inf) { gridLines(bctx); drawPage(bctx, sk, k * dpr, ox * dpr, oy * dpr, strokes, null); }
    else {
      bctx.save(); bctx.scale(dpr, dpr); bctx.shadowColor = "rgba(0,0,0,.12)"; bctx.shadowBlur = 12; bctx.fillStyle = "#FFFFFF"; bctx.fillRect(ox, oy, sk.w * k, sk.h * k); bctx.restore();
      drawPage(bctx, sk, k * dpr, ox * dpr, oy * dpr, strokes);
    }
    status.textContent = `${strokes.length} strokes · ${Math.round(k * 25.4 / 96 * 100)}%`;
  };
  let saveT = 0;
  const persist = () => { clearTimeout(saveT); saveT = window.setTimeout(async () => { sk.strokes = strokes; sk.thumb = thumb(sk); await sketches.save(sk); }, 700); };
  const commit = (next: Stroke[]) => { undo.push(strokes); if (undo.length > 200) undo.shift(); redo.length = 0; strokes = next; render(); persist(); };

  // ----- input
  const toMm = (x: number, y: number) => [(x - ox) / k, (y - oy) / k];
  const ptrs = new Map<number, { x: number; y: number; type: string }>();
  let drawing: { id: number; s: Stroke } | null = null;
  let erasing: { id: number; removed: boolean; before: Stroke[] } | null = null;
  let gesture: { d: number; mx: number; my: number; k: number; ox: number; oy: number } | null = null;
  let panning: { id: number; x: number; y: number; ox: number; oy: number } | null = null;
  const local = (e: PointerEvent) => { const r = stage.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const startGesture = () => {
    const [a, b] = [...ptrs.values()]; if (!a || !b) return;
    gesture = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, k, ox, oy };
  };
  const eraseAt = (x: number, y: number) => {
    if (!erasing) return;
    const [mx, my] = toMm(x, y); const r = Math.max(2, 10 / k);
    const keep = strokes.filter((s) => { for (let i = 0; i < s.pts.length; i += 3) if (Math.hypot(s.pts[i] - mx, s.pts[i + 1] - my) < r + s.size) return false; return true; });
    if (keep.length !== strokes.length) { strokes = keep; erasing.removed = true; render(); }
  };
  const addPoint = (e: PointerEvent) => {
    if (!drawing) return;
    const evs = (e.getCoalescedEvents?.() ?? []).length ? e.getCoalescedEvents() : [e];
    for (const ev of evs) {
      const [x, y] = local(ev); const [mx, my] = toMm(x, y);
      drawing.s.pts.push(+mx.toFixed(2), +my.toFixed(2), ev.pointerType === "pen" ? +(ev.pressure || 0.5).toFixed(3) : 0.5);
    }
    lctx.setTransform(1, 0, 0, 1, 0, 0); lctx.clearRect(0, 0, live.width, live.height);
    lctx.save(); lctx.setTransform(k * dpr, 0, 0, k * dpr, ox * dpr, oy * dpr); if (!inf) { lctx.beginPath(); lctx.rect(0, 0, sk.w, sk.h); lctx.clip(); } paint(lctx, drawing.s); lctx.restore();
  };
  stage.addEventListener("pointerdown", (e) => {
    const [x, y] = local(e); ptrs.set(e.pointerId, { x, y, type: e.pointerType });
    if (e.pointerType === "pen") penSeen = true;
    const touches = [...ptrs.values()].filter((p) => p.type === "touch").length;
    if (e.pointerType === "touch" && (penSeen || touches >= 2)) {
      if (drawing && drawing.s.sim) { drawing = null; lctx.clearRect(0, 0, live.width, live.height); } // a second finger: it was a gesture, not a line
      if (touches >= 2) { panning = null; startGesture(); } else panning = { id: e.pointerId, x, y, ox, oy };
      return;
    }
    if (e.button === 1 || e.button === 2 || (e.pointerType === "mouse" && spaceDown)) { panning = { id: e.pointerId, x, y, ox, oy }; e.preventDefault(); return; }
    stage.setPointerCapture(e.pointerId);
    if (st.tool === "eraser") { erasing = { id: e.pointerId, removed: false, before: strokes }; eraseAt(x, y); return; }
    drawing = { id: e.pointerId, s: { tool: st.tool, color: st.color, size: st.size, sim: e.pointerType !== "pen", pts: [] } };
    addPoint(e);
  });
  stage.addEventListener("pointermove", (e) => {
    const p = ptrs.get(e.pointerId); if (!p) return;
    const [x, y] = local(e); p.x = x; p.y = y;
    if (gesture && ptrs.size >= 2) {
      const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const nk = Math.min(40, Math.max(KMIN, gesture.k * (d / Math.max(1, gesture.d))));
      ox = mx - (gesture.mx - gesture.ox) * (nk / gesture.k); oy = my - (gesture.my - gesture.oy) * (nk / gesture.k); k = nk; render(); return;
    }
    if (panning && panning.id === e.pointerId) { ox = panning.ox + (x - panning.x); oy = panning.oy + (y - panning.y); render(); return; }
    if (erasing && erasing.id === e.pointerId) { eraseAt(x, y); return; }
    if (drawing && drawing.id === e.pointerId) addPoint(e);
  });
  const end = (e: PointerEvent) => {
    ptrs.delete(e.pointerId);
    if (gesture && ptrs.size < 2) gesture = null;
    if (panning && panning.id === e.pointerId) panning = null;
    if (erasing && erasing.id === e.pointerId) { if (erasing.removed) { undo.push(erasing.before); redo.length = 0; persist(); } erasing = null; }
    if (drawing && drawing.id === e.pointerId) {
      const s = drawing.s; drawing = null; lctx.setTransform(1, 0, 0, 1, 0, 0); lctx.clearRect(0, 0, live.width, live.height);
      if (s.pts.length >= 3) commit([...strokes, s]);
    }
  };
  stage.addEventListener("pointerup", end); stage.addEventListener("pointercancel", end);
  stage.addEventListener("contextmenu", (e) => e.preventDefault());
  stage.addEventListener("wheel", (e) => {
    e.preventDefault(); const [x, y] = [e.offsetX, e.offsetY];
    if (e.ctrlKey || e.metaKey) { const nk = Math.min(40, Math.max(KMIN, k * Math.exp(-e.deltaY * 0.01))); ox = x - (x - ox) * (nk / k); oy = y - (y - oy) * (nk / k); k = nk; }
    else { ox -= e.deltaX; oy -= e.deltaY; }
    render();
  }, { passive: false });
  let spaceDown = false;
  const keys = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).closest("input")) return;
    if (e.key === " ") { spaceDown = e.type === "keydown"; return; }
    if (e.type !== "keydown") return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); }
    else if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); doRedo(); }
    else if (!mod) {
      const m: Record<string, Tool> = { b: "pen", p: "pencil", m: "marker", e: "eraser" };
      if (m[e.key]) setTool(m[e.key]);
      if (e.key === "0") { fit(); render(); }
      if (e.key === "[" || e.key === "]") setSize(st.size + (e.key === "]" ? 0.2 : -0.2));
    }
  };
  window.addEventListener("keydown", keys); window.addEventListener("keyup", keys);
  const doUndo = () => { const p = undo.pop(); if (!p) return; redo.push(strokes); strokes = p; render(); persist(); };
  const doRedo = () => { const n = redo.pop(); if (!n) return; undo.push(strokes); strokes = n; render(); persist(); };
  const setTool = (t: Tool) => { st.tool = t; localStorage.setItem("studio.sk.tool", t); root.querySelectorAll<HTMLElement>('[data-sk="tool"]').forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === t))); };
  const setSize = (v: number) => { st.size = Math.min(4, Math.max(0.2, +v.toFixed(1))); localStorage.setItem("studio.sk.size", String(st.size)); root.querySelector<HTMLInputElement>('[data-sk="size"]')!.value = String(st.size); root.querySelector("[data-size]")!.textContent = `${st.size.toFixed(1)} mm`; };
  const setColour = (c: string) => { st.color = c; localStorage.setItem("studio.sk.color", c); root.querySelectorAll<HTMLElement>('[data-sk="col"]').forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === c.toUpperCase()))); };

  root.querySelector<HTMLInputElement>(".sk-name")!.addEventListener("input", (e) => { sk.name = (e.target as HTMLInputElement).value.trim() || "Untitled"; persist(); });
  root.addEventListener("input", (e) => {
    const t = e.target as HTMLInputElement;
    if (t.dataset.sk === "size") setSize(+t.value);
    if (t.dataset.sk === "custom") setColour(t.value);
  });
  root.addEventListener("change", (e) => {
    const t = e.target as HTMLSelectElement; if (t.dataset.sk !== "pal") return;
    palName = t.value; localStorage.setItem("studio.sk.palette", palName);
    root.querySelector(".sk-cols")!.innerHTML = swatches();
    const first = palOf()?.colors[0]; if (first) setColour(first.toUpperCase()); else setColour(st.color);
  });
  root.addEventListener("click", async (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-sk]"); if (!b) return;
    const a = b.dataset.sk;
    if (a === "exit") { await flush(); onExit(); }
    else if (a === "tool") setTool(b.dataset.v as Tool);
    else if (a === "col") setColour(b.dataset.v!);
    else if (a === "undo") doUndo();
    else if (a === "redo") doRedo();
    else if (a === "svg") { sk.strokes = strokes; await saveFile(new Blob([toSvg(sk)], { type: "image/svg+xml" }), fileSafe(sketchTitle(sk)) + ".svg"); }
    else if (a === "png") { sk.strokes = strokes; toast("Rendering at 300 dpi…"); await saveFile(await toPng(sk), fileSafe(sketchTitle(sk)) + ".png"); }
    else if (a === "gen") { sk.strokes = strokes; await sendToGenerative(sk, toast); }
    else if (a === "delete") { if (confirm(`Delete “${sk.name}” on all devices?`)) { clearTimeout(saveT); await sketches.remove(sk.id); onExit(); } }
  });
  const flush = async () => { if (saveT) { clearTimeout(saveT); saveT = 0; sk.strokes = strokes; sk.thumb = thumb(sk); await sketches.save(sk); } };
  const ro = new ResizeObserver(() => { const first = !W; size(); if (first) fit(); render(); });
  ro.observe(stage);
  setTool(st.tool); setColour(st.color);
  return () => { ro.disconnect(); window.removeEventListener("keydown", keys); window.removeEventListener("keyup", keys); flush(); };
}

// ---------------------------------------------------------------- into Generative
async function sendToGenerative(sk: Sketch, toast: (m: string) => void) {
  const projects = await genStore.list();
  if (!projects.length) { toast("No Generative projects on this device yet."); return; }
  const bg = document.createElement("div"); bg.className = "palette-bg";
  bg.innerHTML = `<div class="palette" role="dialog" aria-modal="true" aria-label="Send to a Generative project"><label><span class="m">Add “${esc(sk.name)}” as an SVG asset to</span></label><ul>${projects.map((p, i) => `<li class="opt" data-i="${i}" role="option"><span>${esc(genName(p))}</span><span class="m muted">${new Date(p.updated).toLocaleDateString("en-GB")}</span></li>`).join("")}</ul></div>`;
  document.body.appendChild(bg);
  const close = () => bg.remove();
  bg.addEventListener("click", async (e) => {
    if (e.target === bg) return close();
    const li = (e.target as HTMLElement).closest<HTMLElement>("li.opt"); if (!li) return;
    const p = projects[+li.dataset.i!]; close();
    const name = (fileSafe(sk.name).toLowerCase().replace(/\s+/g, "-") || "sketch") + ".svg";
    const blob = new Blob([toSvg(sk)], { type: "image/svg+xml" });
    await assetStore.put({ key: `${p.id}/${name}`, projectId: p.id, name, mime: "image/svg+xml", blob, size: blob.size, updated: Date.now() });
    toast(`Added to ${genName(p)} as ${name}. In the code: s.svg('${name}')`);
  });
  document.addEventListener("keydown", function k(e) { if (e.key === "Escape") { close(); document.removeEventListener("keydown", k); } });
}
