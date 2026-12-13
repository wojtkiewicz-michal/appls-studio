import type { Project } from "./model";
import { slug } from "./store";

/** yymmdd, e.g. 261212 */
export function yymmdd(t: number): string {
  const d = new Date(t);
  return `${String(d.getFullYear() % 100).padStart(2, "0")}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
}
export const tagOf = (p: Project) => p.tag ?? yymmdd(p.created);
/** Name as shown everywhere: "261212 Glasgow mirrors". */
export const fullName = (p: Project) => `${tagOf(p)} ${p.name}`;
/** Folder name on disk: 261212_glasgow-mirrors */
export const projectFolder = (p: Project) => `${tagOf(p)}_${slug(p.name)}`;
/** Strip a date typed in front of a name (the date is added automatically). */
export const cleanName = (s: string) => s.trim().replace(/^\d{6}[\s_-]+/, "").trim();

export function newProject(name: string, params: Project["params"]): Project {
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    name: cleanName(name) || "Untitled",
    tag: yymmdd(now),
    created: now,
    updated: now,
    effect: "mirrors",
    seed: 1 + Math.floor(Math.random() * 9999),
    params,
    exportVersion: 0,
  };
}
