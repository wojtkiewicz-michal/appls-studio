// Copies the Geist fonts from npm and draws the app icons, so the repo holds text files only.
import { mkdirSync, copyFileSync, writeFileSync, existsSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const geist = join(root, "../../node_modules/geist/dist/fonts");
mkdirSync(join(root, "src/fonts"), { recursive: true });
copyFileSync(join(geist, "geist-sans/Geist-Variable.woff2"), join(root, "src/fonts/Geist-Variable.woff2"));
copyFileSync(join(geist, "geist-mono/GeistMono-Regular.woff2"), join(root, "src/fonts/GeistMono-Regular.woff2"));
const lic = join(root, "../../node_modules/geist/LICENSE.txt");
if (existsSync(lic)) copyFileSync(lic, join(root, "src/fonts/OFL.txt"));

// ---- icons: a disc seen in a 3 × 3 wall of slightly tilted mirrors, antialiased by supersampling
const crcT = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const o = Buffer.alloc(12 + d.length); o.writeUInt32BE(d.length, 0); o.write(t, 4); d.copy(o, 8); o.writeUInt32BE(crc(Buffer.concat([Buffer.from(t), d])), 8 + d.length); return o; };
function png(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
function icon(size, padFrac) {
  const SS = 3, S = size * SS;
  const hex = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
  const bg = hex("#0f0f0f"), paper = hex("#F2EEE6"), ink = hex("#1c1b19"), blue = hex("#2b3f73");
  const p = padFrac * S, span = S - 2 * p, n = 3, cell = span / n, gap = Math.max(2, S / 90);
  const shifts = [[0.06, -0.04], [-0.05, 0.02], [0.03, 0.07], [-0.07, -0.03], [0, 0], [0.06, 0.03], [0.02, -0.07], [-0.04, 0.05], [0.07, -0.02]];
  const out = Buffer.alloc(size * size * 3);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const acc = [0, 0, 0];
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      const X = x * SS + sx + 0.5, Y = y * SS + sy + 0.5;
      let c = bg;
      const i = Math.floor((X - p) / cell), j = Math.floor((Y - p) / cell);
      if (i >= 0 && i < n && j >= 0 && j < n) {
        const lx = X - p - i * cell, ly = Y - p - j * cell;
        if (lx > gap / 2 && lx < cell - gap / 2 && ly > gap / 2 && ly < cell - gap / 2) {
          const [dx, dy] = shifts[j * n + i];
          const u = (X - p) / span + dx, v = (Y - p) / span + dy, r = Math.hypot(u - 0.5, v - 0.5);
          c = r < 0.3 ? blue : r < 0.33 ? ink : paper;
        }
      }
      acc[0] += c[0]; acc[1] += c[1]; acc[2] += c[2];
    }
    const o = (y * size + x) * 3;
    for (let k = 0; k < 3; k++) out[o + k] = Math.round(acc[k] / (SS * SS));
  }
  return png(size, size, out);
}
const ic = join(root, "public/icons");
mkdirSync(ic, { recursive: true });
for (const [name, size, pad] of [["icon-192.png", 192, 0.12], ["icon-512.png", 512, 0.12], ["icon-512-maskable.png", 512, 0.22], ["apple-touch-icon.png", 180, 0.1]]) {
  if (!existsSync(join(ic, name)) || process.argv.includes("--force")) writeFileSync(join(ic, name), icon(size, pad));
}
console.log("prebuild: fonts copied, icons ready");
