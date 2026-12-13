// Export sheet: same flow as APPLS Generative. Tick the files, choose a folder once on PC (or use the share
// sheet on iPad), Export. Files are rendered one after another with progress and can be cancelled.
import type { Project } from "../model";
import type { Scene } from "../effects/types";
import type { Renderer } from "../render/gl";
import { slug } from "../store";
import { projectFolder, fullName } from "../project";
import { addToGallery, uploadPending } from "../../../../shell/src/gallery-store";
import { renderStill, stillSize } from "../export/still";
import { renderVideo, videoSize, videoSupported } from "../export/video";
import { canUseFolder, chooseFolder, deliver, ensureFolderPermission, fmtBytes, loadFolder, openOutput, type Saved } from "../export/save";
import { chips, clear, h, overlay } from "./dom";

type FileKey = "master" | "preview" | "video" | "settings";
interface Opts {
  files: Record<FileKey, boolean>;
  masterFormat: "PNG" | "JPEG";
  masterEdge: "2048" | "4096" | "6000" | "8000" | "10000" | "14000";
  previewEdge: "2048" | "1080";
  videoEdge: "1920" | "2560" | "3840";
}
const DEFAULTS: Opts = {
  files: { master: true, preview: false, video: false, settings: false },
  masterFormat: "PNG", masterEdge: "6000", previewEdge: "2048", videoEdge: "1920",
};

export interface ExportCtx {
  project: Project;
  gl: Renderer;
  scene: (t: number) => Scene; // at time t (s) of the animation
  stillTime: number;
  seconds: number;
  variant?: string;
  onVersion: () => void;
  pause: () => void;
}

export function openExport(o: ExportCtx) {
  const stored = JSON.parse(localStorage.getItem("applsimg.export") || "{}");
  const opts: Opts = { ...DEFAULTS, ...stored, files: { ...DEFAULTS.files, ...(stored.files ?? {}) } };
  const persist = () => localStorage.setItem("applsimg.export", JSON.stringify(opts));
  const p = o.project;
  const aspect = o.scene(o.stillTime).aspect;
  const body = h("div", { class: "body" });
  const go = h("button", { class: "btn primary" }, "Export");
  const cancel = h("button", { class: "btn", style: "display:none" }, "Cancel");
  const foot = h("div", { class: "foot" }, [h("span", { class: "muted", style: "font-size:12px;flex:1" }, "Only ticked files are made."), cancel, go]);
  overlay("Export", body, foot);

  // ---------------- destination
  const dest = h("section", { style: "display:flex;flex-direction:column;gap:8px" });
  let folderName: string | null = null;
  let useFolder = false;
  const drawDest = () => {
    clear(dest).append(h("span", { class: "label" }, "Save to"));
    if (!canUseFolder()) {
      dest.append(h("span", { class: "muted", style: "font-size:12px" }, "Each file opens the share sheet when ready (Save to Files › On My iPad › APPLS_Image)."));
      return;
    }
    const pick = h("button", { class: "btn small" }, folderName ? "Change folder" : "Choose folder");
    pick.onclick = async () => { folderName = await chooseFolder(); useFolder = !!folderName; drawDest(); };
    dest.append(h("div", { style: "display:flex;gap:10px;align-items:center" }, [h("span", { class: "mono" }, folderName ? `${folderName}/projects/…/exports` : "Downloads (no folder chosen)"), h("span", { class: "spacer" }), pick]));
  };
  loadFolder().then((n) => { folderName = n; useFolder = !!n; drawDest(); });
  drawDest();

  // ---------------- file rows
  const rows: (() => void)[] = [];
  const row = (key: FileKey, title: string, sub: string, extra: () => HTMLElement[], meta: () => string) => {
    const el = h("div", { class: "opt" });
    const draw = () => {
      const cb = h("input", { type: "checkbox", id: `f-${key}`, style: "margin-top:3px" }) as HTMLInputElement;
      cb.checked = opts.files[key];
      cb.onchange = () => { opts.files[key] = cb.checked; persist(); draw(); updateGo(); };
      el.className = "opt" + (opts.files[key] ? " on" : "");
      clear(el).append(
        cb,
        h("div", { style: "flex:1;min-width:0" }, [
          h("label", { for: `f-${key}`, style: "display:flex;gap:10px;cursor:pointer" }, [h("span", {}, title), h("span", { class: "meta" }, meta())]),
          h("div", { class: "muted", style: "font-size:12px" }, sub),
          opts.files[key] ? h("div", { class: "sub" }, extra()) : null,
        ]),
      );
    };
    draw();
    rows.push(draw);
    return el;
  };
  const redrawAll = () => rows.forEach((d) => d());
  const sz = (edge: number) => { const s = stillSize(aspect, edge); return `${s.w} × ${s.h} px`; };
  const vs = () => { const s = videoSize(aspect, +opts.videoEdge); return `${s.w} × ${s.h}`; };

  const fileRows = [
    row("master", "Image", "One file at full resolution, sRGB with profile, rendered in bands on the GPU",
      () => [chips(["PNG", "JPEG"], opts.masterFormat, (v) => { opts.masterFormat = v; persist(); }, "Format"),
        chips(["2048", "4096", "6000", "8000", "10000", "14000"], opts.masterEdge, (v) => { opts.masterEdge = v; persist(); redrawAll(); }, "Long edge"), h("span", { class: "muted" }, "px long edge")],
      () => sz(+opts.masterEdge)),
    row("preview", "Preview JPEG", "Lighter file for screens and social media",
      () => [chips(["2048", "1080"], opts.previewEdge, (v) => { opts.previewEdge = v; persist(); redrawAll(); }, "Long edge"), h("span", { class: "muted" }, "px long edge")],
      () => sz(+opts.previewEdge)),
    row("video", "Video", !videoSupported() ? "Not available in this browser (no WebCodecs)" : "Every frame rendered at its exact time, 30 fps; length and speed from Motion",
      () => [chips(["1920", "2560", "3840"], opts.videoEdge, (v) => { opts.videoEdge = v; persist(); redrawAll(); }, "Long edge"), h("span", { class: "muted" }, "px long edge")],
      () => `${o.seconds} s · ${vs()}`),
    row("settings", "Settings", "JSON with the seed and every parameter; load it in any project", () => [], () => "json"),
  ];
  const toGal = h("input", { type: "checkbox" }) as HTMLInputElement;
  toGal.checked = localStorage.getItem("appls.toGallery") !== "0";
  toGal.onchange = () => localStorage.setItem("appls.toGallery", toGal.checked ? "1" : "0");
  const galRow = h("label", { style: "display:flex;gap:8px;align-items:center;font-size:13px" }, [toGal, h("span", {}, "Add to Studio Gallery"), h("span", { class: "muted", style: "font-size:12px" }, "filed under this project")]);
  body.append(dest, h("section", { style: "display:flex;flex-direction:column;gap:4px" }, [h("span", { class: "label", style: "margin-bottom:6px" }, "Files"), ...fileRows]), galRow);
  const results = h("section", { style: "display:flex;flex-direction:column;gap:10px" });
  body.append(results);

  const count = () => (Object.keys(opts.files) as FileKey[]).filter((k) => opts.files[k] && (k !== "video" || videoSupported())).length;
  const updateGo = () => {
    const n = count();
    go.textContent = n ? `Export ${n} file${n > 1 ? "s" : ""}` : "Nothing ticked";
    (go as HTMLButtonElement).disabled = n === 0;
  };
  updateGo();

  let ctrl: AbortController | null = null;
  cancel.onclick = () => ctrl?.abort();

  go.onclick = async () => {
    o.pause();
    if (useFolder && !(await ensureFolderPermission())) useFolder = false;
    p.exportVersion = (p.exportVersion ?? 0) + 1;
    o.onVersion();
    const v = "v" + String(p.exportVersion).padStart(3, "0");
    const date = new Date().toISOString().slice(0, 10);
    const base = `${date}_${slug(p.name)}${o.variant ? "_" + slug(o.variant) : ""}`;
    const dirs = (kind: string) => ["projects", projectFolder(p), "exports", kind];
    ctrl = new AbortController();
    const signal = ctrl.signal;
    (go as HTMLButtonElement).disabled = true;
    cancel.style.display = "";
    clear(results).append(h("span", { class: "label" }, `Export ${v}`));
    const still = o.scene(o.stillTime);

    type Job = { name: string; kind: string; mime: string; run: (sink: (c: Uint8Array) => void | Promise<void>, prog: (f: number, label?: string) => void) => Promise<string | void> };
    const jobs: Job[] = [];
    if (opts.files.master) {
      const jpg = opts.masterFormat === "JPEG", s = stillSize(aspect, +opts.masterEdge);
      jobs.push({
        name: `${base}_${s.w}x${s.h}_${v}.${jpg ? "jpg" : "png"}`, kind: "print", mime: jpg ? "image/jpeg" : "image/png",
        run: async (sink, prog) => { const r = await renderStill({ gl: o.gl, scene: still, longEdge: +opts.masterEdge, format: jpg ? "jpeg" : "png", quality: 95, sink, onProgress: prog, signal }); return `${r.w} × ${r.h} px`; },
      });
    }
    if (opts.files.preview) jobs.push({
      name: `${base}_preview_${v}.jpg`, kind: "print", mime: "image/jpeg",
      run: async (sink, prog) => { const r = await renderStill({ gl: o.gl, scene: still, longEdge: +opts.previewEdge, format: "jpeg", quality: 88, dpi: 72, sink, onProgress: prog, signal }); return `${r.w} × ${r.h} px`; },
    });
    if (opts.files.video && videoSupported()) {
      const s = videoSize(aspect, +opts.videoEdge), e = +opts.videoEdge;
      jobs.push({
        name: `${base}_${s.w}x${s.h}_${o.seconds}s_${v}.mp4`, kind: "video", mime: "video/mp4",
        run: async (sink, prog) => {
          const r = await renderVideo({ gl: o.gl, scene: o.scene, aspect, longEdge: e, seconds: o.seconds, fps: 30, bitrate: e >= 3840 ? 45_000_000 : e >= 2560 ? 28_000_000 : 16_000_000, sink, onProgress: prog, signal });
          return r.codec;
        },
      });
    }
    if (opts.files.settings) jobs.push({
      name: `${base}_settings_${v}.json`, kind: "settings", mime: "application/json",
      run: async (sink) => { await sink(new TextEncoder().encode(JSON.stringify({ app: "APPLS Image", effect: p.effect, seed: p.seed, params: p.params }, null, 1))); },
    });

    for (const job of jobs) {
      const bar = h("i", { style: "width:0%" });
      const status = h("span", { class: "muted", style: "font-size:12px" }, "Waiting");
      const actions = h("div", { style: "display:flex;gap:8px;align-items:center" });
      results.append(h("div", { class: "result" }, [h("span", { class: "name" }, job.name), h("div", { class: "progress" }, [bar]), h("div", { style: "display:flex;justify-content:space-between;gap:10px;align-items:center" }, [status, actions])]));
      if (signal.aborted) { status.textContent = "Cancelled"; continue; }
      const t0 = performance.now();
      let out: Awaited<ReturnType<typeof openOutput>> | null = null;
      try {
        out = await openOutput(dirs(job.kind), job.name, job.mime, useFolder);
        const info = await job.run(out.sink, (f, label) => {
          bar.style.width = `${Math.round(f * 100)}%`;
          status.textContent = `${label ?? "Rendering"} · ${Math.round(f * 100)}%`;
        });
        const saved: Saved = await out.finish();
        bar.style.width = "100%";
        status.textContent = `${fmtBytes(saved.bytes)} · ${((performance.now() - t0) / 1000).toFixed(1)} s${info ? " · " + info : ""}`;
        if (toGal.checked && /^(image|video)\//.test(job.mime)) {
          try { const blob = saved.blob || (saved.read ? await saved.read() : null); if (blob) { await addToGallery({ blob, name: job.name, type: job.mime, project: fullName(p), projectId: p.id, source: "image", title: `${p.name} · ${job.kind}` }); actions.append(h("span", { class: "mono muted" }, "In Gallery")); uploadPending().catch(() => {}); } }
          catch { actions.append(h("span", { class: "mono muted" }, "Not added to Gallery")); }
        }
        if (saved.path) actions.append(h("span", { class: "mono muted" }, "Saved to folder"));
        else {
          const b = h("button", { class: "btn small primary" }, "Save");
          b.onclick = () => deliver(saved);
          actions.append(b);
        }
      } catch (e) {
        await out?.abort().catch(() => {});
        const err = e as Error;
        status.textContent = err.name === "AbortError" ? "Cancelled" : `Failed: ${err.message}`;
        if (err.name !== "AbortError") status.style.color = "var(--err, #E8A598)";
      }
    }
    cancel.style.display = "none";
    updateGo();
  };
}
