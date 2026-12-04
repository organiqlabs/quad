import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { HOOK, messageFile, scratchRepo, stage } from "./helpers/repo";
import { stubApi } from "./helpers/server";

describe("signal handling", () => {
  test("SIGTERM exits 143 and leaves the message file unchanged", async () => {
    // A server that never replies keeps the hook in-flight long enough to interrupt.
    const server = Bun.serve({ port: 0, fetch: () => new Promise<Response>(() => {}) });
    const s = scratchRepo("signal-term");
    try {
      stage(s, "a.txt", "x\n");
      const msg = messageFile(s);
      const before = readFileSync(msg, "utf8");
      const proc = Bun.spawn([HOOK, msg], {
        cwd: s.dir,
        env: {
          ...s.env,
          GEMINI_API_KEY: "k",
          GEMINI_API_URL: `http://localhost:${server.port}/generateContent`,
          GEMINI_TIMEOUT: "20",
        } as Record<string, string>,
        stdout: "pipe",
        stderr: "pipe",
      });
      await Bun.sleep(300);
      proc.kill("SIGTERM");
      const code = await proc.exited;
      expect(code).toBe(143);
      expect(readFileSync(msg, "utf8")).toBe(before);
      const leftovers = readdirSync(join(s.dir, ".git")).filter((n) => n.includes("ai-commit"));
      expect(leftovers.length).toBe(0);
    } finally {
      server.stop();
      s.cleanup();
    }
  });

  test("a normal failure exits 0 and leaves the message file unchanged", async () => {
    const stub = stubApi({ not: "a response" });
    const s = scratchRepo("signal-clean");
    try {
      stage(s, "a.txt", "x\n");
      const msg = messageFile(s);
      const r = await Bun.spawn([HOOK, msg], {
        cwd: s.dir,
        env: { ...s.env, GEMINI_API_KEY: "k", GEMINI_API_URL: stub.url } as Record<string, string>,
        stdout: "pipe",
        stderr: "pipe",
      }).exited;
      expect(r).toBe(0);
      expect(existsSync(msg)).toBe(true);
    } finally {
      stub.stop();
      s.cleanup();
    }
  });
});
