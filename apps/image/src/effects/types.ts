// Shared shapes for image effects. Each effect declares its parameters (shown in the inspector)
// and turns parameters + source image + time into a scene for the WebGL renderer.
import type { Params, Value } from "../model";

export interface ParamDef {
  g: string; // inspector section
  k: string; // key in project.params
  l: string; // label
  t?: "range" | "sel" | "check" | "color";
  d: Value; // default
  min?: number;
  max?: number;
  st?: number;
  u?: string; // unit suffix
  o?: [string, string][]; // options for "sel"
  w?: (p: Params) => boolean; // shown when
  h?: string; // hint under the control
  f?: (v: number) => string; // value format
}

/** What the effect needs to know about the source image. */
export interface Source {
  w: number;
  h: number;
  lum: Float32Array | null; // small brightness grid, top row first
  lw: number;
  lh: number;
}

export interface Uniforms {
  F: number; // camera distance (canvas heights); huge = seen straight on
  D: number; // reflection distance
  imgC: [number, number]; // image centre, canvas units (height 1, y up)
  imgS: [number, number]; // image size, canvas units
  edge: 0 | 1 | 2; // mirror, clamp, background
  exp: number;
  con: number;
  sat: number;
  mono: boolean;
  inv: boolean;
  bg: [number, number, number];
  olc: [number, number, number];
}

/** Triangles: 7 floats per vertex (x y z, normal x y z, shade). Canvas units, height 1, y up, centred. */
export interface Scene {
  aspect: number;
  tris: Float32Array;
  lines: Float32Array;
  u: Uniforms;
  count: number; // number of mirrors (for the status line)
}

export interface Effect {
  id: string;
  name: string;
  params: ParamDef[];
  presets: Record<string, { label: string; values: Params }>;
  /** Sections that a preset resets to defaults before applying its values. */
  presetGroups: string[];
  aspect(p: Params, src: Source): number;
  scene(p: Params, seed: number, src: Source, t: number, flat: boolean): Scene;
  /** Point the user drags on the image, if the current settings use one: keys of x and y in params (-0.5..0.5). */
  handle?(p: Params): { kx: string; ky: string } | null;
}

export const defaults = (defs: ParamDef[]): Params => Object.fromEntries(defs.map((d) => [d.k, d.d]));
