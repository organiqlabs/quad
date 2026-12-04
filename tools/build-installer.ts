/** Bundle the installer into a single artifact the curl bootstrap can download. */
import { spawnSync } from "node:child_process";
import { chmodSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const out = join(root, "installer.js");
const r = spawnSync(
  "bun",
  ["build", join(root, "src/installer/main.ts"), "--target", "bun", "--outfile", out],
  { encoding: "utf8" },
);
if (r.error || r.status !== 0) {
  process.stderr.write(`${r.stderr ?? r.error ?? "bun build failed"}\n`);
  process.exit(1);
}
chmodSync(out, 0o644);
process.stdout.write(`built ${out} (${readFileSync(out).byteLength} bytes)\n`);
