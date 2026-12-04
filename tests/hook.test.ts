import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { messageFile, runHook, scratchRepo, stage } from "./helpers/repo";
import { stubApi } from "./helpers/server";

describe("hook end-to-end", () => {
  test("writes a draft above the comment block and exits 0", async () => {
    const stub = stubApi();
    const s = scratchRepo("hook-success");
    try {
      stage(s, "feature.ts", "export const x = 1;\n");
      const msg = messageFile(s);
      const r = await runHook(s, [msg], {
        GEMINI_API_KEY: "k",
        GEMINI_API_URL: stub.url,
      });
      expect(r.code).toBe(0);
      expect(r.stderr).toBe("");
      expect(readFileSync(msg, "utf8")).toContain("feat: add a thing");
      expect(readFileSync(msg, "utf8")).toContain("# comment");
      expect(stub.keys[0]).toBe("k");
    } finally {
      stub.stop();
      s.cleanup();
    }
  });

  test("never blocks: unset key warns and leaves the file untouched", async () => {
    const s = scratchRepo("hook-no-key");
    try {
      stage(s, "a.txt", "x\n");
      const msg = messageFile(s);
      const before = readFileSync(msg, "utf8");
      const r = await runHook(s, [msg], { GEMINI_API_KEY: "" });
      expect(r.code).toBe(0);
      expect(r.stderr).toContain("GEMINI_API_KEY not set");
      expect(readFileSync(msg, "utf8")).toBe(before);
    } finally {
      s.cleanup();
    }
  });

  test("silent skips produce no output and no API call", async () => {
    const stub = stubApi();
    const s = scratchRepo("hook-skips");
    try {
      stage(s, "a.txt", "x\n");
      const msg = messageFile(s);
      const skip = await runHook(s, [msg], {
        SKIP_AI_COMMIT: "1",
        GEMINI_API_KEY: "k",
        GEMINI_API_URL: stub.url,
      });
      expect(skip.code).toBe(0);
      expect(skip.stderr).toBe("");
      const src = await runHook(s, [msg, "message"], {
        GEMINI_API_KEY: "k",
        GEMINI_API_URL: stub.url,
      });
      expect(src.code).toBe(0);
      expect(src.stderr).toBe("");
      expect(stub.bodies.length).toBe(0);
    } finally {
      stub.stop();
      s.cleanup();
    }
  });

  test("an existing non-comment message is left untouched", async () => {
    const stub = stubApi();
    const s = scratchRepo("hook-existing");
    try {
      stage(s, "a.txt", "x\n");
      const msg = messageFile(s, "fix: already written\n\n# comment\n");
      const before = readFileSync(msg, "utf8");
      const r = await runHook(s, [msg], { GEMINI_API_KEY: "k", GEMINI_API_URL: stub.url });
      expect(r.code).toBe(0);
      expect(r.stderr).toBe("");
      expect(readFileSync(msg, "utf8")).toBe(before);
      expect(stub.bodies.length).toBe(0);
    } finally {
      stub.stop();
      s.cleanup();
    }
  });

  test("an empty staged diff exits silently", async () => {
    const stub = stubApi();
    const s = scratchRepo("hook-empty");
    try {
      const msg = messageFile(s);
      const r = await runHook(s, [msg], { GEMINI_API_KEY: "k", GEMINI_API_URL: stub.url });
      expect(r.code).toBe(0);
      expect(r.stderr).toBe("");
      expect(stub.bodies.length).toBe(0);
    } finally {
      stub.stop();
      s.cleanup();
    }
  });

  test("a malformed API response warns without blocking", async () => {
    const stub = stubApi({ error: { message: "quota exceeded" } });
    const s = scratchRepo("hook-error");
    try {
      stage(s, "a.txt", "x\n");
      const msg = messageFile(s);
      const before = readFileSync(msg, "utf8");
      const r = await runHook(s, [msg], { GEMINI_API_KEY: "k", GEMINI_API_URL: stub.url });
      expect(r.code).toBe(0);
      expect(r.stderr).toContain("no message generated");
      expect(readFileSync(msg, "utf8")).toBe(before);
    } finally {
      stub.stop();
      s.cleanup();
    }
  });

  test("no Bun on PATH degrades to a warning with exit 0", async () => {
    const s = scratchRepo("hook-no-bun");
    try {
      const msg = messageFile(s);
      const r = await runHook(s, [msg], { PATH: "/usr/bin:/bin", GEMINI_API_KEY: "k" });
      expect(r.code).toBe(0);
      expect(r.stderr).toContain("bun not found");
      expect(readFileSync(msg, "utf8")).toBe("# comment\n");
    } finally {
      s.cleanup();
    }
  });
});
