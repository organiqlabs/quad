import { describe, expect, test } from "bun:test";
import { resolveKnobs } from "../src/hook/knobs";
import { buildPrompt, buildRequestBody } from "../src/hook/prompt";
import { parseResponse, stripControls, dropLeadingBlankLinesSed } from "../src/hook/response";
import type { DiffContext } from "../src/hook/diff";

const ctx: DiffContext = {
  diff: "diff --git a/x b/x\n+x\n",
  note: "",
  stat: " x | 1 +\n",
  branch: "main",
  recent: "init",
};

describe("request assembly", () => {
  test("prompt keeps the reference section order and detail tier", () => {
    const prompt = buildPrompt(resolveKnobs({}).knobs, ctx);
    expect(prompt.startsWith("A commit message is permanent technical documentation.")).toBe(true);
    expect(prompt).toContain("Subject~60 line & Body~82");
    expect(prompt).toContain("Required detail level (minimal): Minimal:");
    expect(prompt.indexOf("Branch: main")).toBeLessThan(prompt.indexOf("Diff stat:"));
    expect(prompt.indexOf("Diff stat:")).toBeLessThan(prompt.indexOf("Staged diff:"));
  });

  test("request body is the jq-equivalent shape", () => {
    const body = JSON.parse(buildRequestBody("hello")) as {
      contents: { parts: { text: string }[] }[];
    };
    expect(body).toEqual({ contents: [{ parts: [{ text: "hello" }] }] });
  });

  test("response extraction joins candidate parts and prefers error.message", () => {
    expect(
      parseResponse('{"candidates":[{"content":{"parts":[{"text":"a"},{"text":"b"}]}}]}').msg,
    ).toBe("ab");
    expect(parseResponse('{"error":{"message":"nope"}}').error).toBe("nope");
    expect(parseResponse("not json").msg).toBe("");
  });

  test("control characters and fence-only lines are removed", () => {
    expect(stripControls("a\u0007b\tc")).toBe("ab c");
    expect(dropLeadingBlankLinesSed("\n\n  \nmsg\n")).toBe("msg\n");
  });
});
