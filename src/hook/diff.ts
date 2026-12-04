/** Staged-diff collection, token-budget truncation, stat cap, and context. */

import { spawnSync } from "node:child_process";
import { EXCLUDES } from "./excludes";
import { DEFAULTS, type Knobs } from "./knobs";

function git(args: string[], cwd: string): string {
  const r = spawnSync("git", args, { encoding: "utf8", cwd });
  if (r.error || r.status !== 0) return "";
  return r.stdout.replace(/\n+$/, "");
}

function gitBytes(args: string[], cwd: string): Buffer {
  const r = spawnSync("git", args, { cwd });
  if (r.error || r.status !== 0) return Buffer.alloc(0);
  return Buffer.isBuffer(r.stdout) ? r.stdout : Buffer.from(r.stdout ?? "");
}

/** Bash `${s:0:N}` counts code points under the forced UTF-8 locale. */
function takeChars(s: string, n: number): string {
  return Array.from(s).slice(0, n).join("");
}

function charCount(s: string): number {
  return Array.from(s).length;
}

export type DiffContext = {
  diff: string;
  note: string;
  stat: string;
  branch: string;
  recent: string;
};

/** Collect everything the prompt needs. Returns null when the staged diff is empty. */
export function collectDiff(knobs: Knobs, cwd = process.cwd()): DiffContext | null {
  const base = ["diff", "--no-ext-diff", "--no-textconv", "--cached"];
  const fullDiff = git([...base, "--no-color", "--unified=2", "--", ".", ...EXCLUDES], cwd);
  if (!fullDiff) return null;

  let diff = fullDiff;
  let note = "";
  if (charCount(fullDiff) > knobs.maxDiffChars) {
    const cut = takeChars(fullDiff, knobs.maxDiffChars);
    const trimmed = cut.slice(0, cut.lastIndexOf("\n") + 1);
    const budgetHint = `input budget ${knobs.maxInputTokens} tokens`;
    if (trimmed) {
      diff = trimmed;
      note = `(Diff truncated to the first ${knobs.maxDiffChars} characters (${budgetHint}); cut at a line boundary.)`;
    } else {
      diff = cut;
      note = `(Diff truncated to the first ${knobs.maxDiffChars} characters (${budgetHint}); no line boundary in the cut.)`;
    }
  }
  if (!diff.endsWith("\n")) diff += "\n";

  const statBytes = gitBytes([...base, "--stat", "--no-color", "--", ".", ...EXCLUDES], cwd);
  let stat: string;
  if (statBytes.length > 4000) {
    const before = statBytes[statBytes.length - 4001];
    const tail = statBytes.subarray(statBytes.length - 4000);
    if (before === 0x0a) {
      stat = tail.toString("utf8");
    } else {
      const nl = tail.indexOf(0x0a);
      stat = nl < 0 ? "" : tail.subarray(nl + 1).toString("utf8");
      if (!stat) stat = tail.toString("utf8");
    }
    stat = `(Diff stat truncated to the last 4000 bytes.)\n${stat}`;
  } else {
    stat = statBytes.toString("utf8");
  }

  let branch = git(["branch", "--show-current"], cwd);
  if (!branch) {
    branch = git(["rev-parse", "--abbrev-ref", "HEAD"], cwd);
    if (!branch || branch === "HEAD" || branch === "(detached)") {
      const short = git(["rev-parse", "--short", "HEAD"], cwd);
      if (short) branch = `detached at ${short}`;
    }
  }
  const recent = git(["log", "-5", "--pretty=format:%s"], cwd);

  return { diff, note, stat, branch, recent };
}

export const WRAP_WIDTHS = {
  subject: DEFAULTS.SUBJECT_WRAP_WIDTH,
  body: DEFAULTS.BODY_WRAP_WIDTH,
};
