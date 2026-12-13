// Copies Inter Tight and IBM Plex Mono (SIL OFL) from npm into shared/fonts, used by the shell and every module.
import { mkdirSync, copyFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "shared/fonts");
mkdirSync(out, { recursive: true });
const want = [["inter-tight", [400, 500, 600]], ["ibm-plex-mono", [400, 500]]];
for (const [fam, ws] of want) {
  const dir = join(root, "node_modules/@fontsource", fam, "files");
  for (const w of ws) for (const sub of ["latin", "latin-ext"]) {
    const f = `${fam}-${sub}-${w}-normal.woff2`;
    if (existsSync(join(dir, f))) copyFileSync(join(dir, f), join(out, f));
  }
  const lic = join(root, "node_modules/@fontsource", fam, "LICENSE");
  if (existsSync(lic)) copyFileSync(lic, join(out, `LICENSE-${fam}.txt`));
}
