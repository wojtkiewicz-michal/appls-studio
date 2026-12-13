// Builds the Studio shell into dist/ and each module into dist/<module>/.
import { execSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const run = (cmd, cwd = root) => { console.log("› " + cmd); execSync(cmd, { cwd, stdio: "inherit" }); };
run("node scripts/fonts.mjs");
run("node shell/scripts/prebuild.mjs");
run("npx tsc --noEmit -p shell");
run("npx vite build shell --outDir ../dist --emptyOutDir");
run("node scripts/contact-sheet.mjs");
run("node scripts/board.mjs");
for (const m of ["generative", "image"]) {
  run(`node apps/${m}/scripts/prebuild.mjs`);
  run(`npx tsc --noEmit -p apps/${m}`);
  run(`npx vite build apps/${m} --outDir ../../dist/${m} --emptyOutDir`);
}
