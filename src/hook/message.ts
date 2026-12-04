/** Message-file inspection and same-directory atomic write. */

import {
  accessSync,
  constants,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
  chmodSync,
  unlinkSync,
} from "node:fs";
import { dirname } from "node:path";
import { type RunContext } from "./signals";

/** `grep -qE '^[^#[:space:]]'` — any non-comment, non-blank line. */
export function hasContent(text: string): boolean {
  return /^[^#\t\n\v\f\r ]/m.test(text);
}

export function isReadableRegularFile(path: string): boolean {
  try {
    const st = statSync(path);
    if (!st.isFile()) return false;
    accessSync(path, constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

export function isWritableDir(path: string): boolean {
  try {
    accessSync(path, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

export function messageDir(path: string): string {
  return dirname(path);
}

const ALPHABET = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

function randomSuffix(): string {
  let out = "";
  for (let i = 0; i < 6; i += 1) {
    out += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  }
  return out;
}

/**
 * `mktemp <file>.ai-commit.XXXXXX` + chmod 0644 + write + `mv -f`.
 * Records the sibling path in the run context before writing so an interrupt
 * can unlink the half-written file; on write failure the sibling is removed
 * here and false is returned.
 */
export function writeDraft(
  messagePath: string,
  rendered: string,
  original: string,
  ctx: RunContext,
): { ok: true } | { ok: false; error: string } {
  const sibling = `${messagePath}.ai-commit.${randomSuffix()}`;
  try {
    ctx.sibling = sibling;
    writeFileSync(sibling, `${rendered}\n\n${original}`, { mode: 0o644 });
    chmodSync(sibling, 0o644);
    renameSync(sibling, messagePath);
    ctx.sibling = "";
    return { ok: true };
  } catch (error) {
    try {
      unlinkSync(sibling);
    } catch {
      /* already gone */
    }
    ctx.sibling = "";
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export function readMessage(path: string): string {
  return readFileSync(path, "utf8");
}
