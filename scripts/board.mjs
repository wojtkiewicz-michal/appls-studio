// Puts Michal's board (the Miro-like app that runs on his Cloudflare Worker) into Studio as module board/.
// Source: apps/board/board.html, the page the Worker serves (taken from worker.js, unchanged).
// The same app, patched at build: Studio type and colours for the interface (board content keeps its own
// fonts), Studio's light/dark, a "← Studio" link, offline support, and its sync pointed at the Worker's
// /api with a Cloudflare Access service token kept on this device (Studio › Settings › Board).
// To update the board later: put the new page into apps/board/board.html and rebuild.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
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
