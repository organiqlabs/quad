/** Regenerate checksums.txt: sha256 of the three published artifacts, in order. */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
export const ARTIFACTS = ["prepare-commit-msg", "install.sh", "installer.ts"] as const;

export function artifactLines(): string[] {
  return ARTIFACTS.map((name) => {
    const hash = createHash("sha256")
      .update(readFileSync(join(root, name)))
      .digest("hex");
    return `${hash}  ${name}`;
  });
}

if (import.meta.main) {
  writeFileSync(join(root, "checksums.txt"), `${artifactLines().join("\n")}\n`);
}
