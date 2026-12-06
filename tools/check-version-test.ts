/** Gate: check-version suite (scratch git repos; no network). */
import { resolve } from "node:path";
import { mustRun } from "./shared-run";

const root = resolve(import.meta.dir, "..");
mustRun("bun", ["test", "tests/version.test.ts"], { cwd: root });
