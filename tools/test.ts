/**
 * Full local gate suite (`bun run test`): every check in dependency order,
 * stopping at the first failure — the former `make test` prerequisite list.
 */
import { resolve } from "node:path";
import { run } from "./shared-run";

const root = resolve(import.meta.dir, "..");
const gates = [
  "check-syntax.ts",
  "check-generated.ts",
  "check-version.ts",
  "check-version-test.ts",
  "check-checksums.ts",
  "check-bundles.ts",
  "check-hook.ts",
  "check-install.ts",
  "check-parity.ts",
] as const;

for (const gate of gates) {
  const code = run("bun", ["run", `${root}/tools/${gate}`], { cwd: root });
  if (code !== 0) process.exit(code);
}
