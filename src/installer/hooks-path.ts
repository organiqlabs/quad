/** Git hooks-directory resolution, ownership bookkeeping, and uninstall restoration. */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runGit, type GitRun } from "../shared/git";

export const HOOK_NAME = "prepare-commit-msg";
export const MANAGED_KEY = "quad.hooksPathManaged";

export function err(message: string): void {
  process.stderr.write(`quad-install: ${message}\n`);
}

/** Git runner bound by the caller: tests inject a fake, production uses spawnSync. */
export type GitRunner = (args: string[]) => GitRun;

/**
 * Everything hooks-path needs from its environment, injected rather than read
 * from globals: the env for HOME/XDG expansion and the git runner whose
 * subprocesses inherit that same env.
 */
export type HooksPathContext = {
  env: NodeJS.ProcessEnv;
  runGit: GitRunner;
};

/** Production context: git subprocesses inherit `env` (default `process.env`). */
export function hooksPathContext(env: NodeJS.ProcessEnv = process.env): HooksPathContext {
  return { env, runGit: (args) => runGit(args, undefined, env) };
}

/** Run `git config --global ...`; callers use `.stdout` and/or `.ok` explicitly. */
function gitConfig(ctx: HooksPathContext, args: string[]): GitRun {
  return ctx.runGit(["config", "--global", ...args]);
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

export function globalHooksDir(ctx: HooksPathContext): string | null {
  const { env } = ctx;
  const hp = gitConfig(ctx, ["core.hooksPath"]).stdout;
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

export function managedHooksDir(ctx: HooksPathContext = hooksPathContext()): string {
  return gitConfig(ctx, [MANAGED_KEY]).stdout;
}

/**
 * Claim outcome: "already-set" (a hooksPath existed; untouched), "claimed"
 * (quad set hooksPath; ownership recorded unless that best-effort write
 * failed, which is noted but still a claim), or "failed" (hooksPath could
 * not be set at all — the only outcome callers treat as an error).
 */
export type ClaimOutcome = "already-set" | "claimed" | "failed";

/** Install side: claim the global hooksPath when unset, record ownership, and warn loudly. */
export function claimGlobalHooksPath(
  hd: string,
  ctx: HooksPathContext = hooksPathContext(),
): ClaimOutcome {
  if (gitConfig(ctx, ["core.hooksPath"]).ok) return "already-set";
  if (!gitConfig(ctx, ["core.hooksPath", hd]).ok) {
    err(
      `installed, but could not set global core.hooksPath; run: git config --global core.hooksPath '${hd}'`,
    );
    return "failed";
  }
  err("WARNING: global core.hooksPath makes Git ignore every repository's .git/hooks directory.");
  err(
    "WARNING: pre-existing repo-local hooks will stop running; use --dir PATH or --all ROOT for a narrower install.",
  );
  err(`set global core.hooksPath to ${hd} — quad now runs in every git repository`);
  if (!gitConfig(ctx, [MANAGED_KEY, hd]).ok) {
    err("note: could not record ownership of core.hooksPath; --uninstall will leave it in place");
  }
  return "claimed";
}

/**
 * Release outcome: "released" (quad owned the path and it was unset),
 * "kept-other-hooks" (owned, but other hooks share the directory so the path
 * stays, with a note), "not-managed" (nothing owned to release; a note is
 * printed when the current path still points at `hd`), or "failed" (the
 * unset itself failed — the only outcome callers treat as an error).
 */
export type ReleaseOutcome = "released" | "kept-other-hooks" | "not-managed" | "failed";

/** Uninstall side: restore per-repo hooks only when quad set the path and owns it. */
export function releaseGlobalHooksPath(
  hd: string,
  ctx: HooksPathContext = hooksPathContext(),
): ReleaseOutcome {
  const cur = gitConfig(ctx, ["core.hooksPath"]).stdout;
  const managed = managedHooksDir(ctx);
  const expanded = cur ? expandHooksPath(cur, ctx.env) : "";
  if (managed && managed === hd && expanded === hd) {
    const others = existsSync(hd)
      ? readdirSync(hd).filter((name) => !name.startsWith(HOOK_NAME))
      : [];
    if (others.length === 0) {
      if (!gitConfig(ctx, ["--unset", MANAGED_KEY]).ok) {
        err("note: could not clear the quad ownership record for core.hooksPath");
      }
      if (gitConfig(ctx, ["--unset", "core.hooksPath"]).ok) {
        err("removed the global core.hooksPath quad set — per-repo .git/hooks are active again");
        return "released";
      }
      err(
        "could not unset global core.hooksPath; restore per-repo hooks with: git config --global --unset core.hooksPath",
      );
      return "failed";
    }
    err(
      `note: global core.hooksPath still points at ${hd} (other hooks live there); restore per-repo hooks with: git config --global --unset core.hooksPath`,
    );
    return "kept-other-hooks";
  }
  if (cur && expanded === hd) {
    err(
      `note: global core.hooksPath still points at ${hd}; restore per-repo hooks with: git config --global --unset core.hooksPath`,
    );
  }
  return "not-managed";
}

export function repoHooksDir(
  repo: string,
  ctx: HooksPathContext = hooksPathContext(),
): string | null {
  const hd = ctx.runGit(["-C", repo, "rev-parse", "--git-path", "hooks"]).stdout;
  if (!hd) return null;
  return hd.startsWith("/") ? hd : resolve(repo, hd);
}

/**
 * Ownership check, not a version check: the published Bun bundle carries a JS-safe
 * marker, older bundles predate it but still carry the distinctive preamble, and the
 * original quad shell hook carried a warning prefix. Recognising these lets a bumped
 * installer upgrade or uninstall its own hook without --force while refusing a foreign one.
 */
export function looksLikeQuadHook(path: string): boolean {
  try {
    const text = readFileSync(path, "utf8");
    return (
      /^(?:#|\/\/) quad-hook-signature: managed$/m.test(text) ||
      /^warn\(\) \{ printf 'quad: %s/m.test(text) ||
      (text.includes("quad: bun not found") && text.includes('exec bun "$0" "$@"'))
    );
  } catch {
    return false;
  }
}
