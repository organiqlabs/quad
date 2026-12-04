/** Security invariants for the rewritten hook. */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { isExcluded, parseRegistry } from "../../src/shared/registry";
import { messageFile, runHook, scratchRepo, stage } from "../helpers/repo";
import { stubApi } from "../helpers/server";

const root = resolve(import.meta.dir, "../..");

describe("security invariants", () => {
  test("every registry sentinel is excluded by the generated matcher", () => {
    const registry = parseRegistry(readFileSync(join(root, "secret-excludes.registry"), "utf8"));
    for (const sentinel of registry.sentinels) {
      expect(isExcluded(sentinel.path, registry.entries)).toBe(true);
    }
  });

  test("a staged secret never reaches the API body", async () => {
    const stub = stubApi();
    const s = scratchRepo("security-secret");
    try {
      stage(s, "config/.env", "SENTINEL_TOKEN=abc123\n");
      stage(s, "safe.txt", "visible content\n");
      const msg = messageFile(s);
      await runHook(s, [msg], { GEMINI_API_KEY: "k", GEMINI_API_URL: stub.url });
      expect(stub.bodies.length).toBe(1);
      expect(stub.bodies[0]).toContain("visible content");
      expect(stub.bodies[0]).not.toContain("SENTINEL_TOKEN");
      expect(stub.keys[0]).toBe("k");
    } finally {
      stub.stop();
      s.cleanup();
    }
  });

  test("the API key never appears in argv", () => {
    const hook = readFileSync(join(root, "prepare-commit-msg"), "utf8");
    expect(hook).not.toContain("--api-key");
    expect(hook).not.toContain("x-goog-api-key: ${GEMINI_API_KEY}");
  });

  test("unsafe API keys are refused before any request", async () => {
    const stub = stubApi();
    const s = scratchRepo("security-key");
    try {
      stage(s, "a.txt", "x\n");
      const msg = messageFile(s);
      const r = await runHook(s, [msg], { GEMINI_API_KEY: 'bad"key', GEMINI_API_URL: stub.url });
      expect(r.code).toBe(0);
      expect(r.stderr).toContain("unsafe");
      expect(stub.bodies.length).toBe(0);
    } finally {
      stub.stop();
      s.cleanup();
    }
  });

  test("endpoint overrides are documented with an explicit warning", () => {
    const readme = readFileSync(join(root, "README.md"), "utf8");
    for (const name of ["GEMINI_API_URL", "QUAD_RAW_URL", "QUAD_RAW", "QUAD_TAG"]) {
      expect(readme).toContain(name);
    }
    expect(readme).toContain("test seams, not production settings");
    expect(readme).toContain("**Warning:** these variables choose the source");
    const knobBlock = readme
      .split("<!-- BEGIN GENERATED KNOBS -->")[1]!
      .split("<!-- END GENERATED KNOBS -->")[0]!;
    expect(knobBlock).not.toContain("GEMINI_API_URL");
  });
});
