/** Gate: installer suite (sandboxed HOME/gitconfig; no network). */
import { resolve } from "node:path";
import { mustRun } from "./shared-run";

const root = resolve(import.meta.dir, "..");
mustRun("bun", ["test", "tests/installer.test.ts"], { cwd: root });
