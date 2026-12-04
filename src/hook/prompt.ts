/** Verbatim port of the reference prompt assembly. Static text is never interpolated
 * with repository content except through explicit whole-value slots. */

import { DEFAULTS, type Knobs } from "./knobs";
import type { DiffContext } from "./diff";

export function buildPrompt(knobs: Knobs, ctx: DiffContext): string {
  const lines = [
    "A commit message is permanent technical documentation. Make a well formatted commit with a",
    `**wrapped, meaningful Subject~${DEFAULTS.SUBJECT_WRAP_WIDTH} line & Body~${DEFAULTS.BODY_WRAP_WIDTH}; follow the required detail level below for structure**`,
    "",
    `Required detail level (${knobs.detail}): ${knobs.detailText}`,
    "",
    `Branch: ${ctx.branch}`,
    "Recent commit subjects (match their style where sensible):",
    ctx.recent,
    "",
    "Diff stat:",
    ctx.stat,
    "",
    "Staged diff:",
    ctx.diff,
    ctx.note,
  ];
  return `${lines.join("\n")}\n`;
}

/** The request body the reference sends: {"contents":[{"parts":[{"text":prompt}]}]}. */
export function buildRequestBody(prompt: string): string {
  return JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] });
}
