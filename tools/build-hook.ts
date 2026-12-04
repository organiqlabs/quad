/**
 * Build the single published prepare-commit-msg artifact: a POSIX sh preamble that
 * hands off to Bun, followed by the bundled TypeScript hook.
 */
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const PREAMBLE = [
  "#!/bin/sh",
  "':' //; command -v bun >/dev/null 2>&1 || { printf 'quad: bun not found\\n' >&2; exit 0; }; exec bun \"$0\" \"$@\"",
  "// quad-hook-signature: managed",
].join("\n");

const root = resolve(import.meta.dir, "..");
const out = join(root, "prepare-commit-msg");
const scratch = mkdtempSync(join(tmpdir(), "quad-build-"));
try {
  const bundled = join(scratch, "hook.js");
  const r = spawnSync(
    "bun",
    ["build", join(root, "src/hook/main.ts"), "--target", "bun", "--outfile", bundled],
    { encoding: "utf8" },
  );
  if (r.error || r.status !== 0) {
    process.stderr.write(`${r.stderr ?? r.error ?? "bun build failed"}\n`);
    process.exit(1);
  }
  let body = readFileSync(bundled, "utf8");
  // main.ts carries the same preamble for direct `bun src/hook/main.ts` runs; strip it
  // so the published artifact has exactly one.
  for (const line of PREAMBLE.split("\n")) {
    if (body.startsWith(`${line}\n`)) body = body.slice(line.length + 1);
  }
  writeFileSync(out, `${PREAMBLE}\n${body}`, { mode: 0o755 });
  chmodSync(out, 0o755);
  process.stdout.write(`built ${out}\n`);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
