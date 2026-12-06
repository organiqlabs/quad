/** Shared git subprocess helpers for the hook and the installer. */

import { spawnSync } from "node:child_process";

export type GitRun = { ok: boolean; stdout: string };

/**
 * Run `git` and return utf8 stdout with trailing newlines stripped (the shell
 * `$(...)` convention). `ok` is false and `stdout` is empty on spawn error or
 * a nonzero exit. `env`, when given, replaces the child environment outright
 * (spawnSync semantics); omit it to inherit `process.env`.
 */
export function runGit(args: string[], cwd?: string, env?: NodeJS.ProcessEnv): GitRun {
  const r = spawnSync("git", args, { encoding: "utf8", cwd, env });
  if (r.error || r.status !== 0) return { ok: false, stdout: "" };
  return { ok: true, stdout: r.stdout.replace(/\n+$/, "") };
}

export type GitRunBytes = { ok: boolean; stdout: Buffer };

/** Byte-exact variant of `runGit` for output that must not be decoded (diff stat). */
export function runGitBytes(args: string[], cwd?: string): GitRunBytes {
  const r = spawnSync("git", args, { cwd });
  if (r.error || r.status !== 0) return { ok: false, stdout: Buffer.alloc(0) };
  return {
    ok: true,
    stdout: Buffer.isBuffer(r.stdout) ? r.stdout : Buffer.from(r.stdout ?? ""),
  };
}
