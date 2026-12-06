/** Gate: type-check, format check (Bun fmt), and shell-check the bootstrap. */
import { join, resolve } from "node:path";
import { mustRun } from "./shared-run";

const root = resolve(import.meta.dir, "..");
mustRun("bun", ["check"], { cwd: root });
mustRun("bun", ["fmt", "--check", "src", "tools", "tests"], { cwd: root });
mustRun("bash", ["-n", join(root, "install.sh")]);
