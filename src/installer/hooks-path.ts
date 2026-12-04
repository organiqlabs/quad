/** Git hooks-directory resolution, ownership bookkeeping, and uninstall restoration. */

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";

export const HOOK_NAME = "prepare-commit-msg";
export const MANAGED_KEY = "quad.hooksPathManaged";
export const LEGACY_MANAGED_KEY = "hoosky.hooksPathManaged";

export function err(message: string): void {
  process.stderr.write(`quad-install: ${message}\n`);
}

function gitConfig(args: string[]): string {
  const r = spawnSync("git", ["config", "--global", ...args], { encoding: "utf8" });
  if (r.error || r.status !== 0) return "";
  return r.stdout.replace(/\n+$/, "");
}

function git(args: string[]): string {
  const r = spawnSync("git", args, { encoding: "utf8" });
  if (r.error || r.status !== 0) return "";
  return r.stdout.replace(/\n+$/, "");
}

function hasGitConfig(key: string): boolean {
  const r = spawnSync("git", ["config", "--global", key], { encoding: "utf8" });
  return !r.error && r.status === 0;
}

function gitOk(args: string[]): boolean {
  const r = spawnSync("git", args, { encoding: "utf8" });
  return !r.error && r.status === 0;
}

function requireHome(env: NodeJS.ProcessEnv): string | null {
  if (!env.HOME) {
    err(
      "HOME is not set; cannot resolve the global git hooks directory. Set HOME, or pass --dir PATH / --all ROOT to install into specific repositories.",
    );
    return null;
  }
  return env.HOME;
}

/** Expand ~/ and bare ~; absolute paths pass through; relative paths are rejected. */
export function expandHooksPath(value: string, env: NodeJS.ProcessEnv): string | null {
  if (value.startsWith("~/")) {
    const home = requireHome(env);
    return home ? `${home}/${value.slice(2)}` : null;
  }
  if (value === "~") return requireHome(env);
  if (value.startsWith("/")) return value;
  return null;
}

export function globalHooksDir(env: NodeJS.ProcessEnv): string | null {
  const hp = gitConfig(["core.hooksPath"]);
  if (hp) {
    const expanded = expandHooksPath(hp, env);
    if (!expanded) {
      err(
        `global core.hooksPath '${hp}' is relative; git resolves it relative to each repo's hook working directory, so there is no single directory quad can install into. Set an absolute path (e.g. git config --global core.hooksPath "\\$HOME/.config/git/hooks") or pass --dir/--all.`,
      );
      return null;
    }
    return expanded;
  }
  const home = requireHome(env);
  if (!home) return null;
  let xdg = `${home}/.config`;
  if (env.XDG_CONFIG_HOME) {
    if (env.XDG_CONFIG_HOME.startsWith("/")) xdg = env.XDG_CONFIG_HOME;
    else {
      err(`XDG_CONFIG_HOME='${env.XDG_CONFIG_HOME}' is relative; ignoring it`);
    }
  }
  return `${xdg}/git/hooks`;
}

export function managedHooksDir(): string {
  return gitConfig([MANAGED_KEY]) || gitConfig([LEGACY_MANAGED_KEY]);
}

/** Print warnings for the global hooksPath change; restore it only when quad set it. */
export function globalPostAction(hd: string, phase: "install" | "uninstall"): boolean {
  if (phase === "install") {
    if (hasGitConfig("core.hooksPath")) return true;
    const r = spawnSync("git", ["config", "--global", "core.hooksPath", hd], {
      encoding: "utf8",
    });
    if (r.error || r.status !== 0) {
      err(
        `installed, but could not set global core.hooksPath; run: git config --global core.hooksPath '${hd}'`,
      );
      return false;
    }
    err("WARNING: global core.hooksPath makes Git ignore every repository's .git/hooks directory.");
    err(
      "WARNING: pre-existing repo-local hooks will stop running; use --dir PATH or --all ROOT for a narrower install.",
    );
    err(`set global core.hooksPath to ${hd} — quad now runs in every git repository`);
    if (!gitConfig([MANAGED_KEY, hd])) {
      err("note: could not record ownership of core.hooksPath; --uninstall will leave it in place");
    }
    return true;
  }

  const cur = gitConfig(["core.hooksPath"]);
  const managed = managedHooksDir();
  const expanded = cur ? expandHooksPath(cur, process.env) : "";
  if (managed && managed === hd && expanded === hd) {
    const others = existsSync(hd)
      ? readdirSync(hd).filter((name) => !name.startsWith(HOOK_NAME))
      : [];
    if (others.length === 0) {
      gitConfig(["--unset", LEGACY_MANAGED_KEY]);
      gitConfig(["--unset", MANAGED_KEY]);
      if (gitOk(["config", "--global", "--unset", "core.hooksPath"])) {
        err("removed the global core.hooksPath quad set — per-repo .git/hooks are active again");
        return true;
      }
      err(
        "could not unset global core.hooksPath; restore per-repo hooks with: git config --global --unset core.hooksPath",
      );
      return false;
    }
    err(
      `note: global core.hooksPath still points at ${hd} (other hooks live there); restore per-repo hooks with: git config --global --unset core.hooksPath`,
    );
    return true;
  }
  if (cur && expanded === hd) {
    err(
      `note: global core.hooksPath still points at ${hd}; restore per-repo hooks with: git config --global --unset core.hooksPath`,
    );
  }
  return true;
}

export function repoHooksDir(repo: string): string | null {
  const hd = git(["-C", repo, "rev-parse", "--git-path", "hooks"]);
  if (!hd) return null;
  return hd.startsWith("/") ? hd : resolve(repo, hd);
}

/**
 * Ownership check, not a version check: the published Bun bundle carries a JS-safe
 * marker, older bundles predate it but still carry the distinctive preamble, and the
 * original shell hooks carried a warning prefix. Recognising all three lets a bumped
 * installer upgrade or uninstall its own hook without --force while still refusing a
 * foreign one.
 */
export function looksLikeQuadHook(path: string): boolean {
  try {
    const text = readFileSync(path, "utf8");
    return (
      /^(?:#|\/\/) quad-hook-signature: managed$/m.test(text) ||
      /^warn\(\) \{ printf 'quad: %s/m.test(text) ||
      /^warn\(\) \{ printf 'hoosky: %s/m.test(text) ||
      (text.includes("quad: bun not found") && text.includes('exec bun "$0" "$@"'))
    );
  } catch {
    return false;
  }
}

export function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}
