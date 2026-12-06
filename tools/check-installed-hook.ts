/** Gate: the installed (hooksPath-resolved) hook matches the published checksum. */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { publishedSum, sha256File } from "../src/installer/checksum";

const root = resolve(import.meta.dir, "..");
const r = spawnSync("git", ["rev-parse", "--git-path", "hooks"], { cwd: root, encoding: "utf8" });
const hooksDir = (r.stdout ?? "").replace(/\n+$/, "");
const installed = isAbsolute(hooksDir)
  ? join(hooksDir, "prepare-commit-msg")
  : resolve(root, hooksDir, "prepare-commit-msg");

if (!existsSync(installed)) {
  process.stderr.write(`check-installed-hook: no hook at ${installed}\n`);
  process.exit(1);
}
const want = publishedSum(readFileSync(join(root, "checksums.txt"), "utf8"), "prepare-commit-msg");
const got = sha256File(installed);
if (want === got) {
  process.stdout.write("check-installed-hook: installed hook matches published checksum\n");
} else {
  process.stderr.write(`check-installed-hook: STALE installed hook (want ${want}, got ${got})\n`);
  process.exit(1);
}
