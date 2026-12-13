import { defineConfig, type Plugin } from "vite";

// Writes sw.js after the build with every shell file, so Studio opens offline once opened online.
// Each module (generative/, image/) has its own service worker for its own folder.
function serviceWorker(): Plugin {
  return {
    name: "studio-sw",
    apply: "build",
    generateBundle(_, bundle) {
      const files = Object.keys(bundle).filter((f) => !f.endsWith(".map"));
      const assets = ["./", "./index.html", "./manifest.webmanifest", "./icons/icon-192.png", "./icons/icon-512.png", "./icons/apple-touch-icon.png", ...files.map((f) => "./" + f)];
      const version = Date.now().toString(36);
      const sw = `const CACHE = "studio-${version}";
const ASSETS = ${JSON.stringify([...new Set(assets)])};
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith("studio-") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (e) => {
  const req = e.request; const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;
  const base = new URL("./", self.registration.scope).pathname;
  const rel = url.pathname.slice(base.length);
  if (rel.startsWith("generative/") || rel.startsWith("image/") || rel.startsWith("contact-sheet/") || rel.startsWith("board/")) return; // modules have their own worker
  if (req.mode === "navigate") {
    e.respondWith(fetch(req).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put("./index.html", copy)); return r; }).catch(() => caches.match("./index.html")));
    return;
  }
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); return r; })));
});
`;
      this.emitFile({ type: "asset", fileName: "sw.js", source: sw });
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [serviceWorker()],
  build: { target: "es2022", sourcemap: false, chunkSizeWarningLimit: 2000 },
  define: { __BUILD__: JSON.stringify(new Date().toISOString().slice(0, 16).replace("T", " ")) },
});
