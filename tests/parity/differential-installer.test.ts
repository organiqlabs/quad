/** Differential installer parity: frozen bash installer vs Bun installer, --dir mode. */
import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, scratchRepo } from "../helpers/repo";

const OLD_INSTALLER = join(ROOT, "tests/parity/reference/install.sh");

function serve() {
  const hook = readFileSync(join(ROOT, "prepare-commit-msg"));
  const sum = `${createHash("sha256").update(hook).digest("hex")}  prepare-commit-msg\n`;
  return Bun.serve({
    port: 0,
    fetch(req) {
      if (req.url.endsWith("checksums.txt")) return new Response(sum);
      if (req.url.endsWith("prepare-commit-msg")) return new Response(hook);
      return new Response("not found", { status: 404 });
    },
  });
}

function oldInstall(repo: string, url: string, env: NodeJS.ProcessEnv) {
  const bin = join(repo, "stubbin");
  mkdirSync(bin, { recursive: true });
  const hookPath = join(ROOT, "prepare-commit-msg");
  const sum = `${createHash("sha256").update(readFileSync(hookPath)).digest("hex")}  prepare-commit-msg\n`;
  writeFileSync(
    join(bin, "curl"),
    [
      "#!/usr/bin/env bash",
      'out=""',
      'url=""',
      'prev=""',
      'for a in "$@"; do',
      '  if [ "$prev" = "-o" ]; then out="$a"; fi',
      '  case "$a" in http*|https*) url="$a" ;; esac',
      '  prev="$a"',
      "done",
      `case "$url" in`,
      `  */checksums.txt) printf '%s' '${sum}' ;;`,
      `  *) cat '${hookPath}' ;;`,
      'esac > "${out:-/dev/stdout}"',
    ].join("\n"),
  );
  spawnSync("chmod", ["+x", join(bin, "curl")]);
  return spawnSync("bash", [OLD_INSTALLER, "--dir", repo], {
    cwd: repo,
    env: { ...env, QUAD_RAW_URL: url, PATH: `${bin}:${env.PATH ?? ""}` } as Record<string, string>,
    encoding: "utf8",
  });
}

describe("differential installer parity", () => {
  test("--dir places the same hook bytes and exits 0 in both implementations", async () => {
    const server = serve();
    const oldRepo = scratchRepo("parity-install-old");
    const newRepo = scratchRepo("parity-install-new");
    try {
      const url = `http://localhost:${server.port}`;
      const old = oldInstall(oldRepo.dir, url, oldRepo.env);
      if (old.status !== 0) throw new Error(`old installer failed: ${old.stderr}`);
      const proc = Bun.spawn(["bash", join(ROOT, "install.sh"), "--dir", newRepo.dir], {
        cwd: newRepo.dir,
        env: { ...newRepo.env, QUAD_RAW_URL: url } as Record<string, string>,
        stdout: "pipe",
        stderr: "pipe",
      });
      const newCode = await proc.exited;
      expect(newCode).toBe(old.status ?? -1);
      const oldDest = join(oldRepo.dir, ".git/hooks/prepare-commit-msg");
      const newDest = join(newRepo.dir, ".git/hooks/prepare-commit-msg");
      expect(existsSync(oldDest)).toBe(true);
      expect(existsSync(newDest)).toBe(true);
      expect(readFileSync(newDest, "utf8")).toBe(readFileSync(oldDest, "utf8"));
    } finally {
      server.stop();
      oldRepo.cleanup();
      newRepo.cleanup();
    }
  });
});
