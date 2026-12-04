import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT } from "./helpers/repo";

function check(cwd: string): { code: number; out: string; err: string } {
  const r = spawnSync("bun", ["run", join(cwd, "tools/check-version.ts")], {
    cwd,
    env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1" } as Record<string, string>,
    encoding: "utf8",
  });
  return { code: r.status ?? -1, out: r.stdout ?? "", err: r.stderr ?? "" };
}

describe("check-version", () => {
  test("passes on the clean checkout", () => {
    const r = check(ROOT);
    expect(r.code).toBe(0);
    expect(r.out).toContain("all release references match TAG=");
  });

  test("fails rather than passing vacuously outside a git clone", () => {
    const tmp = mkdtempSync(join(tmpdir(), "quad-version-"));
    try {
      mkdirSync(join(tmp, "tools"));
      copyFileSync(join(ROOT, "tools/check-version.ts"), join(tmp, "tools/check-version.ts"));
      copyFileSync(join(ROOT, "install.sh"), join(tmp, "install.sh"));
      const r = check(tmp);
      expect(r.code).toBe(1);
      expect(r.err).toContain("could not scan tracked files");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("fails when a release-bearing file disagrees with TAG", () => {
    const tmp = mkdtempSync(join(tmpdir(), "quad-version-"));
    try {
      mkdirSync(join(tmp, "tools"));
      copyFileSync(join(ROOT, "tools/check-version.ts"), join(tmp, "tools/check-version.ts"));
      copyFileSync(join(ROOT, "install.sh"), join(tmp, "install.sh"));
      spawnSync("git", ["init", "-q"], { cwd: tmp });
      spawnSync("git", ["config", "user.email", "t@t"], { cwd: tmp });
      spawnSync("git", ["config", "user.name", "t"], { cwd: tmp });
      writeFileSync(join(tmp, "README.md"), "v1.0.2\n");
      spawnSync("git", ["add", "."], { cwd: tmp });
      spawnSync("git", ["commit", "-q", "-m", "init"], { cwd: tmp });
      writeFileSync(join(tmp, "README.md"), "v9.9.9\n");
      const r = check(tmp);
      expect(r.code).toBe(1);
      expect(r.err).toContain("disagree");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
