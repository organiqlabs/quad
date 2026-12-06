/** Gate: published hashes in checksums.txt match the working-tree artifacts. */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { artifactLines } from "./checksums";

const root = resolve(import.meta.dir, "..");
const actual = artifactLines();
const expected = readFileSync(join(root, "checksums.txt"), "utf8")
  .split("\n")
  .filter((line) => line !== "");

let failed = false;
const count = Math.max(actual.length, expected.length);
for (let i = 0; i < count; i += 1) {
  if (actual[i] !== expected[i]) {
    failed = true;
    process.stderr.write(`${i + 1}c${i + 1}\n< ${actual[i] ?? ""}\n---\n> ${expected[i] ?? ""}\n`);
  }
}
if (failed) process.exit(1);
