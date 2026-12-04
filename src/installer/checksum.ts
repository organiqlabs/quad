/** Published-artifact download and sha256 verification. */

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

/**
 * RAW base. Test seam only, documented in README under installer download overrides:
 * a redirected base supplies both the checksums and the executable they verify.
 */
export function rawBase(env: NodeJS.ProcessEnv): string {
  return (
    env.QUAD_RAW_URL ??
    env.QUAD_RAW ??
    `https://raw.githubusercontent.com/organiqlabs/quad/${env.QUAD_TAG ?? "v1.0.2"}`
  );
}

export function sha256File(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

export function sha256Bytes(bytes: Uint8Array): string {
  return createHash("sha256").update(Buffer.from(bytes)).digest("hex");
}

/** `awk -v f="$1" '$2 == f { print $1; exit }'` over checksums.txt. */
export function publishedSum(text: string, filename: string): string {
  for (const line of text.split(/\r?\n/)) {
    const fields = line.trim().split(/\s+/);
    if (fields.length >= 2 && fields[1] === filename) return fields[0] ?? "";
  }
  return "";
}

export async function fetchText(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  return response.text();
}

/** Download once and verify against the published checksum before installing. */
export async function downloadVerified(
  raw: string,
  filename: string,
  expected: string,
): Promise<Uint8Array> {
  const response = await fetch(`${raw}/${filename}`);
  if (!response.ok) throw new Error(`download of ${raw}/${filename} failed`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (sha256Bytes(bytes) !== expected) {
    throw new Error(
      `checksum mismatch for ${filename} (want ${expected}, got ${sha256Bytes(bytes)})`,
    );
  }
  return bytes;
}

export function writeArtifact(path: string, bytes: Uint8Array): void {
  writeFileSync(path, bytes, { mode: 0o644 });
}
