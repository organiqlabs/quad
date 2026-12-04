/** Renderers and drift-check helpers for the generated documentation blocks. */

export const DENY_BEGIN = "<!-- BEGIN GENERATED DENY-LIST -->";
export const DENY_END = "<!-- END GENERATED DENY-LIST -->";
export const KNOBS_BEGIN = "<!-- BEGIN GENERATED KNOBS -->";
export const KNOBS_END = "<!-- END GENERATED KNOBS -->";

import type { ExcludeEntry } from "./registry";

/** Group entries by category label, preserving registry order within each group. */
export function renderDenyList(entries: ExcludeEntry[]): string {
  const groups: { label: string; globs: string[] }[] = [];
  const byCategory = new Map<string, { label: string; globs: string[] }>();
  for (const entry of entries) {
    let group = byCategory.get(entry.category);
    if (!group) {
      group = { label: entry.label || entry.category, globs: [] };
      byCategory.set(entry.category, group);
      groups.push(group);
    }
    group.globs.push(`\`${entry.glob}\``);
  }
  return groups.map((g) => `- ${g.label}: ${g.globs.join(", ")}.`).join("\n");
}

/** Replace one generated block in a document, preserving the surrounding text. */
export function replaceBlock(text: string, begin: string, end: string, body: string): string {
  const start = text.indexOf(begin);
  const stop = text.indexOf(end, start + begin.length);
  if (start < 0 || stop < 0) {
    throw new Error(`generated block not found: ${begin}`);
  }
  const head = text.slice(0, start + begin.length);
  const tail = text.slice(stop);
  return `${head}\n\n${body}\n\n${tail}`;
}

/** Extract a generated block's body for drift checks. */
export function blockBody(text: string, begin: string, end: string): string {
  const start = text.indexOf(begin);
  const stop = text.indexOf(end, start + begin.length);
  if (start < 0 || stop < 0) return "";
  return text.slice(start + begin.length, stop).trim();
}
