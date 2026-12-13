// What is already set up across Studio, shown in the Library next to your own items:
// palettes (Generative's palettes, the artwork themes, Sketchbook's base colours), pens (read from the
// Generative projects on this device) and tools (Sketchbook's tools and Generative's brushes).
// Built-in items are read-only; "Duplicate" turns one into your own editable, synced item.
import { BRUSHES, BRUSH_GROUPS, PALETTES } from "../../apps/generative/src/brushes/library";
import { store as genStore } from "../../apps/generative/src/store";
import { fullName as genName } from "../../apps/generative/src/project";

export interface BuiltinPalette { id: string; name: string; source: string; rule?: string; colors: string[] }
export interface BuiltinPen { id: string; name: string; color: string; width: number; source: string }
export interface BuiltinTool { id: string; name: string; group: string; source: string; detail: string; width?: number; dash?: number[] }

export const SKETCH_BASE = ["#1C1C1B", "#66635C", "#2B3F73", "#C8462B", "#2F6B3B"];

const THEMES: [string, string, string[]][] = [
  ["Sunset", "Peach dusk", ["#f8d9b4", "#f4b88c", "#ec9474", "#d96f78", "#a24f73"]],
  ["Sunset", "Rose blush", ["#f8d6da", "#f1aebd", "#e3859f", "#c55f86", "#87406b"]],
  ["Sunset", "Apricot haze", ["#fbe4c0", "#f8c895", "#f3a774", "#ea8565", "#c9605e"]],
  ["Sunset", "Coral ember", ["#fbd8a2", "#f8ae6a", "#f1834f", "#dc5747", "#9e2f3d"]],
  ["Sunset", "Pastel", ["#fbe7cf", "#f8d0bb", "#f2b6bd", "#e29bb5", "#bf80aa"]],
  ["Sunset", "Blue hour", ["#d4e3f6", "#88aadc", "#4462b4", "#243672", "#11151f"]],
  ["Sunset soft waves", "Soft waves", ["#efdfae", "#d6a457", "#9db4d4", "#4c6ca6", "#1d2a52"]],
  ["Sunset soft waves", "Golden hour", ["#f5e6b6", "#e8c074", "#c4874a", "#5873a6", "#22325b"]],
  ["Sunset soft waves", "Dusk rose", ["#f3d3c3", "#df9f9c", "#9ba7cf", "#5b68a4", "#282d5a"]],
  ["Sunset soft waves", "Ink tide", ["#cbdaef", "#8faad4", "#5876b4", "#2e457e", "#131b32"]],
  ["Sunset soft waves", "Pale lagoon", ["#e2ebee", "#b7ccd5", "#8da9b7", "#5e7e92", "#33505e"]],
  ["Komorebi", "Canopy light", ["#22401a", "#44721e", "#7fa22a", "#c6d23c", "#f2f48a"]],
  ["Murmuration", "Flock greys", ["#141414", "#4a4a4a", "#808080", "#b0b0b0"]],
  ["Scribble pen", "Ten pens", ["#141414", "#1f2a6b", "#2f55d4", "#6b4a2e", "#b07a45", "#2f6f6a", "#9a2f3a", "#5f5f5f", "#7a5fa8", "#d1a94a"]],
];

export function builtinPalettes(): BuiltinPalette[] {
  const up = (a: string[]) => a.map((c) => c.toUpperCase());
  return [
    { id: "b-sketch", name: "Sketchbook base", source: "Sketchbook", colors: SKETCH_BASE },
    ...PALETTES.map((p) => ({ id: "b-gen-" + p.id, name: p.name, source: "Generative palette", rule: p.harmony, colors: up(p.colors) })),
    ...THEMES.map(([art, name, c]) => ({ id: "b-th-" + name.toLowerCase().replace(/\W+/g, "-"), name, source: `${art} theme`, colors: up(c) })),
  ];
}

export function builtinTools(): BuiltinTool[] {
  const sk: BuiltinTool[] = [
    { id: "t-pen", name: "Pen", group: "Sketchbook", source: "Sketchbook", detail: "Pressure-sensitive ink line, thin to full width. Shortcut B." },
    { id: "t-pencil", name: "Pencil", group: "Sketchbook", source: "Sketchbook", detail: "Lighter, finer and slightly transparent. Shortcut P." },
    { id: "t-marker", name: "Marker", group: "Sketchbook", source: "Sketchbook", detail: "Three times wider, even width, translucent. Shortcut M." },
    { id: "t-eraser", name: "Eraser", group: "Sketchbook", source: "Sketchbook", detail: "Removes whole strokes it touches. Shortcut E." },
  ];
  const gen = BRUSH_GROUPS.flatMap((g) => BRUSHES.filter((b) => b.group === g).map((b) => ({
    id: "t-" + b.id, name: b.name, group: `Generative · ${g}`, source: "Generative brush",
    detail: `${b.p.width ?? ""} mm · ${b.plot === "native" ? "plots as drawn" : b.plot === "fill" ? "plots as filled outline" : b.plot === "bristles" ? "plots as bristle lines" : "print only"}`,
    width: b.p.width, dash: b.dash,
  })));
  return [...sk, ...gen];
}

/** Pens used in the Generative projects on this device: declared layers, pen colour parameters and pen overrides. */
export async function builtinPens(): Promise<BuiltinPen[]> {
  const out = new Map<string, BuiltinPen>();
  const add = (name: string, color: string, width: number, source: string) => {
    if (!/^#[0-9a-f]{6}$/i.test(color) || !(width > 0)) return;
    const key = color.toUpperCase() + "|" + width;
    if (!out.has(key)) out.set(key, { id: "p-" + key, name, color: color.toUpperCase(), width, source });
  };
  let projects: Awaited<ReturnType<typeof genStore.list>> = [];
  try { projects = await genStore.list(); } catch { /* none here */ }
  for (const p of projects) {
    const src = genName(p);
    const code = p.code || "";
    for (const m of code.matchAll(/(?:['"]([^'"]+)['"]|([A-Za-z_]\w*))\s*:\s*\{\s*color\s*:\s*['"](#[0-9a-fA-F]{6})['"]\s*,\s*width\s*:\s*([\d.]+)/g)) add(m[1] || m[2], m[3], +m[4], src);
    for (const m of code.matchAll(/s\.layer\(\s*['"]([^'"]+)['"]\s*,\s*\{\s*color\s*:\s*['"](#[0-9a-fA-F]{6})['"]\s*,\s*width\s*:\s*([\d.]+)/g)) add(m[1], m[2], +m[3], src);
    const widthParam = Object.entries(p.params || {}).find(([k, v]) => /width/i.test(k) && /pen/i.test(k) && typeof v === "number");
    const w = widthParam ? Number(widthParam[1]) : 0.35;
    for (const [k, v] of Object.entries(p.params || {})) if (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) && /pen|colour|color|light|ink/i.test(k)) add(k.replace(/^Pens · /, ""), v, w, src);
    for (const [layer, st] of Object.entries(p.styles || {})) if (st.color) add(layer, st.color, st.width ?? w, src);
  }
  return [...out.values()].sort((a, b) => a.width - b.width || a.color.localeCompare(b.color));
}
