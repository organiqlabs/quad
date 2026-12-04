import { describe, expect, test } from "bun:test";
import { cleanDanglingLine, postprocess, wrapText } from "../src/hook/postprocess";
import { hasContent } from "../src/hook/message";
import { spawnSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { messageFile, runHook, scratchRepo, stage } from "./helpers/repo";
import { stubApi } from "./helpers/server";

describe("message handling and post-processing", () => {
  test("comment-only files have no content; real lines do", () => {
    expect(hasContent("# comment\n\n# another\n")).toBe(false);
    expect(hasContent("# comment\nfix: real\n")).toBe(true);
  });

  test("trailing connector words are dropped from a thought-ending line", () => {
    expect(cleanDanglingLine("a change and the")).toBe("a change");
    expect(cleanDanglingLine("a line ending in to")).toBe("a line ending");
  });

  test("body wraps to the configured width and the subject is untouched", () => {
    const subject = "feat: a subject that is longer than the soft target but untouched";
    const body = "one two three four five six seven eight nine ten eleven twelve";
    const draft = postprocess(`${subject}\n\n${body}`, 30);
    expect(draft.subject).toBe(subject);
    for (const line of draft.rendered.split("\n").slice(2)) {
      if (line) expect([...line].length).toBeLessThanOrEqual(30);
    }
  });

  test("subject-only responses do not gain a body", () => {
    const draft = postprocess("chore: single line", 82);
    expect(draft.rendered).toBe("chore: single line");
  });

  test("a missing message file warns without blocking", async () => {
    const s = scratchRepo("message-missing");
    try {
      const r = await runHook(s, ["/no/such/file"], { GEMINI_API_KEY: "k" });
      expect(r.code).toBe(0);
      expect(r.stderr).toContain("not readable");
    } finally {
      s.cleanup();
    }
  });

  test("a fifo message file warns without blocking", async () => {
    const s = scratchRepo("message-fifo");
    try {
      const fifo = join(s.dir, ".git", "FIFO_MSG");
      expect(spawnSync("mkfifo", [fifo]).status).toBe(0);
      const r = await runHook(s, [fifo], { GEMINI_API_KEY: "k" });
      expect(r.code).toBe(0);
      expect(r.stderr).toContain("not readable");
      rmSync(fifo);
    } finally {
      s.cleanup();
    }
  });

  test("an unwritable message directory warns without blocking", async () => {
    // chmod cannot block root, so the guard is untestable there (as in the shell suite).
    if (typeof process.getuid === "function" && process.getuid() === 0) return;
    const s = scratchRepo("message-readonly-dir");
    const dir = join(s.dir, ".git");
    try {
      const msg = messageFile(s);
      expect(spawnSync("chmod", ["555", dir]).status).toBe(0);
      const r = await runHook(s, [msg], { GEMINI_API_KEY: "k" });
      expect(r.code).toBe(0);
      expect(r.stderr).toContain("not writable");
    } finally {
      spawnSync("chmod", ["755", dir]);
      s.cleanup();
    }
  });

  test("a formatted response is written above the comment block", async () => {
    const stub = stubApi({
      candidates: [
        { content: { parts: [{ text: "```text\nfeat: fenced\n\nBody line here.\n```" }] } },
      ],
    });
    const s = scratchRepo("message-fence");
    try {
      stage(s, "a.txt", "x\n");
      const msg = messageFile(s);
      const r = await runHook(s, [msg], { GEMINI_API_KEY: "k", GEMINI_API_URL: stub.url });
      expect(r.code).toBe(0);
      expect(readFileSync(msg, "utf8")).toContain("feat: fenced");
      expect(readFileSync(msg, "utf8")).not.toContain("```");
    } finally {
      stub.stop();
      s.cleanup();
    }
  });
});

describe("wrapText edge case", () => {
  test("a word longer than the width stands alone", () => {
    expect(wrapText("supercalifragilistic short", 10)).toBe("supercalifragilistic\nshort");
  });
});
