// Data kept for each project. The source image is stored separately (store.ts, "images").
export type Value = number | string | boolean;
export type Params = Record<string, Value>;

export interface ImageMeta {
  name: string; // file name without extension
  w: number;
  h: number;
  type: string;
}

export interface Variation {
  id: string;
  name: string;
  created: number;
  updated: number;
  seed: number;
  params: Params;
  thumb?: string;
}

export interface Project {
  id: string;
  name: string;
  tag: string; // yymmdd, creation date
  created: number;
  updated: number;
  effect: string; // "mirrors"
  seed: number;
  params: Params;
  image?: ImageMeta;
  thumb?: string;
  variations?: Variation[];
  activeVariation?: string;
  exportVersion: number;
}
