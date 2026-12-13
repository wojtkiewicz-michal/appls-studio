// Draws the Studio icons (white sheet, grid, crosshair, register code block) so the repo holds text files only.
import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const crcT = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const o = Buffer.alloc(12 + d.length); o.writeUInt32BE(d.length, 0); o.write(t, 4); d.copy(o, 8); o.writeUInt32BE(crc(Buffer.concat([Buffer.from(t), d])), 8 + d.length); return o; };
function png(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
function icon(size, pad) {
  const SS = 3, S = size * SS, out = Buffer.alloc(size * size * 3);
  const p = pad * S, span = S - 2 * p;
  const col = (x, y) => {
    // white ground, fine grid, heavier frame, a black code block and a crosshair
    if (x < p || y < p || x > S - p || y > S - p) return [255, 255, 255];
    const u = (x - p) / span, v = (y - p) / span;
    const lw = 1.2 / 100;
    if (u < 0.012 || v < 0.012 || u > 0.988 || v > 0.988) return [28, 28, 27];
    if (u > 0.1 && u < 0.36 && v > 0.1 && v < 0.36) return [28, 28, 27];
    if ((Math.abs(u - 0.64) < lw * 1.4 && v > 0.48 && v < 0.8) || (Math.abs(v - 0.64) < lw * 1.4 && u > 0.48 && u < 0.8)) return [28, 28, 27];
    const g = (t, n) => Math.abs(t * n - Math.round(t * n)) < 0.03;
    if (g(u, 5) || g(v, 5)) return [207, 205, 199];
    if (g(u, 25) || g(v, 25)) return [236, 235, 231];
    return [255, 255, 255];
  };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const acc = [0, 0, 0];
    for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) { const c = col(x * SS + i, y * SS + j); acc[0] += c[0]; acc[1] += c[1]; acc[2] += c[2]; }
    const o = (y * size + x) * 3; out[o] = acc[0] / 9; out[o + 1] = acc[1] / 9; out[o + 2] = acc[2] / 9;
  }
  return png(size, size, out);
}
mkdirSync(join(root, "public/icons"), { recursive: true });
writeFileSync(join(root, "public/icons/icon-192.png"), icon(192, 0.1));
writeFileSync(join(root, "public/icons/icon-512.png"), icon(512, 0.1));
writeFileSync(join(root, "public/icons/icon-512-maskable.png"), icon(512, 0.2));
writeFileSync(join(root, "public/icons/apple-touch-icon.png"), icon(180, 0.1));
console.log("shell prebuild: icons ready");
