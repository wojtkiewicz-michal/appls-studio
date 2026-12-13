// Projects gallery: takes the main window. Pick a project (or one of its variations) to work on.
import type { Project } from "../model";
import { imageStore, store } from "../store";
import { cleanName, fullName, tagOf, yymmdd } from "../project";
import { clear, h } from "./dom";

export interface GalleryHooks {
  currentId: () => string;
  open: (p: Project, variationId?: string) => Promise<void>;
  changed: (p: Project | null) => void;
}

const fmtDate = (t: number) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export async function renderGallery(root: HTMLElement, o: GalleryHooks): Promise<void> {
  const sortBy = localStorage.getItem("applsimg.gsort") === "date" ? "date" : "recent";
  const all = (await store.list()).sort((a, b) => (sortBy === "date" ? tagOf(b).localeCompare(tagOf(a)) || b.created - a.created : b.updated - a.updated));
  const grid = h("div", { class: "ggrid" });
  const sortBtn = (k: "recent" | "date", label: string) => {
    const b = h("button", { class: "link" + (sortBy === k ? " on" : "") }, label);
    b.onclick = () => { localStorage.setItem("applsimg.gsort", k); renderGallery(root, o); };
    return b;
  };
  clear(root).append(
    h("div", { class: "ghead" }, [
      h("span", { class: "label" }, "Projects"), h("span", { class: "mono muted" }, String(all.length)),
      h("span", { class: "spacer" }),
      h("span", { class: "muted", style: "font-size:12px" }, "Sort"), sortBtn("recent", "Last edited"), sortBtn("date", "Date"),
    ]),
    grid,
  );
  for (const p of all) grid.append(card(p));

  function card(p: Project): HTMLElement {
    const art = h("button", { class: "gart", "aria-label": `Open ${fullName(p)}` }, [p.thumb ? h("img", { src: p.thumb, alt: "" }) : h("div", { class: "ph", style: "aspect-ratio:4 / 5" })]);
    art.onclick = () => o.open(p);
    const nameEl = h("span", { class: "gname" }, p.name);
    const nv = p.variations?.length ?? 0;
    const src = p.image ? `${p.image.name} ${p.image.w} × ${p.image.h}` : "no image";
    const meta = h("span", { class: "mono muted" }, [src, nv ? ` · ${nv} variation${nv > 1 ? "s" : ""}` : "", ` · ${fmtDate(p.updated)}`].join(""));

    const strip = h("div", { class: "gvars" });
    for (const v of (p.variations ?? []).slice(0, 8)) {
      const b = h("button", { class: "gvar" + (v.id === p.activeVariation ? " on" : ""), title: v.name, "aria-label": `Open ${fullName(p)}, ${v.name}` }, [
        v.thumb ? h("img", { src: v.thumb, alt: "" }) : h("span", { class: "mono" }, v.name.slice(0, 2)),
      ]);
      b.onclick = () => o.open(p, v.id);
      strip.append(b);
    }
    if (nv > 8) strip.append(h("span", { class: "mono muted" }, `+${nv - 8}`));

    const rename = h("button", { class: "link" }, "Rename");
    rename.onclick = () => {
      const input = h("input", { class: "field", value: p.name, "aria-label": "Project name" }) as HTMLInputElement;
      nameEl.replaceWith(input);
      input.focus();
      input.select();
      let done = false;
      const commit = async (save: boolean) => {
        if (done) return;
        done = true;
        const n = cleanName(input.value);
        if (save && n && n !== p.name) { p.name = n; p.updated = Date.now(); await store.put(p); o.changed(p); }
        nameEl.textContent = p.name;
        input.replaceWith(nameEl);
      };
      input.onkeydown = (e: KeyboardEvent) => { if (e.key === "Enter") commit(true); if (e.key === "Escape") commit(false); };
      input.onblur = () => commit(true);
    };
    const dup = h("button", { class: "link" }, "Duplicate");
    dup.onclick = async () => {
      const now = Date.now();
      const c: Project = { ...structuredClone(p), id: crypto.randomUUID(), name: p.name + " copy", tag: yymmdd(now), created: now, updated: now };
      await store.put(c);
      const img = await imageStore.get(p.id);
      if (img) await imageStore.put(c.id, img);
      o.changed(c);
      renderGallery(root, o);
    };
    const del = h("button", { class: "link" }, "Delete");
    del.onclick = async () => {
      if (p.id === o.currentId()) return alert("This project is open. Open another one before deleting it.");
      if (!confirm(`Delete “${fullName(p)}”, its image and its ${nv} variation${nv === 1 ? "" : "s"} from this device? This cannot be undone.`)) return;
      await store.remove(p.id);
      o.changed(null);
      renderGallery(root, o);
    };

    return h("article", { class: "gcard" + (p.id === o.currentId() ? " current" : "") }, [
      art,
      h("div", { class: "ginfo" }, [h("span", { class: "gtitle" }, [h("span", { class: "mono muted" }, tagOf(p)), nameEl]), meta]),
      nv ? strip : null,
      h("div", { class: "gacts" }, [rename, dup, del]),
    ]);
  }
}
