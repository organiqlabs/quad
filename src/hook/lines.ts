/** sed line helpers shared by the response and post-processing stages. */

/**
 * Split into lines the way sed sees them: a trailing newline terminates the
 * last line; it is not a new line.
 */
export function linesOf(s: string): string[] {
  const parts = s.split("\n");
  return s.endsWith("\n") ? parts.slice(0, -1) : parts;
}

/** Inverse of `linesOf`: always terminates the last line with a newline. */
export function emitLines(lines: string[]): string {
  return lines.length ? `${lines.join("\n")}\n` : "";
}
