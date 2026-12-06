/** Gate: hook suites (local stub server; no network). */
import { resolve } from "node:path";
import { mustRun } from "./shared-run";

const root = resolve(import.meta.dir, "..");
mustRun(
  "bun",
  [
    "test",
    "tests/hook.test.ts",
    "tests/hook-knobs.test.ts",
    "tests/hook-diff.test.ts",
    "tests/hook-request.test.ts",
    "tests/hook-message.test.ts",
    "tests/hook-signals.test.ts",
  ],
  { cwd: root },
);
