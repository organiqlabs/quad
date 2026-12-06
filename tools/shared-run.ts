/** Shared subprocess runner for the gate scripts in tools/. */
import { spawnSync } from "node:child_process";

/** Run a command inheriting stdio; return its exit code (1 on spawn failure). */
export function run(
  command: string,
  args: string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv } = {},
): number {
  const r = spawnSync(command, args, { stdio: "inherit", cwd: options.cwd, env: options.env });
  if (r.error) {
    process.stderr.write(`${command} failed to start: ${r.error.message}\n`);
    return 1;
  }
  return r.status ?? 1;
}

/** Run a command and stop the gate with the child's exit code on failure. */
export function mustRun(
  command: string,
  args: string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv } = {},
): void {
  const code = run(command, args, options);
  if (code !== 0) process.exit(code);
}

/** Run `bun run <root>/<script> ...args`, stopping on failure. */
export function mustRunTool(root: string, script: string, args: string[] = []): void {
  mustRun("bun", ["run", `${root}/tools/${script}`, ...args], { cwd: root });
}
