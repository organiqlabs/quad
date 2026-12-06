/**
 * Regenerate the knob documentation blocks from the hook constants.
 * The TypeScript constants are the only source of truth; never hand-edit a block.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { DEFAULTS, LIMITS } from "../src/hook/knobs";
import { MAX_RESPONSE_BYTES } from "../src/hook/response";
import { KNOBS_BEGIN, KNOBS_END, replaceBlock } from "../src/shared/generated";

const root = resolve(import.meta.dir, "..");
const readmePath = join(root, "README.md");
const agentsPath = join(root, "AGENTS.md");
const check = process.argv[2] === "--check";
if (process.argv[2] && !check) {
  process.stderr.write("usage: generate-knobs.ts [--check]\n");
  process.exit(2);
}

const d = DEFAULTS;
const cap = Math.max(
  d.MIN_DIFF_CHARS,
  d.DEFAULT_MAX_INPUT_TOKENS * d.CHARS_PER_TOKEN - d.PROMPT_OVERHEAD_CHARS,
);
const v: Record<string, string | number> = {
  MODEL: d.DEFAULT_MODEL,
  TOKENS: d.DEFAULT_MAX_INPUT_TOKENS,
  TIMEOUT: d.DEFAULT_TIMEOUT,
  BODY_WIDTH: d.BODY_WRAP_WIDTH,
  SUBJECT_WIDTH: d.SUBJECT_WRAP_WIDTH,
  CHARS: d.CHARS_PER_TOKEN,
  OVERHEAD: d.PROMPT_OVERHEAD_CHARS,
  FLOOR: d.MIN_DIFF_CHARS,
  CAP: cap,
  D_TOKENS: LIMITS.MAX_DIGITS_TOKENS,
  D_DIFF: LIMITS.MAX_DIGITS_DIFF,
  D_TIMEOUT: LIMITS.MAX_DIGITS_TIMEOUT,
  STAT_BYTES: LIMITS.STAT_CAP_BYTES,
  RESPONSE_MIB: MAX_RESPONSE_BYTES / (1024 * 1024),
};

function fill(template: string): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
    const value = v[key];
    if (value === undefined) throw new Error(`unknown knob placeholder {{${key}}}`);
    return String(value);
  });
}

const readmeTemplate = `The draft is post-processed once: trailing dangling connector words (e.g. a response ending in
"and the") are dropped, and the body is re-wrapped to {{BODY_WIDTH}} columns while the subject line is left
as the model wrote it.

| Variable | Default | Meaning |
| --- | --- | --- |
| \`GEMINI_API_KEY\` | — | Required. Sent in the request header, never argv |
| \`GEMINI_MODEL\` | \`{{MODEL}}\` | Model ID |
| \`GEMINI_MAX_INPUT_TOKENS\` | \`{{TOKENS}}\` | Input token budget; derives the diff cap |
| \`GEMINI_MAX_DIFF_CHARS\` | (derived: \`{{CAP}}\`) | Manual cap override; may only narrow the budget |
| \`GEMINI_TIMEOUT\` | \`{{TIMEOUT}}\` | Seconds before the request gives up |
| \`GEMINI_DETAIL_LEVEL\` | \`minimal\` | Detail tier: \`minimal\` \\| \`standard\` \\| \`detailed\` |

Knob fallbacks: values that are non-numeric, zero-style (e.g. \`00\`), or oversized fall back to the
default (\`>{{D_TOKENS}}\`-digit token budget, \`>{{D_DIFF}}\`-digit diff, \`>{{D_TIMEOUT}}\`-digit timeout). An invalid
\`GEMINI_MODEL\` id warns and falls back to \`{{MODEL}}\`.

The diff cap is derived from the input token budget rather than fixed, so it tracks your plan
tier: \`cap = GEMINI_MAX_INPUT_TOKENS * {{CHARS}} - {{OVERHEAD}}\`, floored at {{FLOOR}} characters. The default {{TOKENS}}
tokens yields an {{CAP}}-character cap. **This is a heuristic, not exact token accounting:** the
\`{{CHARS}}\` chars/token ratio and the \`{{OVERHEAD}}\`-character overhead are conservative rules of thumb that
have never been measured against Gemini's tokenizer or a real per-minute quota. The formula
deliberately truncates early (code tokenizes denser than prose, and the cushion reserves room
for the prompt and model output) rather than risk a request the API rejects. Treat the default
as a safe starting point and tune \`GEMINI_MAX_INPUT_TOKENS\` empirically: **on a free tier,
lower it; on a paid tier, raise it.**
Setting \`GEMINI_MAX_DIFF_CHARS\` explicitly overrides the derived value but can only narrow it — a
larger value is clamped down, because the token budget is the hard ceiling. If the cap falls
mid-line, the raw slice is used and the truncation note says so; the note also names the token
budget that caused the cut. API responses over {{RESPONSE_MIB}} MiB are refused by the transport.
`;

const agentsTemplate = `- Diff cap is derived from an **input-token budget**, not a blind constant:
  \`cap_chars = GEMINI_MAX_INPUT_TOKENS * {{CHARS}} - {{OVERHEAD}}\` (floored at {{FLOOR}}), because the diff has to fit
  the plan tier's input quota — a fixed 30000 chars can blow a free-tier per-minute budget and
  surface as a silent \`no message generated\`. \`GEMINI_MAX_INPUT_TOKENS\` default {{TOKENS}} (⇒ {{CAP}}-char
  cap); the {{CHARS}} chars/token ratio is deliberately conservative (code tokenizes denser than prose, so
  under-estimating truncates early rather than risking a rejected request). Raise it for a paid
  tier; the NOTE names the budget so a truncated payload is self-explaining. The \`{{CHARS}}\` chars/token
  ratio and \`{{OVERHEAD}}\`-char overhead are **unmeasured heuristics**, not tokenizer/quota measurements;
  keep describing them that way in docs and tune the budget empirically rather than claiming
  exact accounting.
  \`GEMINI_MAX_DIFF_CHARS\`, when set, is a manual override that may only **narrow**: a value above
  the derived cap is clamped down to it (the token budget is a hard ceiling), so a stale large
  value cannot silently push the request past the quota. Truncation itself is unchanged: cut at a
  line boundary, or a raw slice with different NOTE wording when no newline exists in the cut.
  \`GEMINI_MODEL\` default \`{{MODEL}}\` (validated against \`A-Za-z0-9._-\`; anything else
  warns and falls back); \`GEMINI_TIMEOUT\` default {{TIMEOUT}}s (over {{D_TIMEOUT}} digits ⇒ {{TIMEOUT}}).
  Env-var fallback rules (all zero-style values such as \`00\` count as zero, which
  also falls back): \`GEMINI_MAX_INPUT_TOKENS\` non-numeric, ≤0, or >{{D_TOKENS}} digits → {{TOKENS}};
  \`GEMINI_MAX_DIFF_CHARS\` non-numeric, ≤0, or >{{D_DIFF}} digits → the token-derived cap;
  \`GEMINI_TIMEOUT\` non-numeric, ≤0, or >{{D_TIMEOUT}} digits → {{TIMEOUT}}. \`git diff\` runs with \`--no-ext-diff --no-textconv\`
  so user config/textconv drivers can't alter or leak the payload; \`--stat\` is capped at
  {{STAT_BYTES}} bytes (byte-accurate precheck; a possibly partial first tail line is dropped on cut;
  a single >{{STAT_BYTES}}-byte stat line with no newline is kept as the raw {{STAT_BYTES}}-byte slice).
- Output: Conventional Commits is requested in the prompt; there is no configurable subject or
  body knob. After fence/control-char stripping, the response goes through one post-processing
  pipeline: \`clean_dangling_words\` drops trailing connector words from the last non-empty line,
  then \`wrap_text\` re-wraps the body to a fixed {{BODY_WIDTH}} columns (\`BODY_WRAP_WIDTH\`), reassembling it
  under the untouched subject. Prepends the draft above git's existing comment block (written
  via same-dir temp file + rename).
- \`GEMINI_DETAIL_LEVEL\` picks the detail tier sent in the prompt: \`minimal\` (default) | \`standard\`
  | \`detailed\` (case-insensitive); anything unrecognized warns and falls back to minimal. It does
  not alter the message text.
`;

const AGENTS_BEGIN = "<!-- BEGIN GENERATED KNOB CONTRACT -->";
const AGENTS_END = "<!-- END GENERATED KNOB CONTRACT -->";

let failed = false;
for (const [path, begin, end, payload] of [
  [readmePath, KNOBS_BEGIN, KNOBS_END, fill(readmeTemplate)],
  [agentsPath, AGENTS_BEGIN, AGENTS_END, fill(agentsTemplate)],
] as const) {
  const text = readFileSync(path, "utf8");
  if (text.indexOf(begin) < 0 || text.indexOf(end) < 0) {
    process.stderr.write(`generate-knobs: marker not found in ${path}: ${begin}\n`);
    process.exit(1);
  }
  const out = replaceBlock(text, begin, end, payload.trimEnd());
  if (check) {
    if (out !== text) {
      process.stderr.write(
        `generate-knobs: generated block is stale in ${path} (run bun run generate-knobs)\n`,
      );
      failed = true;
    }
  } else {
    writeFileSync(path, out);
  }
}
if (failed) process.exit(1);
process.stdout.write(
  check ? "generated knob blocks are current\n" : "regenerated knob docs from hook constants\n",
);
