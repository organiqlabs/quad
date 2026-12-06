#!/usr/bin/env bash
/**
 * quad installer — fetches the published prepare-commit-msg hook from the release tag
 * and installs it. Default: global hooks dir. --dir/--all target specific repos.
 */
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";

import { downloadVerified, fetchText, publishedSum, rawBase, sha256File } from "./checksum";
import {
  claimGlobalHooksPath,
  err,
  globalHooksDir,
  HOOK_NAME,
  hooksPathContext,
  looksLikeQuadHook,
  managedHooksDir,
  releaseGlobalHooksPath,
  repoHooksDir,
  type HooksPathContext,
} from "./hooks-path";

// install.sh owns the release tag and exports QUAD_TAG before exec'ing this module.
// The embedded fallback serves a standalone `bun installer.ts --print-tag`; the
// version gate verifies it matches install.sh so a bump cannot leave it stale.
const TAG = process.env.QUAD_TAG ?? "v1.0.2";
const ORG_REPO = "organiqlabs/quad";

type Options = {
  dirs: string[];
  allRoot: string;
  global: boolean;
  uninstall: boolean;
  force: boolean;
};

function usageText(): string {
  return `quad installer — installs the prepare-commit-msg hook (release ${TAG})

usage: install.sh [options]

  --global         install into the global git hooks directory (default); sets
                   core.hooksPath globally to \${XDG_CONFIG_HOME:-~/.config}/git/hooks if unset
  --dir PATH       install into the repo at PATH (repeatable)
  --all ROOT       discover repos under ROOT and install into each
  --uninstall      remove quad (only if the installed hook matches the published checksum)
  --force          overwrite an unmanaged hook, or uninstall without the checksum match
  --print-tag      print the release tag and exit
  --help           this text

WARNING: a global core.hooksPath makes Git ignore every repo's .git/hooks directory, so
pre-existing local hooks stop running. Prefer --dir/--all for a narrower install.
Note: when core.hooksPath is set anywhere (global or local), --dir/--all install into the
hooks directory git resolves for those repos (possibly a shared global dir), not .git/hooks.

Examples:
  curl -fsSL https://raw.githubusercontent.com/${ORG_REPO}/${TAG}/install.sh | bash
  curl -fsSL https://raw.githubusercontent.com/${ORG_REPO}/${TAG}/install.sh | bash -s -- --global
  curl -fsSL https://raw.githubusercontent.com/${ORG_REPO}/${TAG}/install.sh | bash -s -- --dir ~/src/myrepo
  curl -fsSL https://raw.githubusercontent.com/${ORG_REPO}/${TAG}/install.sh | bash -s -- --all ~/src
  curl -fsSL https://raw.githubusercontent.com/${ORG_REPO}/${TAG}/install.sh | bash -s -- --uninstall
`;
}

export type ParseResult =
  | { type: "options"; options: Options }
  | { type: "print-tag" }
  | { type: "help" }
  | { type: "error"; message: string };

/** Validate the argv token after a value flag; shared by --dir and --all. */
function nextValue(
  flag: "--dir" | "--all",
  argv: string[],
  i: number,
): { value: string } | { error: string } {
  const value = argv[i + 1];
  if (!value) return { error: `${flag} needs a value` };
  if (value.startsWith("-")) return { error: `${flag}: '${value}' looks like a flag, not a path` };
  return { value };
}

/**
 * Pure argument parsing: no process IO, no exiting. The entry point (`run`)
 * renders the action and owns every write/exit. `--print-tag`/`--help` return
 * immediately, matching the previous inline-exit behavior.
 */
export function parseArgs(argv: string[]): ParseResult {
  const opts: Options = { dirs: [], allRoot: "", global: false, uninstall: false, force: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    switch (arg) {
      case "--dir": {
        const next = nextValue("--dir", argv, i);
        if ("error" in next) return { type: "error", message: next.error };
        opts.dirs.push(next.value);
        i += 1;
        break;
      }
      case "--all": {
        const next = nextValue("--all", argv, i);
        if ("error" in next) return { type: "error", message: next.error };
        opts.allRoot = next.value;
        i += 1;
        break;
      }
      case "--global":
        opts.global = true;
        break;
      case "--uninstall":
        opts.uninstall = true;
        break;
      case "--force":
        opts.force = true;
        break;
      case "--print-tag":
        return { type: "print-tag" };
      case "--help":
      case "-h":
        return { type: "help" };
      default:
        return { type: "error", message: `unknown flag '${arg}' (see --help)` };
    }
  }
  if (opts.global && (opts.dirs.length > 0 || opts.allRoot)) {
    return { type: "error", message: "--global cannot be combined with --dir/--all" };
  }
  return { type: "options", options: opts };
}

function discoverRepos(opts: Options, ctx: HooksPathContext): string[] {
  if (opts.dirs.length > 0) return [...new Set(opts.dirs)].sort();
  const roots = new Set<string>();
  const top = ctx.runGit(["-C", opts.allRoot, "rev-parse", "--show-toplevel"]).stdout;
  if (top) roots.add(top);
  const r = spawnSync("find", [opts.allRoot, "-name", ".git", "-prune", "-print"], {
    encoding: "utf8",
  });
  if (!r.error && r.status === 0) {
    for (const line of r.stdout.split("\n")) {
      if (!line) continue;
      roots.add(line.replace(/\/\.git$/, ""));
    }
  }
  return [...roots]
    .filter((d) => ctx.runGit(["-C", d, "rev-parse", "--git-path", "hooks"]).stdout !== "")
    .sort();
}

function beforeTs(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${process.pid}`;
}

function uninstallOne(
  kind: "global" | "repo",
  target: string,
  hookSum: string,
  force: boolean,
  ctx: HooksPathContext,
): boolean {
  const hd = kind === "global" ? target : repoHooksDir(target, ctx);
  if (!hd) {
    err(`${target}: not a git repository; skipping`);
    return false;
  }
  const label = kind === "global" ? "global" : target;
  const dest = `${hd}/${HOOK_NAME}`;
  const ts = beforeTs();

  if (!existsSync(dest)) {
    if (kind === "global" && managedHooksDir(ctx) === hd) {
      releaseGlobalHooksPath(hd, ctx);
      process.stdout.write(
        `${label}: no hook file at ${dest}; removing the global hooksPath quad set\n`,
      );
    } else {
      process.stdout.write(`${label}: no hook installed; nothing to do\n`);
    }
    return true;
  }
  if (!hookSum) {
    err(`${label}: could not fetch checksums.txt; refusing to uninstall without --force`);
    return false;
  }
  if (sha256File(dest) !== hookSum && !force) {
    err(
      `${label}: ${HOOK_NAME} checksum differs from the published ${TAG} hook; refusing to uninstall without --force (--force moves the hook aside)`,
    );
    return false;
  }
  try {
    renameSync(dest, `${dest}.uninstalled.${ts}`);
  } catch {
    err(`${label}: could not move ${dest} aside; hook left in place`);
    return false;
  }
  process.stdout.write(`${label}: uninstalled (moved to ${HOOK_NAME}.uninstalled.${ts})\n`);
  if (kind === "global") return releaseGlobalHooksPath(hd, ctx) !== "failed";
  return true;
}

function installOne(
  kind: "global" | "repo",
  target: string,
  hookSum: string,
  force: boolean,
  downloaded: Uint8Array | null,
  ctx: HooksPathContext,
): boolean {
  const hd = kind === "global" ? target : repoHooksDir(target, ctx);
  if (!hd) {
    err(`${target}: not a git repository; skipping`);
    return false;
  }
  const label = kind === "global" ? "global" : target;
  const dest = `${hd}/${HOOK_NAME}`;
  const ts = beforeTs();

  if (existsSync(dest)) {
    if (sha256File(dest) === hookSum && !force) {
      process.stdout.write(`${label}: already at ${TAG}; refreshing anyway\n`);
    } else if (looksLikeQuadHook(dest)) {
      copyFileSync(dest, `${dest}.bak.${ts}`);
      process.stdout.write(
        `${label}: existing quad hook backed up to ${HOOK_NAME}.bak.${ts}; upgrading to ${TAG}\n`,
      );
    } else if (force) {
      copyFileSync(dest, `${dest}.bak.${ts}`);
      process.stdout.write(`${label}: existing hook backed up to ${HOOK_NAME}.bak.${ts}\n`);
    } else {
      err(
        `${label}: ${HOOK_NAME} checksum differs from the published ${TAG} hook; refusing to overwrite without --force (--force backs up first)`,
      );
      return false;
    }
  }

  try {
    mkdirSync(hd, { recursive: true });
  } catch {
    err(`${label}: cannot create hooks dir ${hd}`);
    return false;
  }
  if (!downloaded) {
    err(`${label}: could not copy hook to ${dest}`);
    return false;
  }
  try {
    writeFileSync(dest, downloaded);
    chmodSync(dest, 0o755);
  } catch {
    err(`${label}: could not copy hook to ${dest}`);
    return false;
  }
  process.stdout.write(`${label}: quad installed (hook: ${dest})\n`);
  if (kind === "global") return claimGlobalHooksPath(hd, ctx) !== "failed";
  return true;
}

/**
 * Orchestration entry: parses, renders the parse action, then runs the
 * install/uninstall flow. Returns the exit code; only `main` exits.
 */
export async function run(argv: string[], env: NodeJS.ProcessEnv = process.env): Promise<number> {
  const parsed = parseArgs(argv);
  if (parsed.type === "print-tag") {
    process.stdout.write(`${TAG}\n`);
    return 0;
  }
  if (parsed.type === "help") {
    process.stdout.write(usageText());
    return 0;
  }
  if (parsed.type === "error") {
    err(parsed.message);
    return 2;
  }
  const opts = parsed.options;
  const ctx = hooksPathContext(env);

  if (!ctx.runGit(["--version"]).ok) {
    err("'git' not found; install it and retry");
    return 1;
  }

  const raw = rawBase(env);
  let hookSum = "";
  try {
    hookSum = publishedSum(await fetchText(`${raw}/checksums.txt`), HOOK_NAME);
  } catch {
    /* an unreachable checksums endpoint leaves hookSum empty */
  }

  let downloaded: Uint8Array | null = null;
  if (!opts.uninstall) {
    try {
      if (!hookSum) {
        err("could not fetch checksums.txt from the tag; refusing to install unverified code");
        return 1;
      }
      downloaded = await downloadVerified(raw, HOOK_NAME, hookSum);
    } catch (error) {
      err(error instanceof Error ? error.message : String(error));
      return 1;
    }
  }

  let rc = 0;
  const applyOne = (kind: "global" | "repo", target: string): void => {
    const ok = opts.uninstall
      ? uninstallOne(kind, target, hookSum, opts.force, ctx)
      : installOne(kind, target, hookSum, opts.force, downloaded, ctx);
    if (!ok) rc = 1;
  };
  if (opts.global || (opts.dirs.length === 0 && !opts.allRoot)) {
    const gh = globalHooksDir(ctx);
    if (!gh) return 1;
    applyOne("global", gh);
  } else {
    let found = 0;
    for (const repo of discoverRepos(opts, ctx)) {
      if (!repo) continue;
      found = 1;
      applyOne("repo", repo);
    }
    if (found === 0) {
      err(`no git repositories found${opts.allRoot ? ` under '${opts.allRoot}'` : ""}`);
      rc = 1;
    }
  }

  if (!opts.uninstall && rc === 0) {
    process.stdout.write(`
Next: export GEMINI_API_KEY=... and run \`git commit\` — the editor opens with an AI draft.
Installed globally by default, the hook runs in every git repository. NOTE: this shadows
every repo-local .git/hooks directory; use --dir PATH or --all ROOT to avoid that.
--uninstall restores per-repo hooks when quad set the path and no other hooks share it.
The hook never blocks a commit; without a key it is inert. SKIP_AI_COMMIT=1 bypasses.
`);
  }
  return rc;
}

async function main(): Promise<void> {
  process.exit(await run(process.argv.slice(2)));
}

if (import.meta.main) {
  await main();
}
