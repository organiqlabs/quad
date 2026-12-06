/** Gate: differential and security suites (no network). */
import { resolve } from "node:path";
import { mustRun } from "./shared-run";

const root = resolve(import.meta.dir, "..");
mustRun("bun", ["test", "tests/parity"], { cwd: root });
