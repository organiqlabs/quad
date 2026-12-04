/** Scratch git repositories with isolated config and HOME for hook/installer tests. */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const ROOT = resolve(import.meta.dir, "../..");

export type Scratch = {
  dir: string;
  home: string;
  env: NodeJS.ProcessEnv;
  cleanup: () => void;
};

function git(repo: string, args: string[], env: NodeJS.ProcessEnv): void {
  const r = spawnSync("git", ["-C", repo, ...args], {
    env: env as Record<string, string>,
    encoding: "utf8",
  });
  if (r.error || r.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${r.stderr ?? r.error}`);
  }
}

export function scratchRepo(label = "quad-test"): Scratch {
  const base = mkdtempSync(join(tmpdir(), `${label}-`));
  const dir = join(base, "repo");
  const home = join(base, "home");
  const gitconfig = join(base, "gitconfig");
  mkdirSync(dir, { recursive: true });
  mkdirSync(home, { recursive: true });
  writeFileSync(gitconfig, "");
  const env = {
    ...process.env,
    HOME: home,
    XDG_CONFIG_HOME: join(home, ".config"),
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: gitconfig,
  };
  git(dir, ["init", "-q"], env);
  git(dir, ["config", "user.email", "t@t"], env);
  git(dir, ["config", "user.name", "t"], env);
  git(dir, ["commit", "--allow-empty", "-m", "init", "-q"], env);
  return {
    dir,
    home,
    env,
    cleanup: () => rmSync(base, { recursive: true, force: true }),
  };
}

/** Run a git command in the scratch repo; throws on failure. */
export function gitCmd(s: Scratch, args: string[]): void {
  git(s.dir, args, s.env);
}

export function stage(s: Scratch, path: string, content: string): void {
  const target = join(s.dir, path);
  const parent = target.slice(0, target.lastIndexOf("/"));
  if (parent) mkdirSync(parent, { recursive: true });
  writeFileSync(target, content);
  git(s.dir, ["add", "--", path], s.env);
}

export function messageFile(s: Scratch, content = "# comment\n"): string {
  const path = join(s.dir, ".git", "COMMIT_EDITMSG");
  writeFileSync(path, content);
  return path;
}

export const HOOK = join(ROOT, "prepare-commit-msg");
export const REFERENCE_HOOK = join(ROOT, "tests/parity/reference/prepare-commit-msg");

export type RunResult = { code: number; stdout: string; stderr: string };

export async function runHook(
  s: Scratch,
  args: string[],
  extra: NodeJS.ProcessEnv = {},
  hookPath = HOOK,
): Promise<RunResult> {
  const proc = Bun.spawn([hookPath, ...args], {
    cwd: s.dir,
    env: { ...s.env, ...extra } as Record<string, string>,
    stdout: "pipe",
    stderr: "pipe",
  });
  const stdout = await new Response(proc.stdout).text();
  const stderr = await new Response(proc.stderr).text();
  const code = await proc.exited;
  return { code, stdout, stderr };
}
