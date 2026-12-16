// Instagram kit: carousel and reel templates, drawn the same way for the preview and for the real export,
// reels recorded to MP4 in the browser, and suggestions for the hook, caption and hashtags.
// Limits (Dec 2026): through Meta's API pictures are 4:5 to 1.91:1, at most 1440 px wide, JPEG under 8 MB;
// at most 5 hashtags per post or reel; the profile grid shows every post cropped to 3:4.

export type Ratio = "4:5" | "1:1" | "1.91:1";
export const RATIOS: Record<Ratio, number> = { "4:5": 0.8, "1:1": 1, "1.91:1": 1.91 };
export type Paper = "white" | "warm" | "black";
const PAPER: Record<Paper, { bg: string; ink: string; mute: string }> = {
  white: { bg: "#FFFFFF", ink: "#1C1C1B", mute: "#7A776F" },
  warm: { bg: "#F1EDE4", ink: "#1C1C1B", mute: "#77736A" },
  black: { bg: "#0E0E0D", ink: "#ECE9E2", mute: "#8F8B83" },
};
export const CAROUSEL = [
  { id: "plate", name: "Plate", note: "Each work centred on the sheet with wide margins and a quiet caption line." },
  { id: "offset", name: "Off-grid", note: "Works held small and off-centre, alternating corners, with a hairline and plate number in the empty space." },
  { id: "detail", name: "Detail walk", note: "The whole work, then three extreme close-ups where the ink is densest: the pen line at full size." },
  { id: "bleeddetail", name: "Bleed + details", note: "Every work full bleed, with close-ups (at least two, ×3 and ×6) spread through the carousel, each straight after its work." },
  { id: "continuous", name: "Continuous", note: "One work laid across the slides as a single strip: swiping walks along it." },
  { id: "index", name: "Index", note: "A typographic title slide listing the plates, then the works." },
  { id: "bleed", name: "Full bleed", note: "Each work fills the frame, cropped to the shape." },
] as const;
export const REEL = [
  { id: "pan", name: "Slow pan", note: "The whole sheet, a slow glide to two dense details, then back out. About 13 seconds." },
  { id: "scroll", name: "Scroll", note: "The works stacked as one tall column, the camera sinking through them." },
  { id: "sequence", name: "Sequence", note: "Each work held for two seconds on the sheet, ending on a title card." },
  { id: "asis", name: "As exported", note: "Your own video, untouched (one video only)." },
] as const;
export type CarouselId = (typeof CAROUSEL)[number]["id"];
export type ReelId = (typeof REEL)[number]["id"];

export interface Src { img: CanvasImageSource; w: number; h: number; title: string; video?: boolean; vector?: boolean; pts?: { x: number; y: number }[] }
export interface Info { title: string; line: string }
export type Draw = (x: CanvasRenderingContext2D, W: number, H: number) => void;
export type Slide = { draw: Draw } | { video: number };

// ---------------------------------------------------------------- pictures
export async function loadSrc(blob: Blob, o: { title: string; svg?: boolean; video?: boolean }): Promise<Src> {
  if (o.svg) {
    const url = URL.createObjectURL(blob); const im = new Image(); im.src = url; await im.decode(); URL.revokeObjectURL(url);
    const w = im.naturalWidth || 1200, h = im.naturalHeight || 1200;
    return { img: im, w, h, title: o.title, vector: true, video: o.video };
  }
  const bm = await createImageBitmap(blob);
  return { img: bm, w: bm.width, h: bm.height, title: o.title, video: o.video };
}
/** Fonts on the canvas are the Studio's own; wait until they are ready. */
export async function fontsReady() {
  try { await Promise.all([document.fonts.load("500 40px 'Inter Tight'"), document.fonts.load("400 20px 'IBM Plex Mono'")]); } catch { /* fall back to system faces */ }
}

const halves = new WeakMap<object, Map<number, { c: CanvasImageSource; f: number }>>();
/** A copy of the picture at about k times its size, made by halving steps so fine pen lines do not break up. */
function scaledCopy(s: Src, k: number): { c: CanvasImageSource; f: number } {
  if (s.vector || k >= 0.66) return { c: s.img, f: 1 };
  let m = halves.get(s.img as object); if (!m) { m = new Map(); halves.set(s.img as object, m); }
  const key = Math.max(1, Math.floor(Math.log2(1 / k)));
  const hit = m.get(key); if (hit) return hit;
  let c: CanvasImageSource = s.img, w = s.w, h = s.h;
  for (let i = 0; i < key; i++) {
    const cv = document.createElement("canvas"); cv.width = Math.max(1, Math.round(w / 2)); cv.height = Math.max(1, Math.round(h / 2));
    const x = cv.getContext("2d")!; x.imageSmoothingQuality = "high"; x.drawImage(c, 0, 0, cv.width, cv.height);
    c = cv; w = cv.width; h = cv.height;
  }
  const out = { c, f: w / s.w }; m.set(key, out); return out;
}
/** Draw the region (sx,sy,sw,sh) of the picture, in its own pixels, into (dx,dy,dw,dh). */
function put(x: CanvasRenderingContext2D, s: Src, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number) {
  const { c, f } = scaledCopy(s, dw / sw);
  x.imageSmoothingEnabled = true; x.imageSmoothingQuality = "high";
  x.drawImage(c, sx * f, sy * f, sw * f, sh * f, dx, dy, dw, dh);
}
const fit = (s: Src, bw: number, bh: number) => { const k = Math.min(bw / s.w, bh / s.h); return { w: s.w * k, h: s.h * k, k }; };

/** Moves a point to the centre of the ink inside a window of the given size (0..1 of the picture), for deep close-ups. */
function refine(s: Src, p: { x: number; y: number }, win: number): { x: number; y: number } {
  const N = 64, cv = document.createElement("canvas"); cv.width = N; cv.height = N; const x = cv.getContext("2d", { willReadFrequently: true })!;
  const sw = s.w * win, sh = s.h * win, sx = Math.min(Math.max(0, p.x * s.w - sw / 2), s.w - sw), sy = Math.min(Math.max(0, p.y * s.h - sh / 2), s.h - sh);
  x.drawImage(s.img, sx, sy, sw, sh, 0, 0, N, N);
  let d: Uint8ClampedArray; try { d = x.getImageData(0, 0, N, N).data; } catch { return p; }
  const lum: number[] = []; for (let i = 0; i < N * N; i++) lum.push(0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]);
  const bg = lum.slice().sort((a, b) => a - b)[Math.floor(N * N * 0.6)]; let tx = 0, ty = 0, tw = 0;
  lum.forEach((v, i) => { const w = Math.abs(v - bg); if (w > 24) { tx += (i % N) * w; ty += Math.floor(i / N) * w; tw += w; } });
  return tw ? { x: (sx + (tx / tw / N) * sw) / s.w, y: (sy + (ty / tw / N) * sh) / s.h } : p;
}
/** Where the ink is: centres (0..1) of the n densest windows, kept apart from each other. */
export function inkPoints(s: Src, n = 3): { x: number; y: number }[] {
  if (s.pts) return s.pts;
  const G = 72, gw = G, gh = Math.max(8, Math.round(G * s.h / s.w));
  const cv = document.createElement("canvas"); cv.width = gw; cv.height = gh;
  const x = cv.getContext("2d", { willReadFrequently: true })!; x.drawImage(s.img, 0, 0, gw, gh);
  let d: Uint8ClampedArray; try { d = x.getImageData(0, 0, gw, gh).data; } catch { return [{ x: .35, y: .4 }, { x: .65, y: .6 }, { x: .5, y: .5 }]; }
  const lum = new Float32Array(gw * gh); for (let i = 0; i < lum.length; i++) lum[i] = (0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]) * (d[i * 4 + 3] / 255) + 255 * (1 - d[i * 4 + 3] / 255);
  const sorted = Array.from(lum).sort((a, b) => a - b), bg = sorted[Math.floor(sorted.length * 0.6)];
  const ink = lum.map((v) => Math.abs(v - bg));
  const r = Math.max(2, Math.round(gw / 10)), cells: { x: number; y: number; v: number }[] = [];
  for (let cy = r; cy < gh - r; cy += 2) for (let cx = r; cx < gw - r; cx += 2) {
    let v = 0; for (let yy = -r; yy <= r; yy++) for (let xx = -r; xx <= r; xx++) v += ink[(cy + yy) * gw + cx + xx];
    cells.push({ x: cx / gw, y: cy / gh, v });
  }
  cells.sort((a, b) => b.v - a.v);
  const out: { x: number; y: number }[] = [], top = cells[0]?.v || 0;
  for (const c of cells) { if (c.v < top * 0.45) break; if (out.every((o) => Math.hypot(o.x - c.x, o.y - c.y) > 0.22)) out.push({ x: c.x, y: c.y }); if (out.length === n) break; }
  if (!out.length) out.push({ x: 0.5, y: 0.5 });
  while (out.length < n) out.push(out[0]); // too little ink elsewhere: go deeper into the densest place instead
  s.pts = out; return out;
}

// ---------------------------------------------------------------- type on the slides
function label(x: CanvasRenderingContext2D, text: string, px: number, X: number, Y: number, color: string, align: CanvasTextAlign = "left", mono = true) {
  x.font = mono ? `400 ${px}px 'IBM Plex Mono', ui-monospace, monospace` : `400 ${px}px 'Inter Tight', system-ui, sans-serif`;
  x.fillStyle = color; x.textAlign = align; x.textBaseline = "alphabetic"; x.fillText(text, X, Y);
}
const num = (i: number) => String(i + 1).padStart(2, "0");

// ---------------------------------------------------------------- carousel
export function carousel(tpl: CarouselId, srcs: Src[], paper: Paper, info: Info, r: number): Slide[] {
  const P = PAPER[paper];
  const bg: Draw = (x, W, H) => { x.fillStyle = P.bg; x.fillRect(0, 0, W, H); };
  const plate = (s: Src, i: number, n: number): Draw => (x, W, H) => {
    bg(x, W, H); const m = W * 0.1, cap = W * 0.06;
    const f = fit(s, W - 2 * m, H - 2 * m - cap); const dx = (W - f.w) / 2, dy = (H - cap - f.h) / 2;
    put(x, s, 0, 0, s.w, s.h, dx, dy, f.w, f.h);
    label(x, s.title || info.title, W * 0.019, m, H - m * 0.62, P.mute);
    if (n > 1) label(x, `${num(i)} / ${num(n - 1)}`, W * 0.019, W - m, H - m * 0.62, P.mute, "right");
  };
  const vids = (s: Src, i: number, make: () => Draw): Slide => (s.video ? { video: i } : { draw: make() });
  const closeUp = (s: Src, p0: { x: number; y: number }, zoom: number): Draw => (x, W, H) => {
    bg(x, W, H); const base = Math.max(W / s.w, H / s.h) * zoom; const p = refine(s, p0, Math.min(1, 2.2 / zoom)); const sw = W / base, sh = H / base;
    const sx = Math.min(Math.max(0, p.x * s.w - sw / 2), s.w - sw), sy = Math.min(Math.max(0, p.y * s.h - sh / 2), s.h - sh);
    put(x, s, sx, sy, sw, sh, 0, 0, W, H);
    const tw = W * 0.2, th = W * 0.055; x.fillStyle = P.bg; x.fillRect(0, H - th, tw, th);
    label(x, `detail ×${zoom}`, W * 0.018, W * 0.03, H - th * 0.36, P.ink);
  };
  const bleed = (s: Src): Draw => (x, W, H) => { bg(x, W, H); const k = Math.max(W / s.w, H / s.h); const sw = W / k, sh = H / k; put(x, s, (s.w - sw) / 2, (s.h - sh) / 2, sw, sh, 0, 0, W, H); };

  if (tpl === "bleed") return srcs.map((s, i) => vids(s, i, () => bleed(s)));
  if (tpl === "bleeddetail") {
    // keep room for at least two close-ups within Instagram's 10
    const stills = srcs.map((s, i) => ({ s, i })).filter((o) => !o.s.video);
    const works = srcs.slice(0, 8); if (!stills.length) return works.map((_, i) => ({ video: i }));
    const nd = Math.max(2, Math.min(10 - works.length, Math.ceil(works.length / 2)));
    const shown = stills.filter((o) => o.i < works.length);
    // which works get a close-up: spread evenly; a single work (or too few) gets several at different places
    const plan: { at: number; s: Src; k: number; z: number }[] = [];
    for (let d = 0; d < nd; d++) { const o = shown[Math.floor(((d + 0.5) * shown.length) / nd)] || shown[0]; plan.push({ at: o.i, s: o.s, k: plan.filter((q) => q.s === o.s).length, z: d % 2 === 0 ? 3 : 6 }); }
    const out: Slide[] = [];
    works.forEach((s, i) => {
      out.push(s.video ? { video: i } : { draw: bleed(s) });
      plan.filter((q) => q.at === i).forEach((q) => { const pts = inkPoints(q.s, 3); out.push({ draw: closeUp(q.s, pts[q.k % pts.length], q.z) }); });
    });
    return out.slice(0, 10);
  }
  if (tpl === "offset") return srcs.map((s, i) => vids(s, i, () => (x, W, H) => {
    bg(x, W, H); const m = W * 0.08;
    const f = fit(s, W * 0.58, H * 0.6); const left = i % 2 === 0;
    const dx = left ? m : W - m - f.w, dy = left ? H - m - f.h : m;
    put(x, s, 0, 0, s.w, s.h, dx, dy, f.w, f.h);
    const tx = left ? W - m : m, al: CanvasTextAlign = left ? "right" : "left", ty = left ? m + W * 0.03 : H - m - W * 0.05;
    x.strokeStyle = P.mute; x.lineWidth = Math.max(1, W / 1440); x.beginPath(); x.moveTo(left ? W - m - W * 0.18 : m, ty - W * 0.045); x.lineTo(left ? W - m : m + W * 0.18, ty - W * 0.045); x.stroke();
    label(x, `No. ${num(i)}`, W * 0.02, tx, ty, P.ink, al);
    label(x, s.title || info.title, W * 0.017, tx, ty + W * 0.03, P.mute, al);
  }));
  if (tpl === "detail") {
    const out: Slide[] = []; const first = srcs.findIndex((s) => !s.video);
    srcs.forEach((s, i) => {
      if (s.video) { out.push({ video: i }); return; }
      out.push({ draw: plate(s, i, srcs.length) });
      if (i !== first) return;
      const zooms = [3, 5, 8];
      inkPoints(s, 3).forEach((p0, j) => out.push({ draw: closeUp(s, p0, zooms[j]) }));
    });
    return out.slice(0, 10);
  }
  if (tpl === "continuous") {
    const s = srcs.find((v) => !v.video); if (!s) return srcs.map((_, i) => ({ video: i }));
    const k = continuousCount(s, r); // the number of slides follows the work's width; each slide is one window along it
    return Array.from({ length: k }, (_, i) => ({ draw: (x: CanvasRenderingContext2D, W: number, H: number) => {
      bg(x, W, H); const sc = Math.max((W * k) / s.w, H / s.h); const sw = W / sc, sh = H / sc, off = (s.w - sw * k) / 2;
      put(x, s, off + i * sw, (s.h - sh) / 2, sw, sh, 0, 0, W, H);
    } }));
  }
  if (tpl === "index") {
    const works = srcs.map((s, i) => vids(s, i, () => plate(s, i + 1, srcs.length + 1)));
    const cover: Draw = (x, W, H) => {
      bg(x, W, H); const m = W * 0.08;
      x.font = `500 ${W * 0.1}px 'Inter Tight', system-ui, sans-serif`; x.fillStyle = P.ink; x.textAlign = "left"; x.textBaseline = "top";
      const words = (info.title || "Untitled").split(/\s+/); let line = "", y = m; const lines: string[] = [];
      for (const w of words) { const t = line ? line + " " + w : w; if (x.measureText(t).width > W - 2 * m && line) { lines.push(line); line = w; } else line = t; }
      lines.push(line); lines.slice(0, 3).forEach((l) => { x.fillText(l, m, y); y += W * 0.105; });
      if (info.line) label(x, info.line, W * 0.02, m, y + W * 0.06, P.mute);
      const rowH = W * 0.034, top = H - m - rowH * Math.min(8, srcs.length);
      srcs.slice(0, 8).forEach((s, i) => { label(x, num(i + 1), W * 0.02, m, top + rowH * (i + 0.8), P.mute); label(x, s.title || info.title, W * 0.02, m + W * 0.08, top + rowH * (i + 0.8), P.ink, "left", false); });
      x.strokeStyle = P.mute; x.lineWidth = Math.max(1, W / 1440); x.beginPath(); x.moveTo(m, top - rowH * 0.5); x.lineTo(W - m, top - rowH * 0.5); x.stroke();
    };
    return [{ draw: cover }, ...works].slice(0, 10);
  }
  return srcs.map((s, i) => vids(s, i, () => plate(s, i, srcs.length)));
}
/** How many slides "continuous" makes at this shape. */
export function continuousCount(s: Src | undefined, r: number) { return s ? Math.min(10, Math.max(2, Math.round((s.w / s.h) / r))) : 0; }

// ---------------------------------------------------------------- reels (1080 × 1920)
export interface Reel { dur: number; draw: (x: CanvasRenderingContext2D, t: number, W: number, H: number) => void }
const ease = (t: number) => { t = Math.min(1, Math.max(0, t)); return t * t * t * (t * (t * 6 - 15) + 10); };
export function reel(tpl: ReelId, srcs: Src[], paper: Paper, info: Info): Reel {
  const P = PAPER[paper]; const stills = srcs.filter((s) => !s.video);
  const title = (x: CanvasRenderingContext2D, W: number, a: number) => { x.globalAlpha = a; label(x, info.title, W * 0.042, W * 0.08, W * 0.27, P.ink, "left", false); if (info.line) label(x, info.line, W * 0.026, W * 0.08, W * 0.27 + W * 0.055, P.mute); x.globalAlpha = 1; };
  if (tpl === "pan" && stills[0]) {
    const s = stills[0], [a, b] = inkPoints(s, 2);
    const keys = [{ t: 0, x: .5, y: .5, z: 1 }, { t: 1.6, x: .5, y: .5, z: 1 }, { t: 4.8, x: a.x, y: a.y, z: 3.4 }, { t: 6, x: a.x, y: a.y, z: 3.4 }, { t: 9.4, x: b.x, y: b.y, z: 3.4 }, { t: 10.4, x: b.x, y: b.y, z: 3.4 }, { t: 12.4, x: .5, y: .5, z: 1 }, { t: 13.5, x: .5, y: .5, z: 1 }];
    return { dur: 13.5, draw: (x, t, W, H) => {
      x.fillStyle = P.bg; x.fillRect(0, 0, W, H);
      let i = 0; while (i < keys.length - 2 && t > keys[i + 1].t) i++;
      const k0 = keys[i], k1 = keys[i + 1], u = ease((t - k0.t) / Math.max(0.001, k1.t - k0.t));
      const cx = k0.x + (k1.x - k0.x) * u, cy = k0.y + (k1.y - k0.y) * u, z = k0.z * Math.pow(k1.z / k0.z, u);
      const base = fit(s, W * 0.84, H * 0.6).k, sc = base * z;
      const mx = Math.min(1, z - 1) ; // as it zooms, the centre follows the detail
      const fx = 0.5 + (cx - 0.5) * mx, fy = 0.5 + (cy - 0.5) * mx;
      const dx = W / 2 - fx * s.w * sc, dy = H * 0.47 - fy * s.h * sc;
      // draw only what is on screen
      const sx = Math.max(0, -dx / sc), sy = Math.max(0, -dy / sc), ex = Math.min(s.w, (W - dx) / sc), ey = Math.min(s.h, (H - dy) / sc);
      if (ex > sx && ey > sy) put(x, s, sx, sy, ex - sx, ey - sy, dx + sx * sc, dy + sy * sc, (ex - sx) * sc, (ey - sy) * sc);
      title(x, W, t < 1.6 ? 1 : t > 12.2 ? ease((t - 12.2) / 0.8) : Math.max(0, 1 - (t - 1.6) / 0.6));
    } };
  }
  if (tpl === "scroll" && stills.length) {
    const colW = 0.78, gap = 0.16;
    const hs = stills.map((s) => colW * s.h / s.w); const total = hs.reduce((a, b) => a + b, 0) + gap * (stills.length - 1);
    const dur = Math.min(30, Math.max(7, 2.6 + total * 3.2));
    return { dur, draw: (x, t, W, H) => {
      x.fillStyle = P.bg; x.fillRect(0, 0, W, H);
      const start = H * 0.36, end = H * 0.5 - total * W; const u = ease((t - 1) / (dur - 2.2));
      let y = start + (end - start) * u;
      stills.forEach((s, i) => { const h = hs[i] * W; if (y + h > 0 && y < H) put(x, s, 0, 0, s.w, s.h, W * (1 - colW) / 2, y, W * colW, h); y += h + gap * W; });
      title(x, W, t < 1 ? 1 : Math.max(0, 1 - (t - 1) / 0.6));
    } };
  }
  // sequence (also the fallback)
  const hold = 2.2, fade = 0.35, end = 2.6, dur = Math.max(3.5, stills.length * hold + end);
  return { dur, draw: (x, t, W, H) => {
    x.fillStyle = P.bg; x.fillRect(0, 0, W, H);
    const i = Math.floor(t / hold);
    if (i < stills.length) {
      const s = stills[i], f = fit(s, W * 0.82, H * 0.56), a = Math.min(1, (t - i * hold) / fade, (hold * (i + 1) - t) / fade + (i === stills.length - 1 ? 1 : 0));
      x.globalAlpha = Math.max(0, a); put(x, s, 0, 0, s.w, s.h, (W - f.w) / 2, H * 0.47 - f.h / 2, f.w, f.h); x.globalAlpha = 1;
      label(x, `${num(i)} / ${num(stills.length - 1)}`, W * 0.024, W * 0.09, H * 0.47 + f.h / 2 + W * 0.07, P.mute);
    } else title(x, W, ease((t - stills.length * hold) / 0.6));
  } };
}

/** Records a reel to MP4 (H.264, with AAC sound when one is given) in real time. Chrome and Edge on the PC and Safari on the iPad can; Firefox cannot. */
export async function recordReel(r: Reel, onProgress: (m: string) => void, sound?: Blob): Promise<Blob> {
  const types = sound
    ? ["video/mp4;codecs=avc1.640028,mp4a.40.2", "video/mp4;codecs=avc1.4d0028,mp4a.40.2", "video/mp4;codecs=avc1,mp4a.40.2", "video/mp4"]
    : ["video/mp4;codecs=avc1.640028", "video/mp4;codecs=avc1.4d0028", "video/mp4;codecs=avc1", "video/mp4"];
  const mt = typeof MediaRecorder !== "undefined" ? types.find((t) => MediaRecorder.isTypeSupported(t)) : undefined;
  if (!mt) throw new Error("This browser cannot record MP4 video. Make reels in Chrome or Edge on the PC, or Safari on the iPad.");
  // Instagram takes AAC sound only; a browser that cannot say it records AAC would send Opus, which Instagram refuses
  if (sound && !/mp4a/.test(mt)) throw new Error("This browser cannot record sound in a form Instagram accepts (AAC). Make reels with sound in Chrome or Edge on the PC, or Safari on the iPad.");
  await fontsReady();
  const W = 1080, H = 1920, cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const x = cv.getContext("2d")!; r.draw(x, 0, W, H);
  const stream = cv.captureStream(30), tracks: MediaStreamTrack[] = [...stream.getVideoTracks()];
  // your own sound: played into the recording, looped if shorter than the reel, faded out at the end
  let ac: AudioContext | undefined, src: AudioBufferSourceNode | undefined, gain: GainNode | undefined;
  if (sound) {
    ac = new AudioContext();
    let buf: AudioBuffer;
    try { buf = await ac.decodeAudioData(await sound.arrayBuffer()); } catch { await ac.close(); throw new Error("Could not read that sound. Use a WAV, MP3, M4A or a video with sound."); }
    const dest = ac.createMediaStreamDestination(); gain = ac.createGain(); src = ac.createBufferSource();
    src.buffer = buf; src.loop = buf.duration < r.dur; src.connect(gain).connect(dest);
    tracks.push(...dest.stream.getAudioTracks());
  }
  const rec = new MediaRecorder(new MediaStream(tracks), { mimeType: mt, videoBitsPerSecond: 16_000_000, audioBitsPerSecond: 192_000 });
  const chunks: Blob[] = []; rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const stopped = new Promise<void>((res) => { rec.onstop = () => res(); });
  rec.start(500);
  if (ac && src && gain) { await ac.resume(); const t0 = ac.currentTime; src.start(t0); gain.gain.setValueAtTime(1, t0 + Math.max(0, r.dur - 1.2)); gain.gain.linearRampToValueAtTime(0, t0 + r.dur); }
  const t0 = performance.now();
  await new Promise<void>((res) => {
    const step = () => {
      const t = (performance.now() - t0) / 1000;
      r.draw(x, Math.min(t, r.dur), W, H);
      onProgress(`Recording the reel: ${Math.min(100, Math.round((t / r.dur) * 100))}%. Keep this tab in front.`);
      if (t < r.dur + 0.2) requestAnimationFrame(step); else res();
    };
    requestAnimationFrame(step);
  });
  rec.stop(); await stopped; stream.getTracks().forEach((tr) => tr.stop()); tracks.forEach((tr) => tr.stop());
  if (src) { try { src.stop(); } catch {} } if (ac) await ac.close();
  return new Blob(chunks, { type: "video/mp4" });
}

// ---------------------------------------------------------------- words
export interface Facts { title: string; project: string; year: string; source: string; medium: string; paper: string; sheet: string; edition: number; ap: number; tags: string[]; version: number; count: number; slides: number }
const pick = <T,>(a: T[], n: number, seed: number) => { const b = a.slice(); for (let i = b.length - 1; i > 0; i--) { seed = (seed * 9301 + 49297) % 233280; const j = Math.floor((seed / 233280) * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b.slice(0, n); };

/** Hooks: the caption's first line, the only part shown before "more". Written from the post's real facts only. */
export function hooks(f: Facts, kind: "feed" | "reel", tpl: string, seed: number): string[] {
  const gen = f.source === "generative" || /plot|pen|ink/i.test(f.medium), out: string[] = [];
  if (gen) out.push("The code wrote the rules. The pen kept breaking them.", "Made by rule, finished by accident.", "No brush, no hand on the paper. Still a drawing.");
  if (f.version > 1) out.push(`${f.version} versions. This is the one that stayed.`);
  if (/pen|ink|plot/i.test(f.medium)) out.push("Every mark here was drawn, not printed.");
  if (tpl === "detail" || tpl === "bleeddetail") out.push("From across the room, one thing. Up close, only line.", "Swipe for the line at full size.");
  if (tpl === "continuous") out.push(`One sheet over ${f.slides} frames. Swipe slowly.`);
  if (tpl === "offset" || tpl === "index") out.push("Leave room around a thing and it gets louder.");
  if (kind === "reel") out.push("Sound off. Watch the line.", "Slower than your thumb wants.");
  if (f.edition) out.push(`An edition of ${f.edition}. No two plotted quite alike.`);
  out.push("Look longer than you meant to.");
  return pick([...new Set(out)], 3, seed);
}
/** The caption body: only lines whose facts exist. */
export function body(f: Facts): string {
  const l1 = [f.title, f.year].filter(Boolean).join(", ");
  const l2 = f.medium ? [f.medium + (f.paper ? ` on ${f.paper}` : ""), f.sheet].filter(Boolean).join(", ") : f.paper ? [f.paper, f.sheet].filter(Boolean).join(", ") : "";
  const l3 = f.edition ? `Edition of ${f.edition}${f.ap ? ` + ${f.ap} AP` : ""}` : "";
  return [l1, l2, l3].filter(Boolean).join("\n");
}
const BANK = {
  generative: ["#generativeart", "#penplotter", "#plotterart", "#creativecoding", "#algorithmicart", "#codeart"],
  drawing: ["#contemporarydrawing", "#inkdrawing", "#linedrawing", "#abstractdrawing"],
  photo: ["#fineartphotography", "#blackandwhitephotography", "#urbanphotography", "#minimalphotography"],
  video: ["#generativeanimation", "#motionstudy"],
  local: ["#glasgowartist", "#scottishartist", "#glasgowart"],
};
/** Hashtag ideas, niche before broad; Instagram takes 5. The first five are the suggested set. */
export function hashtags(f: Facts, kind: "feed" | "reel", photo: boolean): string[] {
  const own = f.tags.map((t) => "#" + t.toLowerCase().replace(/[^\p{L}\p{N}_]+/gu, "")).filter((t) => t.length > 2);
  const proj = f.project && f.project !== "Unsorted" ? ["#" + f.project.toLowerCase().replace(/^\d+\s*/, "").replace(/[^\p{L}\p{N}]+/gu, "")] : [];
  const core = photo ? BANK.photo : [...BANK.generative.slice(0, 3), ...(/pen|ink|plot/i.test(f.medium) || f.source === "generative" ? BANK.drawing.slice(0, 2) : []), ...BANK.generative.slice(3)];
  const set = [...own.slice(0, 2), ...core.slice(0, 3), BANK.local[0], ...(kind === "reel" && !photo ? BANK.video : []), ...core.slice(3), ...BANK.local.slice(1), ...proj];
  return [...new Set(set)].filter((t) => t.length > 2).slice(0, 14);
}
export const tagsIn = (s: string) => s.match(/#[\p{L}\p{N}_]+/gu) || [];
