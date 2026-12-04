/**
 * Verbatim port of clean_dangling_words + wrap_text.
 *
 * Every shell `$(...)` boundary strips trailing newlines; the helpers below return the
 * stripped value, matching what the reference assigns to its variables.
 */

const DANGLING_RE =
  /^([\s\S]*\s)(a|an|the|and|or|but|nor|yet|so|for|with|of|to|in|on|at|by|from|as)[.,;:!?]*\s*$/;

function stripTrailing(s: string): string {
  return s.replace(/\n+$/, "");
}

function linesOf(s: string): string[] {
  const parts = s.split("\n");
  return s.endsWith("\n") ? parts.slice(0, -1) : parts;
}

function emitLines(lines: string[]): string {
  return lines.length ? `${lines.join("\n")}\n` : "";
}

/** Drop trailing connector words from one line, never emptying it. */
export function cleanDanglingLine(line: string): string {
  let cur = line;
  for (;;) {
    const m = DANGLING_RE.exec(cur);
    if (!m) break;
    const prev = m[1]!.replace(/\s+$/, "");
    if (!prev) break;
    cur = prev;
  }
  return cur;
}

/** The value of `MSG="$(printf '%s\n' "$MSG" | clean_dangling_words)"`. */
export function cleanDanglingWords(text: string): string {
  const lines = linesOf(`${text}\n`);
  if (lines.length === 0) return "";
  lines[0] = cleanDanglingLine(lines[0]!);
  let i = lines.length - 1;
  while (i >= 0 && !/[^ \t\r\v\f]/.test(lines[i]!)) i -= 1;
  if (i > 0) lines[i] = cleanDanglingLine(lines[i]!);
  return stripTrailing(emitLines(lines));
}

/** The value of `BODY="$(printf '%s' "$BODY" | sed -e '/[^[:space:]]/,$!d')"`. */
export function dropLeadingBlankLines(s: string): string {
  const lines = linesOf(s);
  const idx = lines.findIndex((line) => /[^ \t\r\v\f]/.test(line));
  return idx < 0 ? "" : stripTrailing(emitLines(lines.slice(idx)));
}

/** The value of `WRAPPED="$(printf '%s\n' "$BODY" | wrap_text WIDTH)"`. */
export function wrapText(body: string, width: number): string {
  const out: string[] = [];
  let cur = "";
  const flush = () => {
    if (cur) {
      out.push(cur);
      cur = "";
    }
  };
  for (const line of linesOf(body)) {
    if (/^[ \t\r\v\f]*$/.test(line)) {
      flush();
      out.push("");
      continue;
    }
    for (const word of line.split(" ")) {
      if (!cur) {
        cur = word;
      } else if (Array.from(cur).length + 1 + Array.from(word).length <= width) {
        cur = `${cur} ${word}`;
      } else {
        flush();
        cur = word;
      }
    }
  }
  flush();
  return stripTrailing(emitLines(out));
}

export type Draft = { subject: string; rendered: string };

/** The full post-processing pipeline applied to the stripped response. */
export function postprocess(cleaned: string, bodyWidth: number): Draft {
  const withCleanTail = cleanDanglingWords(cleaned);
  const allLines = withCleanTail.split("\n");
  const subject = allLines[0] ?? "";
  const rem = allLines.slice(1).join("\n");
  const body = dropLeadingBlankLines(rem.startsWith("\n") ? rem.slice(1) : rem);
  if (body) {
    const wrapped = wrapText(`${body}\n`, bodyWidth);
    return { subject, rendered: `${subject}\n\n${wrapped}` };
  }
  return { subject, rendered: subject };
}
