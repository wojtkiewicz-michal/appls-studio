import "../../../shared/theme";
// APPLS Image: image effects for print and video. Same shell as APPLS Generative (Projects / Studio,
// inspector, variations, export sheet), with a WebGL renderer in place of the sketch runner.
import "./styles.css";
import type { Params, Project, Variation } from "./model";
import { mirrors as effect } from "./effects/mirrors";
import { defaults, type ParamDef, type Scene, type Source } from "./effects/types";
import { Renderer } from "./render/gl";
import { imageStore, requestPersistence, store } from "./store";
import { cleanName, newProject, tagOf } from "./project";
import { clear, h, overlay, select, slider, toggle } from "./ui/dom";
import { renderGallery } from "./ui/gallery";
import { openExport } from "./ui/exportSheet";
import { stillSize } from "./export/still";

const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const DEF = defaults(effect.params);
const STAGE: [number, number, number] = [11 / 255, 11 / 255, 11 / 255];

// ------------------------------------------------------------------ state
let project!: Project;
let src: Source = { w: 1, h: 1, lum: null, lw: 0, lh: 0 };
let tex = { tw: 0, th: 0 };
let srcThumb = "";
let time = 0;
let playing = false;
let comparing = false;
let dirty = true;
let lastTick = 0;
let lastScene: Scene | null = null;
const view = { k: 1, px: 0, py: 0 }; // zoom relative to fit, pan in css px

// ------------------------------------------------------------------ layout
const app = document.getElementById("app")!;
const modeBtns = {
  gallery: h("button", { onclick: () => setMode("gallery") }, "Projects"),
  studio: h("button", { onclick: () => setMode("studio") }, "Studio"),
};
const modeSeg = h("div", { class: "seg", role: "group", "aria-label": "View" }, [modeBtns.gallery, modeBtns.studio]);
const nameInput = h("input", { class: "pname", "aria-label": "Project name", spellcheck: "false", autocomplete: "off" }) as HTMLInputElement;
const varLabel = h("span", { class: "varlabel muted" }, "");
const tagLabel = h("span", { class: "ptag mono muted", title: "Created" }, "");
const newBtn = h("button", { class: "btn primary" }, "New project");
const statusEl = h("span", { class: "muted hide-sm statusmsg", style: "font-size:12px" }, "");
const exportBtn = h("button", { class: "btn primary" }, "Export");
const effectLabel = h("span", { class: "label hide-sm" }, effect.name);
const toastEl = h("div", { class: "toast", role: "status", "aria-live": "polite" });
const studioOnly = [tagLabel, nameInput, varLabel, effectLabel, exportBtn];
const galleryOnly = [newBtn];
const header = h("header", { class: "top" }, [
  h("a", { class: "brand studio-back", href: "../", title: "Back to Studio" }, "← STUDIO / IMAGE"),
  h("span", { class: "divider" }),
  modeSeg, tagLabel, nameInput, varLabel,
  h("span", { class: "spacer" }), effectLabel, h("span", { class: "spacer" }),
  statusEl, exportBtn, newBtn,
]);

const canvas = h("canvas") as HTMLCanvasElement;
const handleEl = h("div", { class: "handle" });
const viewEl = h("div", { class: "view" }, [canvas, handleEl]);
const sheetLabel = h("span", {}, "");
const statusLine = h("div", { class: "status" }, "");
const cmpBtn = h("button", { class: "btn small", title: "Hold to see the image without the effect" }, "Hold: original");
const undoBtn = h("button", { class: "btn small", title: "Undo (Ctrl+Z)" }, "Undo");
const redoBtn = h("button", { class: "btn small", title: "Redo (Ctrl+Shift+Z)" }, "Redo");
const stage = h("section", { class: "stage", "aria-label": "Image" }, [
  h("div", { class: "bar" }, [
    sheetLabel, h("span", { class: "spacer" }), undoBtn, redoBtn, cmpBtn,
    h("button", { class: "btn small", onclick: () => fit() }, "Fit"),
    h("button", { class: "btn small", "aria-label": "Zoom out", onclick: () => zoomBy(1 / 1.4) }, "−"),
    h("button", { class: "btn small", "aria-label": "Zoom in", onclick: () => zoomBy(1.4) }, "+"),
  ]),
  viewEl,
]);
const playBtn = h("button", { class: "btn small", "aria-label": "Play" }, "Play");
const scrub = h("input", { type: "range", min: "0", max: "10", step: "0.01", value: "0", "aria-label": "Time" }) as HTMLInputElement;
const timeLabel = h("span", { class: "mono muted" }, "0.0 s");
stage.append(h("div", { class: "transport" }, [playBtn, scrub, timeLabel]), statusLine);

const inspector = h("aside", { class: "inspector", "aria-label": "Inspector" });
const workEl = h("main", { class: "work" }, [stage, inspector]);
const galleryEl = h("main", { class: "gallery", "aria-label": "Projects" });
app.append(header, workEl, galleryEl, toastEl);
const fileInput = h("input", { type: "file", accept: "image/*", style: "display:none" }) as HTMLInputElement;
const jsonInput = h("input", { type: "file", accept: ".json,application/json", style: "display:none" }) as HTMLInputElement;
document.body.append(fileInput, jsonInput);

let gl: Renderer;
try {
  gl = new Renderer(canvas);
} catch (e) {
  app.replaceChildren(h("p", { style: "padding:40px" }, (e as Error).message));
  throw e;
}

let toastT = 0;
function flash(msg: string, ms = 4000) {
  toastEl.textContent = msg;
  toastEl.classList.add("on");
  clearTimeout(toastT);
  toastT = window.setTimeout(() => toastEl.classList.remove("on"), ms);
}

// ------------------------------------------------------------------ modes
function setMode(m: "gallery" | "studio") {
  localStorage.setItem("applsimg.mode", m);
  modeBtns.gallery.classList.toggle("on", m === "gallery");
  modeBtns.studio.classList.toggle("on", m === "studio");
  workEl.style.display = m === "studio" ? "" : "none";
  galleryEl.style.display = m === "gallery" ? "" : "none";
  for (const el of studioOnly) el.style.display = m === "studio" ? "" : "none";
  for (const el of galleryOnly) el.style.display = m === "gallery" ? "" : "none";
  if (m === "gallery") { pause(); showGallery(); } else { resize(); fit(); }
}
async function showGallery() {
  if (project) await saveNow();
  await renderGallery(galleryEl, {
    currentId: () => project?.id ?? "",
    open: async (p, vid) => {
      const fresh = (await store.get(p.id)) ?? p;
      if (vid) { const v = fresh.variations?.find((x) => x.id === vid); if (v) applyVariation(fresh, v); }
      await loadProject(fresh);
      setMode("studio");
    },
    changed: (p) => { if (p && project && p.id === project.id) { project.name = p.name; nameInput.value = p.name; sizeName(); } },
  });
}

// ------------------------------------------------------------------ image source
function decode(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(blob);
    const im = new Image();
    im.onload = () => { URL.revokeObjectURL(url); res(im); };
    im.onerror = () => { URL.revokeObjectURL(url); rej(new Error("This browser cannot read that image. Try JPEG or PNG.")); };
    im.src = url;
  });
}
function setSource(im: CanvasImageSource & { width: number; height: number }, w: number, h: number) {
  tex = gl.setImage(im as TexImageSource, w, h, isIOS);
  const L = 240, k = L / Math.max(w, h), lw = Math.max(2, Math.round(w * k)), lh = Math.max(2, Math.round(h * k));
  const c = document.createElement("canvas");
  c.width = lw; c.height = lh;
  const x = c.getContext("2d", { willReadFrequently: true })!;
  x.drawImage(im, 0, 0, lw, lh);
  const d = x.getImageData(0, 0, lw, lh).data, lum = new Float32Array(lw * lh);
  for (let i = 0; i < lw * lh; i++) lum[i] = (0.2126 * d[4 * i] + 0.7152 * d[4 * i + 1] + 0.0722 * d[4 * i + 2]) / 255;
  src = { w, h, lum, lw, lh };
  const t = document.createElement("canvas"), tk = 120 / Math.max(w, h);
  t.width = Math.round(w * tk); t.height = Math.round(h * tk);
  t.getContext("2d")!.drawImage(im, 0, 0, t.width, t.height);
  srcThumb = t.toDataURL("image/jpeg", 0.8);
  dirty = true;
}
async function sampleBlob(): Promise<Blob> {
  const c = document.createElement("canvas");
  c.width = 1600; c.height = 2000;
  const x = c.getContext("2d")!;
  const g = x.createLinearGradient(0, 0, 0, 2000);
  g.addColorStop(0, "#1d2433"); g.addColorStop(1, "#07080b");
  x.fillStyle = g; x.fillRect(0, 0, 1600, 2000);
  x.strokeStyle = "#ffffff14"; x.lineWidth = 3;
  for (let i = -2000; i < 1600; i += 46) { x.beginPath(); x.moveTo(i, 2000); x.lineTo(i + 2000, 0); x.stroke(); }
  const r = x.createRadialGradient(700, 820, 60, 800, 1000, 560);
  r.addColorStop(0, "#7fa8ff"); r.addColorStop(0.7, "#2b5ce6"); r.addColorStop(1, "#1a3aa8");
  x.fillStyle = r; x.beginPath(); x.arc(800, 1000, 540, 0, 7); x.fill();
  x.strokeStyle = "#e0302a"; x.lineWidth = 14; x.stroke();
  x.fillStyle = "#f3efe6"; x.font = "600 120px Geist, sans-serif"; x.textAlign = "center"; x.fillText("SAMPLE", 800, 1820);
  return new Promise((res) => c.toBlob((b) => res(b!), "image/png"));
}
async function replaceImage(file: File) {
  try {
    const im = await decode(file);
    await imageStore.put(project.id, file);
    project.image = { name: file.name.replace(/\.[^.]+$/, ""), w: im.naturalWidth, h: im.naturalHeight, type: file.type };
    setSource(im, im.naturalWidth, im.naturalHeight);
    fit();
    renderInspector();
    scheduleSave();
    flash(`Image replaced: ${file.name} · ${im.naturalWidth} × ${im.naturalHeight}`);
  } catch (e) { flash((e as Error).message); }
}

// ------------------------------------------------------------------ view
function compRect() {
  const vw = viewEl.clientWidth, vh = viewEl.clientHeight, A = effect.aspect(project.params, src);
  let w = Math.max(10, vw - 48), hh = w / A;
  if (hh > vh - 48) { hh = Math.max(10, vh - 48); w = hh * A; }
  w *= view.k; hh *= view.k;
  return { x: (vw - w) / 2 + view.px, y: (vh - hh) / 2 + view.py, w, h: hh };
}
function resize() {
  const dpr = Math.min(2, devicePixelRatio || 1);
  const w = Math.min(4096, Math.round(viewEl.clientWidth * dpr)), hh = Math.min(4096, Math.round(viewEl.clientHeight * dpr));
  if (canvas.width !== w || canvas.height !== hh) { canvas.width = w; canvas.height = hh; }
  dirty = true;
}
function fit() { view.k = 1; view.px = 0; view.py = 0; dirty = true; }
function zoomAt(f: number, mx: number, my: number) {
  const r = compRect(), k2 = Math.min(40, Math.max(0.2, view.k * f)), g = k2 / view.k;
  // keep the point under the cursor fixed
  const vw = viewEl.clientWidth, vh = viewEl.clientHeight;
  const nx = mx - (mx - r.x) * g, ny = my - (my - r.y) * g;
  view.k = k2;
  view.px = nx - (vw - r.w * g) / 2;
  view.py = ny - (vh - r.h * g) / 2;
  dirty = true;
}
function zoomBy(f: number) { zoomAt(f, viewEl.clientWidth / 2, viewEl.clientHeight / 2); }
new ResizeObserver(() => resize()).observe(viewEl);

const pts = new Map<number, { x: number; y: number }>();
let gesture: "none" | "handle" | "pan" | "pinch" = "none";
let pinch0 = { d: 1, mx: 0, my: 0, k: 1, px: 0, py: 0 };
const local = (e: PointerEvent | WheelEvent) => { const b = viewEl.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
function setHandle(x: number, y: number) {
  const hd = effect.handle?.(project.params);
  if (!hd) return;
  const r = compRect();
  project.params[hd.kx] = Math.round(Math.max(-0.5, Math.min(0.5, (x - r.x) / r.w - 0.5)) * 1000) / 1000;
  project.params[hd.ky] = Math.round(Math.max(-0.5, Math.min(0.5, 0.5 - (y - r.y) / r.h)) * 1000) / 1000;
  dirty = true;
}
viewEl.addEventListener("pointerdown", (e) => {
  viewEl.setPointerCapture(e.pointerId);
  const p = local(e);
  pts.set(e.pointerId, p);
  if (pts.size === 1) {
    const r = compRect(), inside = p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
    gesture = effect.handle?.(project.params) && inside ? "handle" : "pan";
    if (gesture === "handle") setHandle(p.x, p.y);
  } else if (pts.size === 2) {
    const [a, b] = [...pts.values()];
    gesture = "pinch";
    pinch0 = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, k: view.k, px: view.px, py: view.py };
  }
});
viewEl.addEventListener("pointermove", (e) => {
  const prev = pts.get(e.pointerId);
  if (!prev) return;
  const p = local(e);
  pts.set(e.pointerId, p);
  if (gesture === "handle") setHandle(p.x, p.y);
  else if (gesture === "pan") { view.px += p.x - prev.x; view.py += p.y - prev.y; dirty = true; }
  else if (gesture === "pinch" && pts.size >= 2) {
    const [a, b] = [...pts.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    Object.assign(view, { k: pinch0.k, px: pinch0.px, py: pinch0.py });
    zoomAt(d / pinch0.d, pinch0.mx, pinch0.my);
    view.px += mx - pinch0.mx; view.py += my - pinch0.my;
  }
});
const endPointer = (e: PointerEvent) => {
  if (!pts.delete(e.pointerId)) return;
  if (gesture === "handle") { renderInspector(); changed(); }
  if (pts.size === 0) gesture = "none";
  else if (gesture === "pinch") gesture = "none";
};
viewEl.addEventListener("pointerup", endPointer);
viewEl.addEventListener("pointercancel", endPointer);
viewEl.addEventListener("wheel", (e) => { e.preventDefault(); const p = local(e); zoomAt(Math.exp(-e.deltaY * 0.0015), p.x, p.y); }, { passive: false });
viewEl.addEventListener("dblclick", () => fit());

// ------------------------------------------------------------------ drawing loop
const sceneAt = (t: number, flat = false) => effect.scene(project.params, project.seed, src, t, flat);
const len = () => Number(project.params.length) || 10;
function tick(now: number) {
  if (playing) {
    time += Math.min(0.1, (now - lastTick) / 1000);
    if (time > len()) time %= len();
    scrub.value = String(time);
    timeLabel.textContent = `${time.toFixed(1)} s`;
    dirty = true;
  }
  lastTick = now;
  if (dirty && project && workEl.style.display !== "none") {
    const t0 = performance.now();
    lastScene = sceneAt(time, comparing);
    const dpr = canvas.width / Math.max(1, viewEl.clientWidth);
    gl.preview(lastScene, compRect(), dpr, STAGE);
    const ms = performance.now() - t0;
    dirty = false;
    drawHandle();
    const A = lastScene.aspect, s = stillSize(A, 6000);
    sheetLabel.textContent = `${A >= 1 ? "Landscape" : "Portrait"} ${A.toFixed(3)} · 6000 px long edge = ${s.w} × ${s.h} · ${Math.round(view.k * 100)}%`;
    statusLine.replaceChildren(
      h("span", {}, `${lastScene.count} mirrors`),
      h("span", {}, project.image ? `${project.image.name} ${src.w} × ${src.h}` : ""),
      h("span", {}, tex.tw && tex.tw < src.w ? `texture ${tex.tw} × ${tex.th}` : ""),
      h("span", {}, `${ms.toFixed(1)} ms`),
    );
  }
  requestAnimationFrame(tick);
}
function drawHandle() {
  const hd = effect.handle?.(project.params);
  if (!hd) { handleEl.style.display = "none"; return; }
  const r = compRect();
  handleEl.style.display = "block";
  handleEl.style.left = `${r.x + (Number(project.params[hd.kx]) + 0.5) * r.w}px`;
  handleEl.style.top = `${r.y + (0.5 - Number(project.params[hd.ky])) * r.h}px`;
}

// ------------------------------------------------------------------ transport
function pause() { playing = false; playBtn.textContent = "Play"; }
function play() {
  if (!Number(project.params.speed)) flash("Speed is 0: raise it under Motion to see movement.");
  playing = true; playBtn.textContent = "Pause"; lastTick = performance.now();
}
playBtn.onclick = () => (playing ? pause() : play());
scrub.oninput = () => { pause(); time = parseFloat(scrub.value); timeLabel.textContent = `${time.toFixed(1)} s`; dirty = true; };
const cmpOn = (e: Event) => { e.preventDefault(); comparing = true; dirty = true; };
const cmpOff = () => { comparing = false; dirty = true; };
cmpBtn.addEventListener("pointerdown", cmpOn);
for (const ev of ["pointerup", "pointerleave", "pointercancel"]) cmpBtn.addEventListener(ev, cmpOff);

// ------------------------------------------------------------------ undo
let hist: string[] = [], fut: string[] = [], snap = "", histT = 0;
const stateStr = () => JSON.stringify({ seed: project.seed, params: project.params });
function commitHistory() {
  const s = stateStr();
  if (s === snap) return;
  hist.push(snap);
  if (hist.length > 200) hist.shift();
  fut = [];
  snap = s;
}
function restoreState(s: string) {
  const j = JSON.parse(s);
  project.seed = j.seed;
  project.params = j.params;
  snap = s;
  renderInspector();
  dirty = true;
  scheduleSave();
}
function undo() { if (!hist.length) return flash("Nothing to undo"); fut.push(snap); restoreState(hist.pop()!); }
function redo() { if (!fut.length) return flash("Nothing to redo"); hist.push(snap); restoreState(fut.pop()!); }
undoBtn.onclick = undo;
redoBtn.onclick = redo;

/** After any change to seed or parameters. */
function changed() {
  dirty = true;
  scrub.max = String(len());
  clearTimeout(histT);
  histT = window.setTimeout(commitHistory, 350);
  renderVarLabel();
  scheduleSave();
}

// ------------------------------------------------------------------ inspector
const GROUP_TITLE: Record<string, string> = { Image: "Adjust image" };
const collapsed = new Set<string>(JSON.parse(localStorage.getItem("applsimg.collapsed") || '["Motion","Image","Canvas"]'));
function section(title: string, key: string, children: (HTMLElement | null)[], extraHead?: HTMLElement) {
  const head = h("button", { class: "head shead", type: "button", "aria-expanded": String(!collapsed.has(key)) }, [h("span", { class: "label" }, title), extraHead ?? h("span", { class: "muted chev" }, collapsed.has(key) ? "+" : "–")]);
  const sec = h("section", { class: collapsed.has(key) ? "collapsed" : "" }, [head, ...children]);
  head.onclick = () => {
    if (collapsed.has(key)) collapsed.delete(key); else collapsed.add(key);
    localStorage.setItem("applsimg.collapsed", JSON.stringify([...collapsed]));
    renderInspector();
  };
  return sec;
}
function fmtVal(d: ParamDef, v: number) {
  if (d.f) return d.f(v);
  const st = d.st ?? 0.01, dp = st >= 1 ? 0 : st >= 0.1 ? 1 : st >= 0.01 ? 2 : 3;
  return v.toFixed(dp) + (d.u ?? "");
}
function control(d: ParamDef): HTMLElement[] {
  const v = project.params[d.k] ?? d.d;
  const set = (x: Params[string], redraw = false) => { project.params[d.k] = x; changed(); if (redraw) renderInspector(); };
  let el: HTMLElement;
  if (d.t === "sel") el = h("label", { class: "param" }, [h("span", { class: "row" }, [h("span", {}, d.l)]), select(d.o!, String(v), (x) => set(x, true), d.l)]);
  else if (d.t === "check") el = toggle(d.l, !!v, (x) => set(x, true));
  else if (d.t === "color") {
    const c = h("input", { type: "color", value: String(v), "aria-label": d.l }) as HTMLInputElement;
    c.oninput = () => set(c.value);
    el = h("label", { class: "toggle" }, [c, h("span", {}, d.l)]);
  } else el = slider(d.l, Number(v), d.min!, d.max!, d.st ?? 0.01, (x) => fmtVal(d, x), (x) => set(x));
  return d.h ? [el, h("span", { class: "hint" }, d.h)] : [el];
}
function groupSection(g: string) {
  const defs = effect.params.filter((d) => d.g === g && (!d.w || d.w(project.params)));
  return section(GROUP_TITLE[g] ?? g, g, defs.flatMap(control));
}
function renderInspector() {
  if (!project) return;
  const top = inspector.scrollTop;
  // source image
  const rep = h("button", { class: "btn small" }, "Replace");
  rep.onclick = () => fileInput.click();
  const srcSec = section("Source image", "Source", [
    h("div", { class: "asset" }, [
      srcThumb ? h("img", { class: "athumb", src: srcThumb, alt: "" }) : h("div", { class: "athumb" }, "—"),
      h("div", { style: "flex:1;min-width:0;display:flex;flex-direction:column" }, [
        h("span", { class: "aname" }, project.image?.name ?? "No image"),
        h("span", { class: "mono muted" }, project.image ? `${project.image.w} × ${project.image.h}` : ""),
      ]),
      rep,
    ]),
    h("span", { class: "hint" }, "Or drop an image on the window, or paste one."),
  ]);
  // presets
  const ps = select([["", "Choose a preset…"], ...Object.entries(effect.presets).map(([k, v]) => [k, v.label] as [string, string])], "", (k) => {
    if (!k) return;
    for (const d of effect.params) if (effect.presetGroups.includes(d.g)) project.params[d.k] = d.d;
    Object.assign(project.params, effect.presets[k].values);
    changed();
    renderInspector();
    flash(`Preset: ${effect.presets[k].label}`);
  }, "Preset");
  const load = h("button", { class: "btn small" }, "Load settings");
  load.onclick = () => jsonInput.click();
  const reset = h("button", { class: "btn small" }, "Reset all");
  reset.onclick = () => { project.params = { ...DEF }; changed(); renderInspector(); fit(); };
  const presetSec = section("Presets", "Presets", [ps, h("span", { class: "hint" }, "A preset resets the Mirrors, Rotation and Pattern settings; image, canvas and motion stay."), h("div", { class: "vacts" }, [load, reset])]);

  inspector.replaceChildren(srcSec, presetSec, groupSection("Mirrors"), groupSection("Rotation"), groupSection("Pattern"), seedSection(), varsSection(), groupSection("Motion"), groupSection("Image"), groupSection("Canvas"));
  inspector.scrollTop = top;
}
function seedSection() {
  const input = h("input", { class: "field mono", value: String(project.seed), inputmode: "numeric", style: "width:100%;font-size:12px", "aria-label": "Seed" }) as HTMLInputElement;
  input.onchange = () => { project.seed = parseInt(input.value, 10) || 0; changed(); };
  const rnd = h("button", { class: "btn" }, "Randomise");
  rnd.onclick = () => { project.seed = 1 + Math.floor(Math.random() * 9999); input.value = String(project.seed); changed(); };
  return section("Seed", "Seed", [h("div", { style: "display:flex;gap:8px" }, [h("div", { style: "flex:1" }, [input]), rnd])]);
}

// ---------------- variations
const stable = (v: unknown) => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
const activeVar = () => project.variations?.find((v) => v.id === project.activeVariation);
const differs = (v: Variation) => v.seed !== project.seed || stable(v.params) !== stable(project.params);
function applyVariation(p: Project, v: Variation) { p.seed = v.seed; p.params = { ...DEF, ...structuredClone(v.params) }; p.activeVariation = v.id; }
function renderVarLabel() {
  const act = activeVar();
  varLabel.textContent = act ? `/ ${act.name}${differs(act) ? " *" : ""}` : "";
}
function varsSection() {
  const act = activeVar(), modified = act ? differs(act) : false, list = project.variations ?? [];
  const kids: HTMLElement[] = [];
  if (!list.length) kids.push(h("span", { class: "muted", style: "font-size:12px" }, "Save the current seed and settings as a variation. Switch between them here; they stay inside this project."));
  else {
    const grid = h("div", { class: "vgrid" });
    for (const v of list) {
      const b = h("button", { class: "vcard" + (v.id === project.activeVariation ? " on" : ""), title: v.name }, [
        v.thumb ? h("img", { src: v.thumb, alt: "" }) : h("div", { class: "ph", style: "aspect-ratio:1" }),
        h("span", {}, v.name + (v.id === project.activeVariation && modified ? " *" : "")),
      ]);
      b.onclick = () => { applyVariation(project, v); commitHistory(); renderInspector(); renderVarLabel(); dirty = true; fit(); scheduleSave(); };
      grid.append(b);
    }
    kids.push(grid);
  }
  if (act) {
    const upd = h("button", { class: "btn small" }, "Update") as HTMLButtonElement;
    upd.disabled = !modified;
    upd.onclick = () => { Object.assign(act, { seed: project.seed, params: structuredClone(project.params), updated: Date.now(), thumb: makeThumb() }); scheduleSave(); renderInspector(); renderVarLabel(); };
    const ren = h("button", { class: "btn small" }, "Rename");
    ren.onclick = () => { const n = prompt("Variation name", act.name); if (!n?.trim()) return; act.name = n.trim(); act.updated = Date.now(); scheduleSave(); renderInspector(); renderVarLabel(); };
    const del = h("button", { class: "btn small" }, "Delete");
    del.onclick = () => {
      if (!confirm(`Delete variation “${act.name}”? The current image stays as it is.`)) return;
      project.variations = list.filter((v) => v !== act);
      project.activeVariation = undefined;
      scheduleSave(); renderInspector(); renderVarLabel();
    };
    kids.push(h("div", { class: "vacts" }, [h("span", { class: "muted", style: "font-size:12px;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" }, modified ? "Changed since saved" : act.name), upd, ren, del]));
  }
  const save = h("button", { class: "btn", style: "border-style:dashed;color:var(--text2)" }, act && modified ? "Save as new variation" : "Save current as variation");
  save.onclick = () => {
    const used = new Set(list.map((v) => v.name));
    let n = list.length + 1;
    while (used.has(`Variation ${n}`)) n++;
    const now = Date.now();
    const v: Variation = { id: crypto.randomUUID().slice(0, 8), name: `Variation ${n}`, created: now, updated: now, seed: project.seed, params: structuredClone(project.params), thumb: makeThumb() };
    project.variations = [...list, v];
    project.activeVariation = v.id;
    scheduleSave(); renderInspector(); renderVarLabel();
  };
  kids.push(save);
  return section("Variations", "Variations", kids, h("span", { class: "muted", style: "font-size:12px" }, list.length ? String(list.length) : ""));
}

// ------------------------------------------------------------------ saving
function makeThumb(): string {
  const s = sceneAt(time), { w, h: hh } = stillSize(s.aspect, 360);
  const px = gl.region(s, w, hh, 0, 0, w, hh);
  gl.freeBand();
  const c = document.createElement("canvas");
  c.width = w; c.height = hh;
  const x = c.getContext("2d")!, id = x.createImageData(w, hh);
  id.data.set(px);
  x.putImageData(id, 0, 0);
  return c.toDataURL("image/jpeg", 0.8);
}
let saveT = 0;
function scheduleSave() {
  statusEl.textContent = "Saving…";
  clearTimeout(saveT);
  saveT = window.setTimeout(saveNow, 700);
}
async function saveNow() {
  clearTimeout(saveT);
  if (!project) return;
  project.updated = Date.now();
  try { project.thumb = makeThumb(); } catch { /* keep the old one */ }
  await store.put(project);
  localStorage.setItem("applsimg.last", project.id);
  statusEl.textContent = `Saved · ${navigator.onLine ? "online" : "offline"}`;
}

// ------------------------------------------------------------------ projects
function sizeName() { nameInput.style.width = `${Math.min(28, Math.max(6, nameInput.value.length + 1))}ch`; }
nameInput.oninput = sizeName;
nameInput.onchange = () => { const n = cleanName(nameInput.value); if (n) project.name = n; nameInput.value = project.name; sizeName(); scheduleSave(); };
nameInput.onkeydown = (e) => { if (e.key === "Enter") nameInput.blur(); };

async function loadProject(p: Project) {
  pause();
  project = p;
  project.params = { ...DEF, ...project.params };
  time = 0;
  scrub.max = String(len());
  scrub.value = "0";
  timeLabel.textContent = "0.0 s";
  tagLabel.textContent = tagOf(p);
  nameInput.value = p.name;
  sizeName();
  const blob = (await imageStore.get(p.id)) ?? (await sampleBlob());
  try {
    const im = await decode(blob);
    setSource(im, im.naturalWidth, im.naturalHeight);
  } catch (e) { flash((e as Error).message); }
  hist = []; fut = []; snap = stateStr();
  renderInspector();
  renderVarLabel();
  localStorage.setItem("applsimg.last", p.id);
  fit();
  statusEl.textContent = `Saved · ${navigator.onLine ? "online" : "offline"}`;
}

async function createProject(file: Blob, name: string, params: Params, meta: { name: string; type: string }) {
  const im = await decode(file);
  const p = newProject(name, params);
  p.image = { name: meta.name, w: im.naturalWidth, h: im.naturalHeight, type: meta.type };
  await imageStore.put(p.id, file);
  await store.put(p);
  await loadProject(p);
  setMode("studio");
  await saveNow();
}

function newProjectSheet(initial?: File) {
  let file: File | null = initial ?? null;
  const prev = h("div", { class: "npimg" });
  const nameF = h("input", { class: "field", placeholder: "Name", "aria-label": "Name" }) as HTMLInputElement;
  const drawPrev = () => {
    clear(prev).append(file ? h("img", { src: URL.createObjectURL(file), alt: "" }) : h("span", { class: "muted" }, "No image yet: choose one, drop it here, or use the sample"));
    if (file && !nameF.value) nameF.value = file.name.replace(/\.[^.]+$/, "");
  };
  drawPrev();
  const pick = h("button", { class: "btn" }, "Choose image");
  const sample = h("button", { class: "link" }, "Use the sample image");
  const tmp = h("input", { type: "file", accept: "image/*", style: "display:none" }) as HTMLInputElement;
  pick.onclick = () => tmp.click();
  tmp.onchange = () => { if (tmp.files?.[0]) { file = tmp.files[0]; drawPrev(); upd(); } };
  sample.onclick = async () => { const b = await sampleBlob(); file = new File([b], "sample.png", { type: "image/png" }); if (!nameF.value) nameF.value = "Sample"; drawPrev(); upd(); };
  prev.ondragover = (e: DragEvent) => e.preventDefault();
  prev.ondrop = (e: DragEvent) => { e.preventDefault(); e.stopPropagation(); const f = e.dataTransfer?.files[0]; if (f?.type.startsWith("image/")) { file = f; drawPrev(); upd(); } };
  const aspectDef = effect.params.find((d) => d.k === "aspect")!, orientDef = effect.params.find((d) => d.k === "orient")!;
  let preset = "shards", aspect = "image", orient = "p";
  const presetSel = select([["", "Defaults"], ...Object.entries(effect.presets).map(([k, v]) => [k, v.label] as [string, string])], preset, (v) => (preset = v), "Start from");
  const orientSel = select(orientDef.o!, orient, (v) => (orient = v), "Orientation");
  const aspectSel = select(aspectDef.o!, aspect, (v) => { aspect = v; orientSel.disabled = v === "image" || v === "1"; }, "Format");
  orientSel.disabled = true;
  const body = h("div", { class: "body" }, [
    h("section", { style: "display:flex;flex-direction:column;gap:10px" }, [h("span", { class: "label" }, "Image"), prev, h("div", { style: "display:flex;gap:14px;align-items:center" }, [pick, sample])]),
    h("div", { class: "formgrid" }, [
      h("span", { class: "muted" }, "Name"), nameF,
      h("span", { class: "muted" }, "Effect"), h("span", {}, effect.name),
      h("span", { class: "muted" }, "Start from"), presetSel,
      h("span", { class: "muted" }, "Format"), aspectSel,
      h("span", { class: "muted" }, "Orientation"), orientSel,
    ]),
  ]);
  const create = h("button", { class: "btn primary" }, "Create") as HTMLButtonElement;
  const cancel = h("button", { class: "btn" }, "Cancel");
  const upd = () => (create.disabled = !file);
  upd();
  const { close } = overlay("New project", body, h("div", { class: "foot" }, [h("span", { class: "spacer" }), cancel, create]));
  cancel.onclick = close;
  create.onclick = async () => {
    if (!file) return;
    create.disabled = true;
    const params: Params = { ...DEF, ...(preset ? effect.presets[preset].values : {}), aspect, orient };
    try { await createProject(file, nameF.value || "Untitled", params, { name: file.name.replace(/\.[^.]+$/, ""), type: file.type }); close(); }
    catch (e) { flash((e as Error).message); create.disabled = false; }
  };
}
newBtn.onclick = () => newProjectSheet();

exportBtn.onclick = () => {
  const v = activeVar();
  openExport({
    project, gl, scene: (t) => sceneAt(t), stillTime: time, seconds: len(),
    variant: v && !differs(v) ? v.name : undefined, onVersion: () => scheduleSave(), pause,
  });
};

// ------------------------------------------------------------------ files in: picker, drop, paste, settings
fileInput.onchange = () => { const f = fileInput.files?.[0]; fileInput.value = ""; if (f) replaceImage(f); };
jsonInput.onchange = async () => {
  const f = jsonInput.files?.[0];
  jsonInput.value = "";
  if (!f) return;
  try {
    const j = JSON.parse(await f.text());
    if (!j.params) throw new Error();
    project.params = { ...DEF, ...j.params };
    if (typeof j.seed === "number") project.seed = j.seed;
    changed(); renderInspector(); fit();
    flash("Settings loaded");
  } catch { flash("Could not read those settings"); }
};
const inStudio = () => workEl.style.display !== "none";
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => {
  e.preventDefault();
  const f = e.dataTransfer?.files[0];
  if (!f?.type.startsWith("image/") || document.querySelector(".overlay")) return;
  if (inStudio()) replaceImage(f); else newProjectSheet(f);
});
window.addEventListener("paste", (e) => {
  const it = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith("image/"));
  const f = it?.getAsFile();
  if (!f || document.querySelector(".overlay")) return;
  if (inStudio()) replaceImage(f); else newProjectSheet(f);
});
window.addEventListener("keydown", (e) => {
  const t = e.target as HTMLElement;
  if (document.querySelector(".overlay") || !inStudio()) return;
  if ((t.tagName === "INPUT" && (t as HTMLInputElement).type !== "range") || t.tagName === "SELECT") return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
  else if (e.key === " " && t.tagName !== "BUTTON") { e.preventDefault(); if (playing) pause(); else play(); }
});
window.addEventListener("online", () => (statusEl.textContent = "Saved · online"));
window.addEventListener("offline", () => (statusEl.textContent = "Saved · offline"));
document.addEventListener("visibilitychange", () => { if (document.hidden && project) saveNow(); });

// ------------------------------------------------------------------ start
(async () => {
  requestPersistence();
  const all = await store.list();
  let p = all.find((x) => x.id === localStorage.getItem("applsimg.last")) ?? all[0];
  if (!p) {
    const b = await sampleBlob();
    const im = await decode(b);
    p = newProject("Sample", { ...DEF, ...effect.presets.shards.values });
    p.image = { name: "sample", w: im.naturalWidth, h: im.naturalHeight, type: "image/png" };
    await imageStore.put(p.id, b);
    await store.put(p);
  }
  await loadProject(p);
  setMode(localStorage.getItem("applsimg.mode") === "gallery" ? "gallery" : "studio");
  requestAnimationFrame(tick);
  if ("serviceWorker" in navigator && import.meta.env.PROD) navigator.serviceWorker.register("./sw.js").catch(() => {});
})();
