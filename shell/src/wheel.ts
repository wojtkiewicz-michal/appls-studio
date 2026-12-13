// Colour wheel: build palettes from harmony rules on a wheel (in the spirit of the old Adobe Kuler),
// then make shade presets (tint-to-shade ramps) from any colour. Both save into the Library as palettes.
// The wheel is the artist's red-yellow-blue wheel by default (complement of red is green), or the RGB wheel.

export interface WheelOpts {
  palettes: { name: string; colors: string[] }[];
  save: (name: string, colors: string[], rule: string) => Promise<void>;
  toast: (m: string) => void;
}
type Rule = "analogous" | "monochromatic" | "triad" | "complementary" | "split" | "square" | "compound" | "shades" | "custom";
const RULES: [Rule, string][] = [["analogous", "Analogous"], ["monochromatic", "Monochromatic"], ["triad", "Triad"], ["complementary", "Complementary"], ["split", "Split complementary"], ["square", "Square"], ["compound", "Compound"], ["shades", "Shades"], ["custom", "Custom"]];
interface Sw { a: number; s: number; v: number } // wheel angle (deg), saturation 0..1, brightness 0..1
interface State { sw: Sw[]; base: number; sel: number; rule: Rule; ryb: boolean; steps: number; light: number; dark: number; shift: number; chroma: number; all: boolean; name: string }

// ---------------------------------------------------------------- colour maths
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mod = (x: number, m = 360) => ((x % m) + m) % m;
// artist wheel angle → RGB hue (piecewise; red 0, orange 60, yellow 120, green 180, blue 240, violet 300)
const RYB: [number, number][] = [[0, 0], [60, 30], [120, 60], [180, 120], [240, 225], [300, 280], [360, 360]];
function interp(x: number, tab: [number, number][], i: 0 | 1) {
  const o = 1 - i; x = mod(x);
  for (let k = 1; k < tab.length; k++) if (x <= tab[k][i]) { const [p, q] = [tab[k - 1], tab[k]]; return p[o] + ((x - p[i]) / (q[i] - p[i] || 1)) * (q[o] - p[o]); }
  return x;
}
const toHue = (a: number, ryb: boolean) => (ryb ? interp(a, RYB, 0) : mod(a));
const toAngle = (h: number, ryb: boolean) => (ryb ? interp(h, RYB, 1) : mod(h));
function hsv2rgb(h: number, s: number, v: number): [number, number, number] {
  const f = (n: number) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [f(5), f(3), f(1)];
}
function rgb2hsv(r: number, g: number, b: number): [number, number, number] {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [mod(h * 60), mx ? d / mx : 0, mx];
}
const hex = (rgb: number[]) => "#" + rgb.map((x) => Math.round(clamp(x) * 255).toString(16).padStart(2, "0")).join("").toUpperCase();
const unhex = (h: string) => { const n = parseInt(h.replace("#", ""), 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
const swHex = (w: Sw, ryb: boolean) => hex(hsv2rgb(toHue(w.a, ryb), w.s, w.v));
// OKLab / OKLCH for even shade ramps
const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gam = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
function toOklch(h: string): [number, number, number] {
  const [r, g, b] = unhex(h).map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(A, B), mod((Math.atan2(B, A) * 180) / Math.PI)];
}
function fromOklch(L: number, C: number, H: number): number[] | null {
  const A = C * Math.cos((H * Math.PI) / 180), B = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3, m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3, s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  return rgb.every((c) => c >= -0.0005 && c <= 1.0005) ? rgb.map((c) => gam(clamp(c))) : null;
}
/** Tint-to-shade ramp in OKLCH: even steps in lightness, chroma peaking near the source colour, hue drifting by `shift`. */
export function ramp(src: string, steps: number, light: number, dark: number, shift: number, chroma: number): string[] {
  const [L0, C0, H0] = toOklch(src);
  const out: string[] = [];
  for (let i = 0; i < steps; i++) {
    const t = steps === 1 ? 0.5 : i / (steps - 1);
    const L = light + (dark - light) * t;
    const near = 1 - Math.min(1, Math.abs(L - L0) / 0.6);
    let C = C0 * chroma * (0.35 + 0.65 * near);
    const H = H0 + shift * (t - 0.5) * 2;
    let rgb = fromOklch(L, C, H);
    while (!rgb && C > 0.001) { C *= 0.92; rgb = fromOklch(L, C, H); }
    out.push(hex(rgb ?? [L, L, L].map(gam)));
  }
  return out;
}

// ---------------------------------------------------------------- rules
function applyRule(st: State) {
  const b = st.sw[st.base]; const { a, s, v } = b;
  const set = (offs: number[], sv: [number, number][]) => {
    const others = st.sw.map((_, i) => i).filter((i) => i !== st.base);
    others.forEach((i, k) => { st.sw[i] = { a: mod(a + offs[k]), s: clamp(sv[k][0]), v: clamp(sv[k][1]) }; });
  };
  const S = s, V = v;
  switch (st.rule) {
    case "analogous": set([-30, -60, 30, 60], [[S, V * 0.9], [S * 0.85, V], [S, V * 0.9], [S * 0.85, V]]); break;
    case "monochromatic": set([0, 0, 0, 0], [[S, V * 0.55], [S * 0.45, V], [S * 0.45, V * 0.6], [S * 0.75, Math.min(1, V * 1.2)]]); break;
    case "triad": set([120, 240, 120, 240], [[S, V], [S, V], [S * 0.6, V * 0.6], [S * 0.6, V * 0.6]]); break;
    case "complementary": set([0, 180, 180, 0], [[S * 0.55, V], [S, V], [S * 0.6, V * 0.7], [S, V * 0.55]]); break;
    case "split": set([150, 210, 150, 210], [[S, V], [S, V], [S * 0.6, V * 0.65], [S * 0.6, V * 0.65]]); break;
    case "square": set([90, 180, 270, 0], [[S, V], [S, V], [S, V], [S * 0.5, V * 0.45]]); break;
    case "compound": set([30, 165, 195, 330], [[S * 0.8, V * 0.85], [S, V * 0.75], [S * 0.65, V], [S * 0.5, V * 0.6]]); break;
    case "shades": set([0, 0, 0, 0], [[S, V * 0.78], [S, V * 0.56], [S, V * 0.36], [S, V * 0.18]]); break;
    case "custom": break;
  }
}

// ---------------------------------------------------------------- view
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const KEY = "studio.wheel";
function load(): State {
  try { const s = JSON.parse(localStorage.getItem(KEY) || ""); if (s?.sw?.length === 5) return s; } catch { /* default */ }
  const st: State = { sw: Array.from({ length: 5 }, () => ({ a: 0, s: 0.7, v: 0.8 })), base: 2, sel: 2, rule: "analogous", ryb: true, steps: 7, light: 0.94, dark: 0.22, shift: 8, chroma: 1, all: false, name: "" };
  st.sw[2] = { a: 230, s: 0.62, v: 0.55 }; applyRule(st); return st;
}

export function mountWheel(host: HTMLElement, o: WheelOpts): () => void {
  const st = load();
  const save = () => localStorage.setItem(KEY, JSON.stringify(st));
  host.innerHTML = `<div class="wh">
    <div class="wh-left">
      <canvas class="wh-cv" width="720" height="720" aria-label="Colour wheel: drag the markers"></canvas>
      <div class="wh-bright"><span class="m">Brightness</span><input type="range" min="0" max="1" step="0.01" data-w="v" aria-label="Brightness of the selected colour"><span class="m" data-w="vlab"></span></div>
      <div class="sk-seg" role="group" aria-label="Wheel"><button data-w="ryb" data-v="1">Artist wheel (RYB)</button><button data-w="ryb" data-v="0">RGB wheel</button></div>
    </div>
    <div class="wh-right">
      <div class="m muted">Rule</div>
      <div class="row wh-rules">${RULES.map(([r, l]) => `<button class="btn small" data-w="rule" data-v="${r}">${l}</button>`).join("")}</div>
      <div class="wh-sws" role="group" aria-label="Colours"></div>
      <div class="row"><button class="btn small" data-w="mkbase">Make selected the base</button><button class="btn small" data-w="copy">Copy for code</button>
        <select class="wh-load" data-w="load" aria-label="Load a palette into the wheel"><option value="">Load a palette…</option>${o.palettes.map((p, i) => `<option value="${i}">${esc(p.name)}</option>`).join("")}</select></div>
      <form class="row" data-w="saveform"><input name="n" placeholder="Palette name" aria-label="Palette name" style="max-width:260px"><button class="btn small primary" type="submit">Save to Library</button></form>
      <p class="t">Drag the large marker (the base) to move the whole harmony; drag any other marker to turn the set around the wheel, nearer the centre for softer colour. Click a swatch to select it; type a hex value to set it exactly.</p>
    </div>
    <div class="wh-shades">
      <div class="head" style="margin:0 -16px;border-top:1px solid var(--field)"><span class="c">L.07</span><span class="t">Shade presets</span><span class="r m">from the selected colour</span></div>
      <div class="wh-controls">
        <label class="m">Steps <input type="range" min="3" max="11" step="1" data-w="steps"><span data-w="stepsl"></span></label>
        <label class="m">Lightest <input type="range" min="0.6" max="1" step="0.01" data-w="light"><span data-w="lightl"></span></label>
        <label class="m">Darkest <input type="range" min="0.05" max="0.6" step="0.01" data-w="dark"><span data-w="darkl"></span></label>
        <label class="m">Hue drift <input type="range" min="-40" max="40" step="1" data-w="shift"><span data-w="shiftl"></span></label>
        <label class="m">Colourfulness <input type="range" min="0" max="1.6" step="0.05" data-w="chroma"><span data-w="chromal"></span></label>
        <label class="m wh-all"><input type="checkbox" data-w="all"> All five colours</label>
      </div>
      <div class="wh-ramps"></div>
      <div class="row"><button class="btn small primary" data-w="saveramps">Save shades to Library</button><span class="m muted">Each ramp becomes a palette (lightest first).</span></div>
    </div>
  </div>`;
  const cv = host.querySelector<HTMLCanvasElement>(".wh-cv")!; const ctx = cv.getContext("2d")!;
  const R = 330, C = 360; // in canvas px (720 square)
  let wheelImg: ImageData | null = null, wheelKey = "";
  const drawWheel = () => {
    const v = st.sw[st.sel].v; const key = `${st.ryb}|${v.toFixed(2)}`;
    if (key !== wheelKey) {
      wheelKey = key; wheelImg = ctx.createImageData(720, 720); const d = wheelImg.data;
      for (let y = 0; y < 720; y++) for (let x = 0; x < 720; x++) {
        const dx = x - C, dy = y - C, r = Math.hypot(dx, dy); if (r > R + 1) continue;
        const a = mod((Math.atan2(dx, -dy) * 180) / Math.PI); // 0 at the top, clockwise
        const rgb = hsv2rgb(toHue(a, st.ryb), Math.min(1, r / R), v); const i = (y * 720 + x) * 4;
        d[i] = rgb[0] * 255; d[i + 1] = rgb[1] * 255; d[i + 2] = rgb[2] * 255; d[i + 3] = r > R ? 255 * (R + 1 - r) : 255;
      }
    }
    ctx.clearRect(0, 0, 720, 720); ctx.putImageData(wheelImg!, 0, 0);
    const pos = (w: Sw) => { const t = (w.a * Math.PI) / 180; return [C + Math.sin(t) * w.s * R, C - Math.cos(t) * w.s * R]; };
    ctx.lineWidth = 2; ctx.strokeStyle = "rgba(255,255,255,.85)";
    for (const w of st.sw) { const [x, y] = pos(w); ctx.beginPath(); ctx.moveTo(C, C); ctx.lineTo(x, y); ctx.stroke(); }
    st.sw.forEach((w, i) => {
      const [x, y] = pos(w); const big = i === st.base ? 24 : 16;
      ctx.beginPath(); ctx.arc(x, y, big, 0, Math.PI * 2); ctx.fillStyle = swHex(w, st.ryb); ctx.fill();
      ctx.lineWidth = i === st.sel ? 5 : 3; ctx.strokeStyle = "#FFFFFF"; ctx.stroke();
      ctx.lineWidth = 1.5; ctx.strokeStyle = "#1C1C1B"; ctx.beginPath(); ctx.arc(x, y, big + (i === st.sel ? 4 : 2), 0, Math.PI * 2); ctx.stroke();
    });
  };
  const rampsFor = () => (st.all ? st.sw.map((w) => swHex(w, st.ryb)) : [swHex(st.sw[st.sel], st.ryb)]).map((c) => ({ src: c, ramp: ramp(c, st.steps, st.light, st.dark, st.shift, st.chroma) }));
  const ui = () => {
    drawWheel();
    host.querySelectorAll<HTMLElement>('[data-w="rule"]').forEach((b) => b.classList.toggle("primary", b.dataset.v === st.rule));
    host.querySelectorAll<HTMLElement>('[data-w="ryb"]').forEach((b) => b.setAttribute("aria-pressed", String((b.dataset.v === "1") === st.ryb)));
    host.querySelector(".wh-sws")!.innerHTML = st.sw.map((w, i) => { const h = swHex(w, st.ryb); return `<div class="wh-sw ${i === st.sel ? "sel" : ""}"><button data-w="sel" data-v="${i}" style="background:${h}" aria-label="Select colour ${i + 1}${i === st.base ? " (base)" : ""}"></button><input class="m" value="${h}" data-w="hex" data-v="${i}" aria-label="Hex of colour ${i + 1}" maxlength="7"><span class="m muted">${i === st.base ? "Base" : `H ${Math.round(toHue(w.a, st.ryb))} S ${Math.round(w.s * 100)} B ${Math.round(w.v * 100)}`}</span></div>`; }).join("");
    const vIn = host.querySelector<HTMLInputElement>('[data-w="v"]')!; vIn.value = String(st.sw[st.sel].v); host.querySelector('[data-w="vlab"]')!.textContent = `${Math.round(st.sw[st.sel].v * 100)}%`;
    for (const k of ["steps", "light", "dark", "shift", "chroma"] as const) {
      host.querySelector<HTMLInputElement>(`[data-w="${k}"]`)!.value = String(st[k]);
      host.querySelector(`[data-w="${k}l"]`)!.textContent = k === "steps" ? String(st.steps) : k === "shift" ? `${st.shift}°` : k === "chroma" ? `${Math.round(st.chroma * 100)}%` : `${Math.round(st[k] * 100)}`;
    }
    host.querySelector<HTMLInputElement>('[data-w="all"]')!.checked = st.all;
    host.querySelector(".wh-ramps")!.innerHTML = rampsFor().map((r) => `<div class="wh-ramp">${r.ramp.map((c) => `<span style="background:${c}" title="${c}"><i class="m" style="color:${toOklch(c)[0] > 0.6 ? "#1C1C1B" : "#FFFFFF"}">${c.slice(1)}</i></span>`).join("")}</div>`).join("");
    save();
  };

  // ----- dragging on the wheel
  let drag: { i: number; a0: number; base0: number[] } | null = null;
  const at = (e: PointerEvent) => { const r = cv.getBoundingClientRect(); const x = ((e.clientX - r.left) / r.width) * 720 - C, y = ((e.clientY - r.top) / r.height) * 720 - C; return { a: mod((Math.atan2(x, -y) * 180) / Math.PI), s: clamp(Math.hypot(x, y) / R) }; };
  const hit = (e: PointerEvent) => {
    const p = at(e); let best = -1, bd = 1e9;
    st.sw.forEach((w, i) => { const t1 = (w.a * Math.PI) / 180, t2 = (p.a * Math.PI) / 180; const d = Math.hypot(Math.sin(t1) * w.s - Math.sin(t2) * p.s, Math.cos(t1) * w.s - Math.cos(t2) * p.s) * R; if (d < bd) { bd = d; best = i; } });
    return bd < 34 ? best : -1;
  };
  cv.addEventListener("pointerdown", (e) => {
    let i = hit(e); const p = at(e);
    if (i < 0) { i = st.rule === "custom" ? st.sel : st.base; }
    st.sel = i; cv.setPointerCapture(e.pointerId);
    drag = { i, a0: p.a, base0: st.sw.map((w) => w.a) };
    move(e);
  });
  const move = (e: PointerEvent) => {
    if (!drag) return; const p = at(e); const w = st.sw[drag.i];
    if (st.rule === "custom") { w.a = p.a; w.s = p.s; }
    else if (drag.i === st.base) { w.a = p.a; w.s = p.s; applyRule(st); }
    else { const da = p.a - (drag.base0[drag.i]); st.sw.forEach((x, k) => { x.a = mod(drag!.base0[k] + da); }); w.s = p.s; }
    ui();
  };
  cv.addEventListener("pointermove", move);
  const up = () => { drag = null; };
  cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);

  host.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-w]"); if (!b || b.tagName === "INPUT" || b.tagName === "SELECT" || b.tagName === "FORM") return;
    const w = b.dataset.w;
    if (w === "rule") { st.rule = b.dataset.v as Rule; applyRule(st); ui(); }
    else if (w === "ryb") { const next = b.dataset.v === "1"; if (next !== st.ryb) { st.sw.forEach((x) => { x.a = toAngle(toHue(x.a, st.ryb), next); }); st.ryb = next; ui(); } }
    else if (w === "sel") { st.sel = +b.dataset.v!; ui(); }
    else if (w === "mkbase") { st.base = st.sel; ui(); }
    else if (w === "copy") { const t = `[${st.sw.map((x) => `'${swHex(x, st.ryb)}'`).join(", ")}]`; navigator.clipboard?.writeText(t).then(() => o.toast("Copied: " + t), () => o.toast(t)); }
    else if (w === "saveramps") {
      const rs = rampsFor(); const base = st.name || "Shades";
      (async () => { for (const r of rs) await o.save(`${base} · ${r.src}`, r.ramp, "shades"); o.toast(`${rs.length} shade preset${rs.length > 1 ? "s" : ""} saved in Palettes.`); })();
    }
  });
  host.addEventListener("input", (e) => {
    const t = e.target as HTMLInputElement; const w = t.dataset.w;
    if (w === "v") { st.sw[st.sel].v = +t.value; if (st.sel === st.base && st.rule !== "custom") applyRule(st); ui(); }
    else if (w === "hex" && /^#?[0-9a-f]{6}$/i.test(t.value)) {
      const [h, s, v] = rgb2hsv(...(unhex(t.value) as [number, number, number])); const i = +t.dataset.v!;
      st.sw[i] = { a: toAngle(h, st.ryb), s, v }; st.sel = i; if (i === st.base && st.rule !== "custom") applyRule(st);
      drawWheel(); save(); // keep typing focus: no full redraw
    }
    else if (w === "steps" || w === "light" || w === "dark" || w === "shift" || w === "chroma") { st[w] = +t.value; ui(); }
    else if (w === "all") { st.all = t.checked; ui(); }
  });
  host.addEventListener("change", (e) => {
    const t = e.target as HTMLSelectElement;
    if (t.dataset.w === "hex") ui();
    if (t.dataset.w === "load" && t.value !== "") {
      const p = o.palettes[+t.value]; const cols = p.colors.slice(0, 5); while (cols.length < 5) cols.push(cols[cols.length - 1] || "#888888");
      st.sw = cols.map((c) => { const [h, s, v] = rgb2hsv(...(unhex(c) as [number, number, number])); return { a: toAngle(h, st.ryb), s, v }; });
      st.rule = "custom"; st.name = p.name; st.sel = Math.min(st.sel, 4); t.value = "";
      host.querySelector<HTMLInputElement>('[data-w="saveform"] input')!.value = p.name; ui();
    }
  });
  host.querySelector<HTMLFormElement>('[data-w="saveform"]')!.addEventListener("submit", async (e) => {
    e.preventDefault(); const name = (new FormData(e.target as HTMLFormElement).get("n") as string || "").trim() || `${RULES.find((r) => r[0] === st.rule)![1]} palette`;
    st.name = name; await o.save(name, st.sw.map((x) => swHex(x, st.ryb)), st.rule); o.toast(`“${name}” saved in Palettes.`);
  });
  ui();
  return () => { /* listeners live on host, which is replaced on the next render */ };
}

/** Put a palette into the wheel (used by "Open in wheel" in the Library). */
export function presetWheel(name: string, colors: string[]) {
  const st = load(); const cols = colors.slice(0, 5); while (cols.length < 5) cols.push(cols[cols.length - 1] || "#888888");
  st.sw = cols.map((c) => { const [h, s, v] = rgb2hsv(...(unhex(c) as [number, number, number])); return { a: toAngle(h, st.ryb), s, v }; });
  st.rule = "custom"; st.name = name; st.sel = 0; st.base = 0;
  localStorage.setItem(KEY, JSON.stringify(st));
}
