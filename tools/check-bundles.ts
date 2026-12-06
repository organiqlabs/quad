/**
 * Gate: published bundles byte-match a fresh rebuild from src/.
 * Copies src/ and tools/ into a scratch dir, rebuilds there, and compares.
 */
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const tmp = mkdtempSync(join(tmpdir(), "quad-bundles-"));
try {
  cpSync(join(root, "src"), join(tmp, "src"), { recursive: true });
  cpSync(join(root, "tools"), join(tmp, "tools"), { recursive: true });
  for (const builder of ["build-hook.ts", "build-installer.ts"]) {
    const r = spawnSync("bun", ["run", join(tmp, "tools", builder)], {
      cwd: tmp,
      encoding: "utf8",
    });
    if (r.error || r.status !== 0) {
      process.stderr.write(r.stderr ?? String(r.error ?? "bundle build failed"));
      process.exit(r.status ?? 1);
    }
  }
  for (const name of ["prepare-commit-msg", "installer.ts"]) {
    const committed = readFileSync(join(root, name));
    const rebuilt = readFileSync(join(tmp, name));
    if (!committed.equals(rebuilt)) {
      process.stderr.write(
        `check-bundles: ${name} is stale relative to src/; run \`bun run build\` then \`bun run checksums\`\n`,
      );
      process.exit(1);
    }
  }
  process.stdout.write("check-bundles: published bundles match a fresh rebuild\n");
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
