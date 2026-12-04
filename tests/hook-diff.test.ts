import { describe, expect, test } from "bun:test";
import { resolveKnobs } from "../src/hook/knobs";
import { collectDiff } from "../src/hook/diff";
import { EXCLUDES } from "../src/hook/excludes";
import { isExcluded, parseRegistry } from "../src/shared/registry";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { gitCmd, scratchRepo, stage } from "./helpers/repo";

const root = resolve(import.meta.dir, "..");

describe("diff collection", () => {
  test("registry paths are excluded from the staged diff", () => {
    const registry = parseRegistry(readFileSync(join(root, "secret-excludes.registry"), "utf8"));
    expect(EXCLUDES.length).toBe(registry.entries.length);
    for (const sentinel of registry.sentinels) {
      expect(isExcluded(sentinel.path, registry.entries)).toBe(true);
    }
  });

  test("a staged secret file never reaches the diff payload", () => {
    const s = scratchRepo("diff-secret");
    try {
      stage(s, "secret.env", "API_KEY=SENTINEL\n");
      stage(s, "safe.txt", "visible\n");
      const ctx = collectDiff(resolveKnobs({}).knobs, s.dir);
      expect(ctx).not.toBeNull();
      expect(ctx!.diff).toContain("visible");
      expect(ctx!.diff).not.toContain("SENTINEL");
    } finally {
      s.cleanup();
    }
  });

  test("an over-budget diff is truncated with a line-boundary note", () => {
    const s = scratchRepo("diff-truncate");
    try {
      const lines = Array.from({ length: 60 }, (_, i) => `line ${i} with some content here`).join(
        "\n",
      );
      stage(s, "big.txt", `${lines}\n`);
      const ctx = collectDiff(resolveKnobs({ GEMINI_MAX_INPUT_TOKENS: "2001" }).knobs, s.dir);
      expect(ctx).not.toBeNull();
      expect(ctx!.note).toContain("cut at a line boundary");
      expect(ctx!.note).toContain("input budget 2001 tokens");
    } finally {
      s.cleanup();
    }
  });

  test("detached HEAD renders a short SHA instead of a bare Branch line", () => {
    const s = scratchRepo("diff-detached");
    try {
      stage(s, "a.txt", "x\n");
      gitCmd(s, ["checkout", "--detach", "-q"]);
      const ctx = collectDiff(resolveKnobs({}).knobs, s.dir);
      expect(ctx!.branch).toMatch(/^detached at [0-9a-f]{7,40}$/);
    } finally {
      s.cleanup();
    }
  });
  test("a stat larger than 4000 bytes is capped with the truncation note", () => {
    const s = scratchRepo("diff-statcap");
    try {
      for (let i = 0; i < 100; i += 1) {
        const name = `very-long-descriptive-file-name-${String(i).padStart(3, "0")}-with-suffix.txt`;
        stage(s, name, "x\n");
      }
      const ctx = collectDiff(resolveKnobs({ GEMINI_MAX_INPUT_TOKENS: "9000" }).knobs, s.dir);
      expect(ctx).not.toBeNull();
      expect(ctx!.stat).toContain("Diff stat truncated to the last 4000 bytes.");
    } finally {
      s.cleanup();
    }
  });
});
