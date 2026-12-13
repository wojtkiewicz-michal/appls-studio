// Mirrors: the canvas is a wall of small flat mirrors reflecting the image. Each mirror tilts a little
// in 3D, so the reflection breaks at its edges. A tilt of θ turns the reflected ray by 2θ, so the image in
// a mirror shifts by about D·tan 2θ; the tilt is therefore set from the wanted shift (share of mirror size).
import type { Params } from "../model";
import type { Effect, ParamDef, Scene, Source } from "./types";

const CENTRE = ["focus", "ripple", "vortex"];
const DIRM = ["wave", "ramp", "checker"];
type P = Params & Record<string, any>;

const pct = (v: number) => (v * 100).toFixed(2) + "%";

export const PARAMS: ParamDef[] = [
  { g: "Mirrors", k: "sub", l: "Subdivision", t: "sel", o: [["grid", "Grid"], ["split", "Random split"], ["jitter", "Irregular quads"]], d: "grid" },
  { g: "Mirrors", k: "cols", l: "Columns", min: 1, max: 80, st: 1, d: 4, w: (p) => p.sub !== "split" },
  { g: "Mirrors", k: "square", l: "Square mirrors (rows follow columns)", t: "check", d: false, w: (p) => p.sub !== "split" },
  { g: "Mirrors", k: "rows", l: "Rows", min: 1, max: 80, st: 1, d: 6, w: (p) => p.sub !== "split" && !p.square },
  { g: "Mirrors", k: "jit", l: "Corner wander", min: 0, max: 0.42, st: 0.005, d: 0.25, w: (p) => p.sub === "jitter" },
  { g: "Mirrors", k: "smin", l: "Smallest mirror (share of short side)", min: 0.02, max: 0.5, st: 0.005, d: 0.07, w: (p) => p.sub === "split" },
  { g: "Mirrors", k: "sdepth", l: "Split depth", min: 1, max: 12, st: 1, d: 7, w: (p) => p.sub === "split" },
  { g: "Mirrors", k: "schance", l: "Split chance", min: 0, max: 1, st: 0.01, d: 0.8, w: (p) => p.sub === "split" },
  { g: "Mirrors", k: "svar", l: "Off-centre cuts", min: 0, max: 0.45, st: 0.01, d: 0.3, w: (p) => p.sub === "split" },
  { g: "Mirrors", k: "gap", l: "Gap between mirrors", min: 0, max: 0.03, st: 0.0005, d: 0.002, f: pct },
  { g: "Mirrors", k: "outline", l: "Outline each mirror", t: "check", d: false },
  { g: "Mirrors", k: "olw", l: "Outline width", min: 0.0005, max: 0.01, st: 0.0005, d: 0.0015, f: pct, w: (p) => !!p.outline },
  { g: "Mirrors", k: "olc", l: "Outline colour", t: "color", d: "#e8e8e8", w: (p) => !!p.outline },

  { g: "Rotation", k: "rot", l: "Rotation", t: "sel", o: [["2", "Tilt only, 2 axes"], ["3", "Full 3D: tilt, spin and depth"]], d: "2" },
  { g: "Rotation", k: "shift", l: "Reflection shift, up to (share of mirror size)", min: 0, max: 1.5, st: 0.01, d: 0.35, h: "Below about 0.5 every mirror keeps part of the subject." },
  { g: "Rotation", k: "dist", l: "Reflection distance", min: 0.1, max: 5, st: 0.01, d: 1.5, h: "Low: steep tilts, mirrors visibly foreshortened. High: nearly flat mirrors, pure shift." },
  { g: "Rotation", k: "persp", l: "Perspective (0 = seen straight on)", min: 0, max: 1, st: 0.01, d: 0.25 },
  { g: "Rotation", k: "spin", l: "Spin in its own plane, up to", min: 0, max: 45, st: 0.5, d: 6, u: "°", w: (p) => p.rot === "3", h: "Spin changes only the outline: a flat mirror turned in its plane reflects the same image." },
  { g: "Rotation", k: "depth", l: "Depth offset, up to", min: 0, max: 0.15, st: 0.001, d: 0.02, w: (p) => p.rot === "3", h: "Visible with perspective above 0." },
  { g: "Rotation", k: "x3", l: "Spin and depth follow", t: "sel", o: [["random", "Random"], ["pattern", "The pattern"]], d: "random", w: (p) => p.rot === "3" },
  { g: "Rotation", k: "shade", l: "Darken tilted mirrors", min: 0, max: 1, st: 0.01, d: 0.3 },

  { g: "Pattern", k: "mode", l: "Relationship between mirrors", t: "sel", o: [["random", "Random"], ["noise", "Smooth field"], ["focus", "Focus point (Fresnel)"], ["wave", "Wave"], ["ripple", "Ripple from a point"], ["vortex", "Vortex"], ["ramp", "Ramp"], ["checker", "Alternating"], ["image", "From the image"]], d: "random" },
  { g: "Pattern", k: "amt", l: "Strength (negative reverses)", min: -1, max: 1, st: 0.01, d: 1 },
  { g: "Pattern", k: "minMag", l: "Least tilt", min: 0, max: 1, st: 0.01, d: 0.3, w: (p) => p.mode === "random" },
  { g: "Pattern", k: "jitter", l: "Random on top", min: 0, max: 1, st: 0.01, d: 0, w: (p) => p.mode !== "random" },
  { g: "Pattern", k: "imode", l: "Use", t: "sel", o: [["grad", "Brightness slope (tilt downhill)"], ["contour", "Contours (tilt along edges)"], ["bright", "Brightness (more tilt in lights)"]], d: "contour", w: (p) => p.mode === "image" },
  { g: "Pattern", k: "cx", l: "Centre, across", min: -0.5, max: 0.5, st: 0.005, d: 0, w: (p) => CENTRE.includes(p.mode as string), h: "Or drag on the image." },
  { g: "Pattern", k: "cy", l: "Centre, up and down", min: -0.5, max: 0.5, st: 0.005, d: 0, w: (p) => CENTRE.includes(p.mode as string) },
  { g: "Pattern", k: "dir", l: "Direction", min: 0, max: 360, st: 1, d: 30, u: "°", w: (p) => DIRM.includes(p.mode as string) || (p.mode === "image" && p.imode === "bright") },
  { g: "Pattern", k: "wl", l: "Wavelength (canvas heights)", min: 0.05, max: 3, st: 0.01, d: 0.6, w: (p) => ["wave", "ripple", "vortex", "checker"].includes(p.mode as string) },
  { g: "Pattern", k: "wmode", l: "Mirrors tilt", t: "sel", o: [["along", "Along the wave"], ["across", "Across the wave"]], d: "along", w: (p) => p.mode === "wave" },
  { g: "Pattern", k: "nscale", l: "Field scale", min: 0.2, max: 10, st: 0.05, d: 2, w: (p) => p.mode === "noise" },
  { g: "Pattern", k: "phase", l: "Phase", min: 0, max: 1, st: 0.005, d: 0, h: "The moment shown in stills; Play moves it on." },

  { g: "Motion", k: "speed", l: "Speed (cycles per second)", min: 0, max: 1, st: 0.005, d: 0.1 },
  { g: "Motion", k: "length", l: "Video length", min: 2, max: 60, st: 1, d: 10, u: " s" },

  { g: "Image", k: "fit", l: "Fit", t: "sel", o: [["cover", "Fill the canvas"], ["contain", "Whole image"]], d: "cover" },
  { g: "Image", k: "zoom", l: "Zoom", min: 0.5, max: 4, st: 0.01, d: 1 },
  { g: "Image", k: "ox", l: "Move sideways", min: -1, max: 1, st: 0.005, d: 0 },
  { g: "Image", k: "oy", l: "Move up and down", min: -1, max: 1, st: 0.005, d: 0 },
  { g: "Image", k: "edge", l: "Beyond the image edge", t: "sel", o: [["mirror", "Mirror the image"], ["clamp", "Stretch the edge pixels"], ["bg", "Background colour"]], d: "mirror" },
  { g: "Image", k: "exp", l: "Exposure", min: -2, max: 2, st: 0.01, d: 0, u: " EV" },
  { g: "Image", k: "con", l: "Contrast", min: 0.3, max: 2.5, st: 0.01, d: 1 },
  { g: "Image", k: "sat", l: "Saturation", min: 0, max: 2, st: 0.01, d: 1 },
  { g: "Image", k: "mono", l: "Black and white", t: "check", d: false },
  { g: "Image", k: "inv", l: "Invert", t: "check", d: false },

  { g: "Canvas", k: "aspect", l: "Format", t: "sel", o: [["image", "Same as the image"], ["1", "1:1"], ["0.8", "4:5"], ["0.75", "3:4"], ["0.6667", "2:3"], ["0.7071", "A-series"], ["0.5625", "9:16"]], d: "image" },
  { g: "Canvas", k: "orient", l: "Orientation", t: "sel", o: [["p", "Portrait"], ["l", "Landscape"]], d: "p", w: (p) => p.aspect !== "image" && p.aspect !== "1" },
  { g: "Canvas", k: "bg", l: "Background and gaps", t: "color", d: "#0d0d0f" },
];

const PRESETS: Effect["presets"] = {
  shards: { label: "Subtle shards (random)", values: { sub: "grid", cols: 4, rows: 6, mode: "random", shift: 0.32, minMag: 0.35, dist: 1.5 } },
  fresnel: { label: "Fresnel focus", values: { sub: "grid", cols: 10, square: true, mode: "focus", shift: 0.6, jitter: 0.05, gap: 0.0015, dist: 1.2 } },
  ripple: { label: "Ripple", values: { sub: "grid", cols: 18, square: true, mode: "ripple", wl: 0.35, shift: 0.55, gap: 0.001 } },
  wave: { label: "Wave sweep", values: { sub: "jitter", cols: 12, rows: 16, jit: 0.28, mode: "wave", wl: 0.8, dir: 20, shift: 0.5 } },
  shatter: { label: "Shattered, full 3D", values: { sub: "split", smin: 0.05, sdepth: 8, schance: 0.88, svar: 0.35, mode: "random", rot: "3", spin: 8, depth: 0.03, persp: 0.35, shift: 0.45, minMag: 0.25 } },
  contour: { label: "Following the image", values: { sub: "grid", cols: 26, square: true, mode: "image", imode: "contour", shift: 0.6, jitter: 0.1, gap: 0.001 } },
};

// ------------------------------------------------------------------ helpers
const TAU = Math.PI * 2;
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash(i: number, j: number, s: number) {
  let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(s, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function vnoise(x: number, y: number, s: number) {
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(i, j, s), b = hash(i + 1, j, s), c = hash(i, j + 1, s), d = hash(i + 1, j + 1, s), ab = a + (b - a) * u, cd = c + (d - c) * u;
  return (ab + (cd - ab) * v) * 2 - 1;
}
export const hex3 = (h: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(String(h).slice(i, i + 2), 16) / 255) as [number, number, number];

type Pt = [number, number];
interface Tile { pts: Pt[]; c: Pt; size: number; ix: number; iy: number; r: number[]; g: Pt; l: number }

function inset(pts: Pt[], d: number): Pt[] | null {
  if (d <= 0) return pts;
  const n = pts.length;
  let a2 = 0;
  for (let i = 0; i < n; i++) a2 += pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1];
  const sg = a2 > 0 ? 1 : -1, L: number[][] = [];
  for (let i = 0; i < n; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % n], ex = bx - ax, ey = by - ay, l = Math.hypot(ex, ey) || 1;
    L.push([ax - (sg * ey * d) / l, ay + (sg * ex * d) / l, ex, ey]);
  }
  const o: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const [px, py, dx, dy] = L[(i + n - 1) % n], [qx, qy, ex, ey] = L[i], den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-12) return null;
    const t = ((qx - px) * ey - (qy - py) * ex) / den;
    o.push([px + dx * t, py + dy * t]);
  }
  let b2 = 0;
  for (let i = 0; i < n; i++) b2 += o[i][0] * o[(i + 1) % n][1] - o[(i + 1) % n][0] * o[i][1];
  return b2 * a2 > 0 ? o : null;
}

function rod(p: number[], k: number[], cs: number, sn: number) {
  const kp = k[0] * p[0] + k[1] * p[1] + k[2] * p[2];
  const cx = k[1] * p[2] - k[2] * p[1], cy = k[2] * p[0] - k[0] * p[2], cz = k[0] * p[1] - k[1] * p[0];
  return [p[0] * cs + cx * sn + k[0] * kp * (1 - cs), p[1] * cs + cy * sn + k[1] * kp * (1 - cs), p[2] * cs + cz * sn + k[2] * kp * (1 - cs)];
}

// ------------------------------------------------------------------ the effect
function aspectOf(p: P, src: Source) {
  if (p.aspect === "image") return src.w / src.h;
  const r = +p.aspect;
  return p.orient === "l" ? 1 / r : r;
}

function imgRect(p: P, src: Source, A: number) {
  const ia = src.w / src.h;
  let w: number, h: number;
  if ((p.fit === "cover") === ia > A) { h = 1; w = ia; } else { w = A; h = A / ia; }
  w *= p.zoom; h *= p.zoom;
  return { cx: (p.ox * A) / 2, cy: -p.oy * 0.5, w, h };
}

const GEO = ["sub", "cols", "rows", "square", "jit", "smin", "sdepth", "schance", "svar", "aspect", "orient", "fit", "zoom", "ox", "oy"];
let cacheKey = "";
let cacheSrc: Source | null = null;
let tiles: Tile[] = [];

function buildTiles(p: P, seed: number, src: Source, A: number) {
  const R = rng(seed * 7919 + 3), hx = A / 2, out: Tile[] = [];
  const cols = Math.round(p.cols), rows = p.square ? Math.max(1, Math.round(cols / A)) : Math.round(p.rows);
  const add = (pts: Pt[], ix: number, iy: number) => {
    let cx = 0, cy = 0, ar = 0;
    for (const q of pts) { cx += q[0]; cy += q[1]; }
    for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; ar += a[0] * b[1] - b[0] * a[1]; }
    out.push({ pts, c: [cx / pts.length, cy / pts.length], size: Math.sqrt(Math.abs(ar) / 2), ix, iy, r: Array.from({ length: 8 }, R), g: [0, 0], l: 0 });
  };
  if (p.sub === "split") {
    const mn = p.smin * Math.min(A, 1);
    const rec = (x0: number, y0: number, x1: number, y1: number, d: number) => {
      const w = x1 - x0, h = y1 - y0;
      if (d < p.sdepth && Math.max(w, h) >= 2 * mn && (d < 1 || R() < p.schance)) {
        const vert = w > h ? R() < 0.8 : R() < 0.2, L = vert ? w : h, f = 0.5 + (R() * 2 - 1) * p.svar, cut = Math.min(L - mn, Math.max(mn, L * f));
        if (vert && w >= 2 * mn) { rec(x0, y0, x0 + cut, y1, d + 1); rec(x0 + cut, y0, x1, y1, d + 1); return; }
        if (!vert && h >= 2 * mn) { rec(x0, y0, x1, y0 + cut, d + 1); rec(x0, y0 + cut, x1, y1, d + 1); return; }
      }
      add([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], Math.floor((x0 + hx) / mn), Math.floor((y0 + 0.5) / mn));
    };
    rec(-hx, -0.5, hx, 0.5, 0);
  } else {
    const G: Pt[][] = [], cw = A / cols, ch = 1 / rows, j = p.sub === "jitter" ? p.jit : 0;
    for (let y = 0; y <= rows; y++) {
      G.push([]);
      for (let x = 0; x <= cols; x++) {
        let px = -hx + x * cw, py = -0.5 + y * ch;
        if (j) { if (x > 0 && x < cols) px += (R() * 2 - 1) * j * cw; if (y > 0 && y < rows) py += (R() * 2 - 1) * j * ch; }
        G[y].push([px, py]);
      }
    }
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) add([G[y][x], G[y][x + 1], G[y + 1][x + 1], G[y + 1][x]], x, y);
  }
  // brightness slope at each mirror, for "From the image"
  const r = imgRect(p, src, A);
  const lum = (x: number, y: number) => {
    if (!src.lum) return 0;
    const u = Math.min(1, Math.max(0, (x - r.cx) / r.w + 0.5)), v = Math.min(1, Math.max(0, 1 - ((y - r.cy) / r.h + 0.5)));
    return src.lum[Math.min(src.lh - 1, Math.floor(v * src.lh)) * src.lw + Math.min(src.lw - 1, Math.floor(u * src.lw))];
  };
  let mx = 1e-6;
  for (const t of out) {
    const e = Math.max(0.004, t.size * 0.5), [x, y] = t.c;
    t.g = [(lum(x + e, y) - lum(x - e, y)) / (2 * e), (lum(x, y + e) - lum(x, y - e)) / (2 * e)];
    t.l = lum(x, y);
    mx = Math.max(mx, Math.hypot(t.g[0], t.g[1]));
  }
  for (const t of out) { t.g[0] /= mx; t.g[1] /= mx; }
  tiles = out;
}

/** Shift direction and size (|v| ≤ 1) for one mirror at pattern phase ph. */
function field(p: P, t: Tile, ph: number, A: number, seed: number): Pt {
  const q0 = t.c, r = t.r, c: Pt = [p.cx * A, p.cy], a = (p.dir * Math.PI) / 180, d: Pt = [Math.cos(a), Math.sin(a)];
  let v: Pt = [0, 0];
  switch (p.mode) {
    case "random": {
      const an = TAU * r[0] + 0.7 * Math.sin(TAU * (ph * 0.5 + r[2])), m = (p.minMag + (1 - p.minMag) * r[1]) * (0.8 + 0.2 * Math.sin(TAU * (ph * 0.37 + r[3])));
      v = [Math.cos(an) * m, Math.sin(an) * m];
      break;
    }
    case "noise": {
      const k = p.nscale;
      v = [1.6 * vnoise(q0[0] * k + ph * 0.8, q0[1] * k - ph * 0.5, seed), 1.6 * vnoise(q0[0] * k + 71.3 - ph * 0.6, q0[1] * k + 13.7 + ph * 0.7, seed + 1)];
      break;
    }
    case "focus": {
      const q = [q0[0] - c[0], q0[1] - c[1]], Rm = Math.hypot(A / 2 + Math.abs(c[0]), 0.5 + Math.abs(c[1])), m = Math.cos(TAU * ph);
      v = [(-q[0] / Rm) * m, (-q[1] / Rm) * m];
      break;
    }
    case "wave": {
      const s = Math.sin(TAU * ((q0[0] * d[0] + q0[1] * d[1]) / p.wl - ph)), u = p.wmode === "along" ? d : [-d[1], d[0]];
      v = [u[0] * s, u[1] * s];
      break;
    }
    case "ripple": {
      const q = [q0[0] - c[0], q0[1] - c[1]], rr = Math.hypot(q[0], q[1]) || 1e-6, s = Math.sin(TAU * (rr / p.wl - ph));
      v = [(q[0] / rr) * s, (q[1] / rr) * s];
      break;
    }
    case "vortex": {
      const q = [q0[0] - c[0], q0[1] - c[1]], rr = Math.hypot(q[0], q[1]) || 1e-6, m = 1 - Math.exp(-rr / (p.wl * 0.5)), an = Math.atan2(q[1], q[0]) + Math.PI / 2 + TAU * ph * 0.25;
      v = [Math.cos(an) * m, Math.sin(an) * m];
      break;
    }
    case "ramp": {
      const e = (Math.abs(d[0]) * A) / 2 + Math.abs(d[1]) * 0.5, f = ((q0[0] * d[0] + q0[1] * d[1]) / e + 1) / 2, g = (((f + ph) % 1) + 1) % 1;
      v = [d[0] * g, d[1] * g];
      break;
    }
    case "checker": {
      const ix = p.sub === "grid" ? t.ix : Math.floor((q0[0] + A / 2) / p.wl), iy = p.sub === "grid" ? t.iy : Math.floor((q0[1] + 0.5) / p.wl);
      const s = ((ix + iy) & 1 ? 1 : -1) * Math.cos(TAU * ph);
      v = [d[0] * s, d[1] * s];
      break;
    }
    case "image": {
      const m = Math.cos(TAU * ph);
      if (p.imode === "grad") v = [-t.g[0] * m, -t.g[1] * m];
      else if (p.imode === "contour") v = [-t.g[1] * m, t.g[0] * m];
      else v = [d[0] * t.l * m, d[1] * t.l * m];
      break;
    }
  }
  if (p.mode !== "random") {
    v = [v[0] * p.amt, v[1] * p.amt];
    if (p.jitter) {
      const an = TAU * r[4] + 0.6 * Math.sin(TAU * (ph * 0.5 + r[5])), m = p.jitter * (0.4 + 0.6 * r[1]);
      v = [v[0] + Math.cos(an) * m, v[1] + Math.sin(an) * m];
    }
  }
  const L = Math.hypot(v[0], v[1]);
  if (L > 1) v = [v[0] / L, v[1] / L];
  if (p.mode === "random") v = [v[0] * p.amt, v[1] * p.amt];
  return v;
}

export const mirrors: Effect = {
  id: "mirrors",
  name: "Mirrors",
  params: PARAMS,
  presets: PRESETS,
  presetGroups: ["Mirrors", "Rotation", "Pattern"],
  aspect: (p, src) => aspectOf(p as P, src),
  handle: (p) => (CENTRE.includes(p.mode as string) ? { kx: "cx", ky: "cy" } : null),

  scene(params, seed, src, time, flat): Scene {
    const p = params as P;
    const A = aspectOf(p, src);
    const key = JSON.stringify([seed, A, ...GEO.map((k) => p[k])]);
    if (key !== cacheKey || src !== cacheSrc) { buildTiles(p, seed, src, A); cacheKey = key; cacheSrc = src; }
    const ph = p.phase + time * p.speed;
    const sh = Math.min(A, 1), gap = p.gap * sh, olw = p.olw * sh, D = p.dist;
    const thMax = 0.5 * Math.atan(Math.max(1e-6, p.shift) / D) || 1;
    const vb: number[] = [], lb: number[] = [];
    for (const t of tiles) {
      const v = flat ? [0, 0] : field(p, t, ph, A, seed);
      const m = Math.hypot(v[0], v[1]), th = 0.5 * Math.atan((m * p.shift * t.size) / D), u = m > 1e-9 ? [v[0] / m, v[1] / m] : [1, 0];
      let spin = 0, pz = 0;
      if (p.rot === "3" && !flat) {
        if (p.x3 === "random") { spin = (t.r[6] * 2 - 1) * ((p.spin * Math.PI) / 180) * (1 + 0.25 * Math.sin(TAU * (ph * 0.5 + t.r[7]))); pz = (t.r[7] * 2 - 1) * p.depth; }
        else { spin = Math.sign(v[0] + 1e-9) * m * ((p.spin * Math.PI) / 180); pz = m * p.depth; }
      }
      const k = [-u[1], u[0], 0], cs = Math.cos(th), sn = Math.sin(th), n = [sn * u[0], sn * u[1], cs], sc = Math.cos(spin), ss = Math.sin(spin);
      const shade = 1 - p.shade * 0.45 * Math.min(1, th / thMax), c = t.c;
      const W = (pts: Pt[]) => pts.map(([x, y]) => {
        const lx = x - c[0], ly = y - c[1];
        const w = rod([lx * sc - ly * ss, lx * ss + ly * sc, 0], k, cs, sn);
        return [c[0] + w[0], c[1] + w[1], w[2] + pz];
      });
      const outer = inset(t.pts, gap / 2);
      if (!outer) continue;
      const Pw = W(outer);
      const push = (arr: number[], q: number[], e: number) => arr.push(q[0] + n[0] * e, q[1] + n[1] * e, q[2] + n[2] * e, n[0], n[1], n[2], shade);
      for (let i = 1; i < Pw.length - 1; i++) { push(vb, Pw[0], 0); push(vb, Pw[i], 0); push(vb, Pw[i + 1], 0); }
      if (p.outline) {
        const inn = inset(outer, olw);
        if (inn) {
          const Q = W(inn), N = Pw.length, e = 1e-4;
          for (let i = 0; i < N; i++) {
            const a = Pw[i], b = Pw[(i + 1) % N], ai = Q[i], bi = Q[(i + 1) % N];
            push(lb, a, e); push(lb, b, e); push(lb, bi, e); push(lb, a, e); push(lb, bi, e); push(lb, ai, e);
          }
        }
      }
    }
    const r = imgRect(p, src, A);
    return {
      aspect: A,
      tris: new Float32Array(vb),
      lines: new Float32Array(lb),
      count: tiles.length,
      u: {
        F: p.persp > 0 ? 1.4 / p.persp : 1e5, D, imgC: [r.cx, r.cy], imgS: [r.w, r.h],
        edge: p.edge === "clamp" ? 1 : p.edge === "bg" ? 2 : 0,
        exp: p.exp, con: p.con, sat: p.sat, mono: !!p.mono, inv: !!p.inv, bg: hex3(p.bg), olc: hex3(p.olc),
      },
    };
  },
};
