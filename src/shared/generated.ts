/** Renderers and block splicers shared by the generated-documentation tools. */

import type { ExcludeEntry } from "./registry";

export const DENY_BEGIN = "<!-- BEGIN GENERATED DENY-LIST -->";
export const DENY_END = "<!-- END GENERATED DENY-LIST -->";
export const KNOBS_BEGIN = "<!-- BEGIN GENERATED KNOBS -->";
export const KNOBS_END = "<!-- END GENERATED KNOBS -->";

/** Group entries by category label, preserving registry order within each group. */
export function renderDenyList(entries: ExcludeEntry[], indent = ""): string {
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
  return groups.map((g) => `${indent}- ${g.label}: ${g.globs.join(", ")}.`).join("\n");
}

/**
 * Replace the body between two markers with `body`, keeping the markers from the
 * document. Used for documentation blocks whose payload is body-only.
 */
export function replaceBlock(text: string, begin: string, end: string, body: string): string {
  const start = text.indexOf(begin);
  const stop = text.indexOf(end, start + begin.length);
  if (start < 0 || stop < 0) {
    throw new Error(`generated block not found: ${begin}`);
  }
  const lineStart = text.lastIndexOf("\n", stop) + 1;
  const endIndent = text.slice(lineStart, stop);
  return `${text.slice(0, start + begin.length)}\n\n${body}\n\n${endIndent}${text.slice(stop)}`;
}

/**
 * Replace a whole marked region with `payload`, which carries its own markers.
 * Used for generated TypeScript where the markers are part of the emitted code.
 */
export function replaceMarkedBlock(
  text: string,
  begin: string,
  end: string,
  payload: string,
): string {
  const start = text.indexOf(begin);
  const stop = text.indexOf(end, start + begin.length);
  if (start < 0 || stop < 0) {
    throw new Error(`generated block not found: ${begin}`);
  }
  return `${text.slice(0, start)}${payload}${text.slice(stop + end.length)}`;
}
