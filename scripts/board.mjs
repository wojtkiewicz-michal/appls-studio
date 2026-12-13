// Puts Michal's board (the Miro-like app that runs on his Cloudflare Worker) into Studio as module board/.
// Source: apps/board/board.html, the page the Worker serves (taken from worker.js, unchanged).
// The same app, patched at build: Studio type and colours for the interface (board content keeps its own
// fonts), Studio's light/dark, a "← Studio" link, offline support, and its sync pointed at the Worker's
// /api with a Cloudflare Access service token kept on this device (Studio › Settings › Board).
// To update the board later: put the new page into apps/board/board.html and rebuild.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let s = readFileSync(join(root, "apps/board/board.html"), "utf8");
const patch = (find, repl, label) => {
  if (!s.includes(find)) throw new Error(`Board patch not applied (${label}): the board page has changed; update scripts/board.mjs`);
  s = s.split(find).join(repl);
};

// 1. head: Studio install, theme before first paint, self-hosted fonts (no Google Fonts requests)
const head = /<meta name="theme-color" content="#F3F4F6">[\s\S]*?<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com[^"]*">/;
if (!head.test(s)) throw new Error("Board patch not applied (head)");
s = s.replace(head, () => `<meta name="theme-color" content="#F1F0EC">
<script>document.documentElement.dataset.theme = localStorage.getItem("studio.theme") === "dark" ? "dark" : "light";</script>
<link rel="manifest" href="../manifest.webmanifest">
<link rel="apple-touch-icon" href="../icons/apple-touch-icon.png">
<link rel="icon" href="../icons/icon-192.png">
<script>window.BOARD_SERVER = true;</script>
<link rel="stylesheet" href="../fonts/fonts.css">
<link rel="stylesheet" href="./fonts/board-fonts.css">`);
patch("<title>Personal Project Dashboard</title>", "<title>Board · APPLS Studio</title>", "title");
patch('<meta name="apple-mobile-web-app-title" content="Boards">', '<meta name="apple-mobile-web-app-title" content="Studio">', "app title");

// 2. Studio look for the interface; the canvas keeps the board's own fonts so its documents look the same
patch("</style>\n</head>", `</style>
<style>
/* APPLS Studio theme (specs/Studio-UI-style.md) */
:root,:root[data-theme="light"]{--bg:#F1F0EC;--panel:#FFFFFF;--ink:#1C1C1B;--muted:#66635C;--line:#B9B6AF;--accent:#2F6B3B;--accent-ink:#FFFFFF;
  --dot:#D9D7D2;--dot-major:#B5B2AA;--frame-fill:#FFFFFF;--frame-line:#B9B6AF;--hover:rgba(28,28,27,.06);--scrim:rgba(20,20,19,.25);--shadow:none;--danger:#A3341E;
  --f-display:'Inter Tight',system-ui,sans-serif;--f-sans:'Inter Tight',system-ui,sans-serif;--f-mono:'IBM Plex Mono',ui-monospace,Menlo,monospace;color-scheme:light}
:root[data-theme="dark"]{--bg:#141413;--panel:#1C1C1A;--ink:#ECE9E2;--muted:#A19D94;--line:#4A4842;--accent:#8FC79B;--accent-ink:#141413;
  --dot:#2C2B28;--dot-major:#5A5852;--frame-fill:#1C1C1A;--frame-line:#4A4842;--hover:rgba(236,233,226,.07);--scrim:rgba(0,0,0,.45);--shadow:none;--danger:#E8A598;color-scheme:dark}
.chrome{border-radius:0}
.ib,.tb,.btn,.card,.card .more,.card .th,.szin,#zPct,.dlg input[type=text],.dlg input[type=url],.fname,.sw.sq,.pop input[type=color]{border-radius:0!important}
#boardName{font-family:'Inter Tight',system-ui,sans-serif;font-weight:600;font-size:19px;letter-spacing:-.01em}
.dhead h2,.dlg h3{font-family:'Inter Tight',system-ui,sans-serif;font-weight:600;letter-spacing:-.01em}
.card .nm{font-family:'Inter Tight',system-ui,sans-serif;font-weight:600;font-size:15px}
.studio-back{display:flex;align-items:center;height:40px;padding:0 12px;font:500 11px var(--f-mono);letter-spacing:.08em;text-transform:uppercase;color:var(--ink);text-decoration:none;white-space:nowrap}
.studio-back:hover{background:var(--hover)}
.connect{position:absolute;inset:0;z-index:60;display:grid;place-items:center;background:var(--bg);padding:16px}
.connect .box{width:min(520px,100%);background:var(--panel);border:1px solid var(--line);padding:24px;display:flex;flex-direction:column;gap:14px;font:14px/1.5 'Inter Tight',system-ui,sans-serif;-webkit-user-select:text;user-select:text}
.connect h3{margin:0;font-size:22px;font-weight:600}
.connect p{margin:0;color:var(--muted)}
.connect .row{display:flex;gap:8px;flex-wrap:wrap}
.connect a,.connect button{display:inline-flex;align-items:center;height:40px;padding:0 14px;border:1px solid var(--line);color:var(--ink);text-decoration:none;font:13px 'Inter Tight',system-ui,sans-serif}
.connect .pri{background:var(--ink);color:var(--panel);border-color:var(--ink)}
@media (max-width:640px){.studio-back{padding:0 8px}}
</style>
</head>`, "theme css");

// 3. back to Studio
patch('<header class="top">\n    <div class="chrome tgroup">\n      <button class="ib" id="bBoards"', '<header class="top">\n    <a class="chrome studio-back" href="../" title="Back to Studio">← Studio</a>\n    <div class="chrome tgroup">\n      <button class="ib" id="bBoards"', "back link");

// 4. one theme for Studio and every module
patch("  if (st) Object.assign(S.settings, st);", `  if (st) Object.assign(S.settings, st);
  S.settings.theme = localStorage.getItem('studio.theme') === 'dark' ? 'dark' : 'light';
  window.addEventListener('storage', (e) => { if (e.key === 'studio.theme') { S.settings.theme = e.newValue === 'dark' ? 'dark' : 'light'; UI.applyTheme(); } });`, "theme at boot");
patch("$('#bTheme').onclick = () => { S.settings.theme = isDark() ? 'light' : 'dark'; applyTheme(); saveSettings(); };",
  "$('#bTheme').onclick = () => { S.settings.theme = isDark() ? 'light' : 'dark'; try { localStorage.setItem('studio.theme', S.settings.theme); } catch {} applyTheme(); saveSettings(); };", "theme button");
patch("${opt('theme', 'system', 'Match device')}", "", "theme option");
patch("if (k === 'theme') applyTheme();", "if (k === 'theme') { try { localStorage.setItem('studio.theme', v); } catch {} applyTheme(); }", "theme setting");

// 5. sync with the Worker from Studio's address, through Cloudflare Access with a service token
patch("const Sync = (() => {", `function boardConn() {
  try {
    const c = JSON.parse(localStorage.getItem('studio.board') || 'null');
    return c && c.url && c.id && c.secret ? { url: String(c.url).replace(/\\/+$/, ''), id: c.id, secret: c.secret } : null;
  } catch { return null; }
}
const Sync = (() => {`, "connection");
patch(`    const r = await fetch('/api/' + path, { credentials: 'same-origin', redirect: 'manual', cache: 'no-store', ...opts });`,
  `    const c = boardConn();
    if (!c) { auth = false; throw new Error('auth'); }
    let r;
    try {
      r = await fetch(c.url + '/api/' + path, { mode: 'cors', credentials: 'omit', redirect: 'manual', cache: 'no-store', ...opts,
        headers: { ...(opts.headers || {}), 'CF-Access-Client-Id': c.id, 'CF-Access-Client-Secret': c.secret } });
    } catch (e) { if (navigator.onLine) { auth = false; throw new Error('auth'); } throw e; }`, "api");
patch("if (!auth) return UI.setSync('err', 'Sign in again', 'Your sign-in expired. Tap to reload and sign in.');",
  "if (!auth) return UI.setSync('err', boardConn() ? 'Not connected' : 'Connect board', 'Studio could not reach your board. Check Studio › Settings › Board, then tap to retry.');", "paint");
patch("if (!auth && manual) { location.reload(); return; }", "auth = true;", "retry");

// 6. never invent a board: with nothing pulled yet, ask to connect instead of seeding the welcome board
patch("  if (!S.boards.size) await seedWelcome();", `  if (!S.boards.size) {
    if (!Sync.online()) { connectScreen(); return; }
    await createBoard('Untitled board');
  }`, "seed");
patch("async function boot() {", `function connectScreen() {
  const d = document.createElement('div'); d.className = 'connect';
  d.innerHTML = '<div class="box"><h3>Connect your board</h3><p>' + (boardConn() ? 'Studio could not reach your board. Check the address and the service token in Studio › Settings › Board, and that you are online.' : 'Your boards live on your Cloudflare Worker. Add its address and the Access service token in Studio › Settings › Board, once on each device.') + '</p><div class="row"><a class="pri" href="../#settings">Open Settings</a><button type="button" onclick="location.reload()">Try again</button></div></div>';
  document.getElementById('app').appendChild(d);
}
async function boot() {`, "connect screen");

// 7. offline worker in this folder
patch("navigator.serviceWorker.register('/sw.js')", "navigator.serviceWorker.register('./sw.js')", "service worker");


// 8. Sketchbook tools on the board (13 Dec 2026): pressure pen, pencil and marker drawn with perfect-freehand
//    (pressure kept per point), Studio Library palettes, SVG export of a canvas for the plotter, and "To Generative".
const pf = execSync(`"${join(root, "node_modules/.bin/esbuild")}" "${join(root, "node_modules/perfect-freehand/dist/cjs/index.js")}" --bundle --minify --format=iife --global-name=PF`, { encoding: "utf8" });
patch("// ==== 01-util.js ====", `// perfect-freehand 1.2 (MIT, Steve Ruiz): pressure-sensitive stroke outlines\n${pf}\n// ==== 01-util.js ====`, "freehand lib");
patch("toolOpts: { shape: 'rect', penColor: 'ink', penWidth: 3, noteColor: 'yellow' },", "toolOpts: { shape: 'rect', penColor: 'ink', penWidth: 3, noteColor: 'yellow', penTool: localStorage.getItem('studio.board.tool') || 'pen' },", "tool opts");
patch(`      Draft.stroke = { id: uid(), type: 'stroke', x: p.x, y: p.y, w: 1, h: 1, z: 0, props: { pts: [p.x, p.y], color: S.toolOpts.penColor, sw: S.toolOpts.penWidth, bw: 1, bh: 1, abs: true } };
      g = { kind: 'draw', pts: [p.x, p.y], last: p };`, `      const sim = e.pointerType !== 'pen';
      const pr0 = sim ? 0.5 : (e.pressure || 0.5);
      Draft.stroke = { id: uid(), type: 'stroke', x: p.x, y: p.y, w: 1, h: 1, z: 0, props: { pts: [p.x, p.y], pr: [pr0], tool: S.toolOpts.penTool, sim, color: S.toolOpts.penColor, sw: S.toolOpts.penWidth, bw: 1, bh: 1, abs: true } };
      g = { kind: 'draw', pts: [p.x, p.y], pr: [pr0], sim, last: p };`, "pen down");
patch(`        g.pts.push(wp.x, wp.y); g.last = wp;
      }
      Draft.stroke.props.pts = g.pts; Draft.stroke.props.v = g.pts.length;`, `        g.pts.push(wp.x, wp.y); g.pr.push(g.sim ? 0.5 : (ev.pressure || 0.5)); g.last = wp;
      }
      Draft.stroke.props.pts = g.pts; Draft.stroke.props.pr = g.pr; Draft.stroke.props.v = g.pts.length;`, "pen move");
patch(`      const el = newEl('stroke', x1, y1, w, h, { pts: rel, color: S.toolOpts.penColor, sw, bw: w, bh: h });`, `      const fx = S.toolOpts.penTool === 'marker' ? 3 : 1; x1 -= sw * fx; y1 -= sw * fx; x2 += sw * fx; y2 += sw * fx;
      const w2 = Math.max(1, x2 - x1), h2 = Math.max(1, y2 - y1);
      const rel2 = pts.map((v, i) => Math.round((i % 2 ? v - y1 : v - x1) * 10) / 10);
      const el = newEl('stroke', x1, y1, w2, h2, { pts: rel2, pr: g.pr.map((v) => Math.round(v * 100) / 100), tool: S.toolOpts.penTool, sim: g.sim, color: S.toolOpts.penColor, sw, bw: w2, bh: h2 });`, "pen up");
patch(`function strokePath(e) {`, `const FH = { pen: { k: 1.6, thinning: 0.62, a: 1 }, pencil: { k: 0.9, thinning: 0.78, a: 0.82 }, marker: { k: 4.2, thinning: 0, a: 0.5 } };
function fhPath(e) {
  const key = 'f' + e.id + ':' + e.props.pts.length + ':' + (e.props.v || 0);
  let p = pathCache.get(key); if (p) return p;
  const t = FH[e.props.tool] || FH.pen, pts = e.props.pts, pr = e.props.pr || [], arr = [];
  for (let i = 0; i < pts.length; i += 2) arr.push([pts[i], pts[i + 1], pr[i / 2] ?? 0.5]);
  const o = PF.getStroke(arr, { size: (e.props.sw || 3) * t.k, thinning: t.thinning, smoothing: 0.5, streamline: 0.45, simulatePressure: !!e.props.sim && e.props.tool !== 'marker', last: true });
  p = new Path2D();
  if (o.length) { p.moveTo(o[0][0], o[0][1]); for (let i = 1; i < o.length; i++) { const a = o[i], b = o[(i + 1) % o.length]; p.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); } p.closePath(); }
  if (pathCache.size > 3000) pathCache.clear();
  pathCache.set(key, p); return p;
}
function strokePath(e) {`, "freehand path");
patch(`      c.strokeStyle = col(p.color); c.lineWidth = (p.sw || 3) / Math.sqrt(Math.abs(sx * sy) || 1);
      c.lineCap = 'round'; c.lineJoin = 'round';
      c.stroke(strokePath(e));
      c.restore();`, `      if (p.pr) { c.fillStyle = col(p.color); c.globalAlpha = (FH[p.tool] || FH.pen).a; c.fill(fhPath(e)); c.globalAlpha = 1; c.restore(); break; }
      c.strokeStyle = col(p.color); c.lineWidth = (p.sw || 3) / Math.sqrt(Math.abs(sx * sy) || 1);
      c.lineCap = 'round'; c.lineJoin = 'round';
      c.stroke(strokePath(e));
      c.restore();`, "freehand draw");
patch(`    else if (t === 'pen') html = INK_COLORS.map((c) => \`<button class="sw \${S.toolOpts.penColor === c ? 'on' : ''}" data-pc="\${c}" style="background:\${swatchCss(c)}" aria-label="Colour"></button>\`).join('') + '<div class="vsep"></div>' +
      [2, 4, 8].map((w) => \`<button class="tb \${S.toolOpts.penWidth === w ? 'on' : ''}" data-pw="\${w}">\${w === 2 ? 'Fine' : w === 4 ? 'Medium' : 'Bold'}</button>\`).join('');`, `    else if (t === 'pen') {
      const pals = studioPalettes(), cur = localStorage.getItem('studio.board.palette') || '', pal = pals.find((x) => x.name === cur);
      const cols = pal ? pal.colors : INK_COLORS;
      html = [['pen', 'Pen'], ['pencil', 'Pencil'], ['marker', 'Marker']].map(([k, l]) => \`<button class="tb \${S.toolOpts.penTool === k ? 'on' : ''}" data-pt="\${k}">\${l}</button>\`).join('') + '<div class="vsep"></div>' +
        cols.map((c) => \`<button class="sw \${S.toolOpts.penColor === c ? 'on' : ''}" data-pc="\${c}" style="background:\${swatchCss(c)}" aria-label="Colour \${c}"></button>\`).join('') +
        \`<select class="szin" data-palsel style="width:auto;max-width:150px" aria-label="Palette"><option value="">Board colours</option>\${pals.map((x) => \`<option \${x.name === cur ? 'selected' : ''}>\${x.name.replace(/[<&"]/g, '')}</option>\`).join('')}</select>\` + '<div class="vsep"></div>' +
        [1, 2, 4, 8].map((w) => \`<button class="tb \${S.toolOpts.penWidth === w ? 'on' : ''}" data-pw="\${w}">\${w === 1 ? 'Hair' : w === 2 ? 'Fine' : w === 4 ? 'Medium' : 'Bold'}</button>\`).join('');
    }`, "pen flyout");
patch(`      if (b.dataset.nc) S.toolOpts.noteColor = b.dataset.nc;
      renderFly();
    };`, `      if (b.dataset.nc) S.toolOpts.noteColor = b.dataset.nc;
      if (b.dataset.pt) { S.toolOpts.penTool = b.dataset.pt; localStorage.setItem('studio.board.tool', b.dataset.pt); }
      renderFly();
    };
    const ps = fly.querySelector('[data-palsel]');
    if (ps) ps.onchange = () => { localStorage.setItem('studio.board.palette', ps.value); const pal = studioPalettes().find((x) => x.name === ps.value); S.toolOpts.penColor = pal ? pal.colors[0] : 'ink'; renderFly(); };`, "flyout clicks");
patch(`function closePopovers() {`, `function studioPalettes() { try { return JSON.parse(localStorage.getItem('studio.palettes') || '[]'); } catch { return []; } }
  function closePopovers() {`, "palettes");
patch(`h += tb('Rename', 'rename') + tb(P.fill === 'none' ? 'Transparent' : 'Paper', 'ffill') + vsep + tb('PNG', 'png') + tb('PDF', 'pdf') + vsep;`, `h += tb('Rename', 'rename') + tb(P.fill === 'none' ? 'Transparent' : 'Paper', 'ffill') + vsep + tb('PNG', 'png') + tb('PDF', 'pdf') + tb('SVG', 'svg') + tb('To Generative', 'togen') + vsep;`, "frame buttons");
patch(`        case 'pdf': exportFrame(el, 'pdf'); return;`, `        case 'pdf': exportFrame(el, 'pdf'); return;
        case 'svg': { const s = frameSvg(el); if (!s) return; saveBlob(new Blob([s.svg], { type: 'image/svg+xml' }), s.name + '.svg'); return; }
        case 'togen': toGenerative(el); return;`, "frame actions");
patch(`  async function exportFrame(f, kind) {`, `  // the drawing inside a canvas as an SVG for the plotter: centre lines in mm, one Inkscape layer per colour
  function frameSvg(f) {
    const inside = sortedEls().filter((e) => e.type === 'stroke' && rectsIntersect(f, elRect(e)));
    if (!inside.length) { toast('There is no drawing in this canvas.'); return null; }
    const MM = 25.4 / 96, n = (v) => Math.round(v * MM * 100) / 100, layers = new Map();
    for (const e of inside) {
      const p = e.props, sx = e.w / (p.bw || 1), sy = e.h / (p.bh || 1), c = col(p.color);
      const pts = []; for (let i = 0; i < p.pts.length; i += 2) pts.push(n(e.x + p.pts[i] * sx - f.x) + ',' + n(e.y + p.pts[i + 1] * sy - f.y));
      const w = n((p.sw || 3) * (FH[p.tool] || FH.pen).k * 0.6);
      if (!layers.has(c)) layers.set(c, []);
      layers.get(c).push(\`<path d="M\${pts.join(' L')}" fill="none" stroke="\${c}" stroke-width="\${w}" stroke-linecap="round" stroke-linejoin="round"/>\`);
    }
    const name = (f.props.name || 'canvas').replace(/[^\\w\\- ]+/g, '').trim() || 'canvas';
    let i = 0;
    const svg = \`<?xml version="1.0" encoding="UTF-8"?>\\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="\${n(f.w)}mm" height="\${n(f.h)}mm" viewBox="0 0 \${n(f.w)} \${n(f.h)}">\\n\` +
      [...layers].map(([c, ps]) => \`<g inkscape:groupmode="layer" inkscape:label="\${++i} \${c}" id="pen\${i}">\\n\${ps.join('\\n')}\\n</g>\`).join('\\n') + '\\n</svg>\\n';
    return { svg, name };
  }
  function toGenerative(f) {
    const s = frameSvg(f); if (!s) return;
    const r = indexedDB.open('appls');
    r.onupgradeneeded = () => { r.transaction.abort(); };
    r.onerror = () => toast('Open Generative once on this device first.');
    r.onsuccess = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('projects') || !db.objectStoreNames.contains('assets')) { db.close(); toast('Open Generative once on this device first.'); return; }
      const q = db.transaction('projects').objectStore('projects').getAll();
      q.onsuccess = () => {
        const ps = q.result.sort((a, b) => b.updated - a.updated);
        if (!ps.length) { db.close(); toast('No Generative projects on this device yet.'); return; }
        const yy = (t) => { const d = new Date(t); return String(d.getFullYear()).slice(2) + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0'); };
        const label = (p) => (p.tag || yy(p.created)) + ' ' + p.name;
        dialog(\`<h3>To Generative</h3><p>Add “\${s.name}” as an SVG asset to a project.</p><label>Project<select id="tgP" class="szin" style="width:100%;height:34px">\${ps.map((p, i) => \`<option value="\${i}">\${label(p).replace(/[<&"]/g, '')}</option>\`).join('')}</select></label><div class="row"><button class="btn" id="tgC">Cancel</button><button class="btn pri" id="tgO">Add</button></div>\`, (d, close) => {
          d.querySelector('#tgC').onclick = () => { close(); db.close(); };
          d.querySelector('#tgO').onclick = () => {
            const p = ps[+d.querySelector('#tgP').value], name = s.name.toLowerCase().replace(/\\s+/g, '-') + '.svg', blob = new Blob([s.svg], { type: 'image/svg+xml' });
            const t = db.transaction('assets', 'readwrite'); t.objectStore('assets').put({ key: p.id + '/' + name, projectId: p.id, name, mime: 'image/svg+xml', blob, size: blob.size, updated: Date.now() });
            t.oncomplete = () => { db.close(); close(); toast(\`Added to \${label(p)} as \${name}. In the code: s.svg('\${name}')\`, 6000); };
          };
        });
      };
    };
  }
  async function exportFrame(f, kind) {`, "svg and generative");

const out = join(root, "dist/board");
mkdirSync(join(out, "fonts"), { recursive: true });
writeFileSync(join(out, "index.html"), s);
// the board's own content fonts (SIL OFL): Cormorant Garamond for serif text, IBM Plex Sans for notes and shapes
let css = "";
const fonts = [["cormorant-garamond", "Cormorant Garamond", [[500, "normal"], [600, "normal"], [500, "italic"]]], ["ibm-plex-sans", "IBM Plex Sans", [[400, "normal"], [500, "normal"]]]];
for (const [pkg, fam, list] of fonts) {
  const dir = join(root, "node_modules/@fontsource", pkg, "files");
  for (const [w, st] of list) for (const sub of ["latin", "latin-ext"]) {
    const f = `${pkg}-${sub}-${w}-${st}.woff2`;
    if (!existsSync(join(dir, f))) continue;
    copyFileSync(join(dir, f), join(out, "fonts", f));
    css += `@font-face{font-family:'${fam}';font-style:${st};font-weight:${w};font-display:swap;src:url(./${f}) format('woff2')${sub === "latin-ext" ? ";unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1E00-1EFF,U+2C60-2C7F,U+A720-A7FF" : ""}}\n`;
  }
  const lic = join(root, "node_modules/@fontsource", pkg, "LICENSE");
  if (existsSync(lic)) copyFileSync(lic, join(out, "fonts", `LICENSE-${pkg}.txt`));
}
writeFileSync(join(out, "fonts", "board-fonts.css"), css);
const version = Date.now().toString(36);
writeFileSync(join(out, "sw.js"), `const CACHE = "studio-board-${version}";
const RUNTIME = "studio-board-libs";
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(["./", "./fonts/board-fonts.css", "../fonts/fonts.css"])).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith("studio-board-") && k !== CACHE && k !== RUNTIME).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (e) => {
  const req = e.request; if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    if (req.mode === "navigate") { e.respondWith(fetch(req).then((r) => { const c = r.clone(); caches.open(CACHE).then((x) => x.put("./", c)); return r; }).catch(() => caches.match("./"))); return; }
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((r) => { const c = r.clone(); caches.open(CACHE).then((x) => x.put(req, c)); return r; })));
    return;
  }
  if (url.hostname === "cdnjs.cloudflare.com") e.respondWith(caches.open(RUNTIME).then(async (c) => (await c.match(req)) || fetch(req).then((r) => { if (r.ok) c.put(req, r.clone()); return r; })));
});
`);
console.log("board: built");
