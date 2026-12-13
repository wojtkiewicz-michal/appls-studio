// Puts Contact Sheet into Studio: reads apps/contact-sheet/contact-sheet.html unchanged and writes
// dist/contact-sheet/index.html with the Studio theme, fonts, back link and offline support patched in.
// To update Contact Sheet later, replace contact-sheet.html with the new file and rebuild.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, copyFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let s = readFileSync(join(root, "apps/contact-sheet/contact-sheet.html"), "utf8");
const patch = (find, repl, label) => {
  if (!s.includes(find)) throw new Error(`Contact Sheet patch not applied (${label}): the file has changed; update scripts/contact-sheet.mjs`);
  s = s.replace(find, repl);
};
// 1. fonts and install: Studio's own fonts instead of Google Fonts, one Studio install, theme before first paint
s = s.replace(/<link rel="preconnect" href="https:\/\/fonts\.googleapis\.com">\s*<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com[^"]*">/, () =>
  `<meta name="theme-color" content="#FFFFFF">
<script>document.documentElement.dataset.theme = localStorage.getItem("studio.theme") === "dark" ? "dark" : "light";</script>
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Studio">
<link rel="manifest" href="../manifest.webmanifest">
<link rel="icon" href="../icons/icon-192.png">
<link rel="apple-touch-icon" href="../icons/apple-touch-icon.png">
<link rel="stylesheet" href="../fonts/fonts.css">`);
if (s.includes("fonts.googleapis.com")) throw new Error("Contact Sheet patch not applied (fonts)");
// 2. Studio colours and type on top of Contact Sheet's own variables (its selection highlight stays)
patch("</style>\n</head>", `</style>
<style>
/* APPLS Studio theme (specs/Studio-UI-style.md) */
[data-theme=light]{--bg:#FFFFFF;--panel:#FFFFFF;--panel2:#F1F0EC;--panel3:#E6E4DF;--line:#D9D7D2;--line2:#B9B6AF;--text:#1C1C1B;--mute:#66635C;--dim:#8A877F;--acc:#1C1C1B;--accink:#FFFFFF;--sel:#1C1C1B;--side:#F1F0EC;--side2:#E6E4DF;--sideline:#B9B6AF;--sidetext:#1C1C1B;--tile:#ECEBE7;--dot:#D9D7D2}
[data-theme=dark]{--bg:#141413;--panel:#141413;--panel2:#1C1C1A;--panel3:#2A2A27;--line:#2E2D2A;--line2:#4A4842;--text:#ECE9E2;--mute:#A19D94;--dim:#6A675F;--acc:#ECE9E2;--accink:#141413;--sel:#ECE9E2;--side:#222220;--side2:#2A2A27;--sideline:#4A4842;--sidetext:#ECE9E2;--tile:#1C1C1A;--dot:#2E2D2A}
[data-theme]{--sans:'Inter Tight',system-ui,-apple-system,'Segoe UI',sans-serif;--serif:'Inter Tight',system-ui,-apple-system,'Segoe UI',sans-serif;--mono:'IBM Plex Mono',ui-monospace,Menlo,monospace}
.studio-back{display:block;font:500 11px var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--mute);text-decoration:none;margin-bottom:10px}
.studio-back:hover{color:var(--text)}
body.fold .studio-back{display:none}
</style>
</head>`, "theme");
// 3. back to Studio
patch('<div class="brand"><div class="bt">Contact Sheet', '<div class="brand"><div class="bt"><a class="studio-back" href="../">← Studio</a>Contact Sheet', "back link");
// 4. one theme for Studio and every module
patch("function applyTheme() {\n  document.documentElement.dataset.theme = S.settings.theme || 'dark';\n  document.body.dataset.theme = S.settings.theme || 'dark';",
  "function studioTheme() { return localStorage.getItem('studio.theme') === 'dark' ? 'dark' : 'light'; }\nwindow.addEventListener('storage', (e) => { if (e.key === 'studio.theme') applyTheme(); });\nfunction applyTheme() {\n  S.settings.theme = studioTheme();\n  document.documentElement.dataset.theme = S.settings.theme;\n  document.body.dataset.theme = S.settings.theme;", "applyTheme");
patch("$('#bTheme').onclick = () => { S.settings.theme = S.settings.theme === 'light' ? 'dark' : 'light'; applyTheme(); saveUISoon(); };",
  "$('#bTheme').onclick = () => { localStorage.setItem('studio.theme', studioTheme() === 'light' ? 'dark' : 'light'); applyTheme(); saveUISoon(); };", "theme button");
// 5. offline
const at = s.lastIndexOf("</body>");
if (at < 0) throw new Error("Contact Sheet patch not applied (body)");
s = s.slice(0, at) + `<script>if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});</script>\n` + s.slice(at);

const out = join(root, "dist/contact-sheet");
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "index.html"), s);
const version = Date.now().toString(36);
writeFileSync(join(out, "sw.js"), `const CACHE = "studio-cs-${version}";
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(["./", "../fonts/fonts.css"])).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith("studio-cs-") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (e) => {
  const req = e.request; if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;
  if (req.mode === "navigate") { e.respondWith(fetch(req).then((r) => { const c = r.clone(); caches.open(CACHE).then((x) => x.put("./", c)); return r; }).catch(() => caches.match("./"))); return; }
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((r) => { const c = r.clone(); caches.open(CACHE).then((x) => x.put(req, c)); return r; })));
});
`);
// fonts shared by Contact Sheet (the shell and the other modules bundle their own copy)
const fdir = join(root, "dist/fonts"); mkdirSync(fdir, { recursive: true });
let css = "";
for (const f of readdirSync(join(root, "shared/fonts"))) {
  copyFileSync(join(root, "shared/fonts", f), join(fdir, f));
  const m = f.match(/^(inter-tight|ibm-plex-mono)-(latin(?:-ext)?)-(\d+)-normal\.woff2$/);
  if (m) css += `@font-face{font-family:'${m[1] === "inter-tight" ? "Inter Tight" : "IBM Plex Mono"}';font-style:normal;font-weight:${m[3]};font-display:swap;src:url(./${f}) format('woff2')${m[2] === "latin-ext" ? ";unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1E00-1EFF,U+2C60-2C7F,U+A720-A7FF" : ""}}\n`;
}
writeFileSync(join(fdir, "fonts.css"), css);
console.log("contact sheet: built");
