/** Staged-diff collection, token-budget truncation, stat cap, and context. */

import { EXCLUDES } from "./excludes";
import { LIMITS, type Knobs } from "./knobs";
import { runGit, runGitBytes } from "../shared/git";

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
  const fullDiff = runGit(
    [...base, "--no-color", "--unified=2", "--", ".", ...EXCLUDES],
    cwd,
  ).stdout;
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

  const statBytes = runGitBytes(
    [...base, "--stat", "--no-color", "--", ".", ...EXCLUDES],
    cwd,
  ).stdout;
  let stat: string;
  const statCap = LIMITS.STAT_CAP_BYTES;
  if (statBytes.length > statCap) {
    const before = statBytes[statBytes.length - statCap - 1];
    const tail = statBytes.subarray(statBytes.length - statCap);
    if (before === 0x0a) {
      stat = tail.toString("utf8");
    } else {
      const nl = tail.indexOf(0x0a);
      stat = nl < 0 ? "" : tail.subarray(nl + 1).toString("utf8");
      if (!stat) stat = tail.toString("utf8");
    }
    stat = `(Diff stat truncated to the last ${statCap} bytes.)\n${stat}`;
  } else {
    stat = statBytes.toString("utf8");
  }

  let branch = runGit(["branch", "--show-current"], cwd).stdout;
  if (!branch) {
    branch = runGit(["rev-parse", "--abbrev-ref", "HEAD"], cwd).stdout;
    if (!branch || branch === "HEAD" || branch === "(detached)") {
      const short = runGit(["rev-parse", "--short", "HEAD"], cwd).stdout;
      if (short) branch = `detached at ${short}`;
    }
  }
  const recent = runGit(["log", "-5", "--pretty=format:%s"], cwd).stdout;

  return { diff, note, stat, branch, recent };
}
