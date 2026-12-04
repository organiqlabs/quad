import { describe, expect, test } from "bun:test";
import { DEFAULTS, resolveKnobs, validateUint } from "../src/hook/knobs";
import { messageFile, runHook, scratchRepo } from "./helpers/repo";

describe("knob constants and validation", () => {
  test("--print-knobs prints every canonical constant as NAME<TAB>value", async () => {
    const s = scratchRepo("knobs-print");
    try {
      const r = await runHook(s, ["--print-knobs"]);
      expect(r.code).toBe(0);
      const lines = r.stdout.trim().split("\n");
      expect(lines.length).toBe(Object.keys(DEFAULTS).length);
      for (const line of lines) expect(line).toMatch(/^[A-Z_]+\t.+$/);
    } finally {
      s.cleanup();
    }
  });

  test("validateUint falls back on non-numeric, oversized, and zero-style values", () => {
    expect(validateUint("abc", 9, 8000)).toBe(8000);
    expect(validateUint("1234567890", 9, 8000)).toBe(8000);
    expect(validateUint("00", 2, 20)).toBe(20);
    expect(validateUint("08", 2, 20)).toBe(8);
    expect(validateUint("", 2, 20)).toBe(20);
  });

  test("explicit diff cap may only narrow the derived cap", () => {
    const a = resolveKnobs({ GEMINI_MAX_DIFF_CHARS: "100" }).knobs;
    expect(a.maxDiffChars).toBe(100);
    const b = resolveKnobs({
      GEMINI_MAX_INPUT_TOKENS: "1000",
      GEMINI_MAX_DIFF_CHARS: "99999",
    }).knobs;
    expect(b.maxDiffChars).toBe(Math.max(2000, 1000 * 3 - 6000));
  });

  test("invalid model and detail level warn and fall back", async () => {
    const s = scratchRepo("knobs-warn");
    try {
      const r = await runHook(s, [messageFile(s)], {
        GEMINI_MODEL: "bad model",
        GEMINI_DETAIL_LEVEL: "bogus",
      });
      expect(r.code).toBe(0);
      expect(r.stderr).toContain("not a valid model id");
      expect(r.stderr).toContain("not one of minimal|standard|detailed");
    } finally {
      s.cleanup();
    }
  });
});
