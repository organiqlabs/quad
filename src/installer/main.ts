#!/usr/bin/env bash
/**
 * quad installer — fetches the published prepare-commit-msg hook from the release tag
 * and installs it. Default: global hooks dir. --dir/--all target specific repos.
 */
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";

import { downloadVerified, fetchText, publishedSum, rawBase, sha256File } from "./checksum";
import {
  err,
  globalHooksDir,
  globalPostAction,
  HOOK_NAME,
  looksLikeQuadHook,
  managedHooksDir,
  repoHooksDir,
} from "./hooks-path";

// install.sh owns the release tag and exports QUAD_TAG before exec'ing this module.
// The embedded fallback serves a standalone `bun installer.js --print-tag`; the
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

function usage(): void {
  process.stdout.write(`quad installer — installs the prepare-commit-msg hook (release ${TAG})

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
`);
}

function parseArgs(argv: string[]): Options | null {
  const opts: Options = { dirs: [], allRoot: "", global: false, uninstall: false, force: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    switch (arg) {
      case "--dir": {
        const value = argv[i + 1];
        if (!value) {
          err("--dir needs a value");
          return null;
        }
        if (value.startsWith("-")) {
          err(`--dir: '${value}' looks like a flag, not a path`);
          return null;
        }
        opts.dirs.push(value);
        i += 1;
        break;
      }
      case "--all": {
        const value = argv[i + 1];
        if (!value) {
          err("--all needs a value");
          return null;
        }
        if (value.startsWith("-")) {
          err(`--all: '${value}' looks like a flag, not a path`);
          return null;
        }
        opts.allRoot = value;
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
        process.stdout.write(`${TAG}\n`);
        process.exit(0);
      case "--help":
      case "-h":
        usage();
        process.exit(0);
      default:
        err(`unknown flag '${arg}' (see --help)`);
        return null;
    }
  }
  if (opts.global && (opts.dirs.length > 0 || opts.allRoot)) {
    err("--global cannot be combined with --dir/--all");
    return null;
  }
  return opts;
}

function git(args: string[]): string {
  const r = spawnSync("git", args, { encoding: "utf8" });
  if (r.error || r.status !== 0) return "";
  return r.stdout.replace(/\n+$/, "");
}

function discoverRepos(opts: Options): string[] {
  if (opts.dirs.length > 0) return [...new Set(opts.dirs)].sort();
  const roots = new Set<string>();
  const top = git(["-C", opts.allRoot, "rev-parse", "--show-toplevel"]);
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
  return [...roots].filter((d) => git(["-C", d, "rev-parse", "--git-path", "hooks"]) !== "").sort();
}

function beforeTs(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${process.pid}`;
}

function installOne(
  kind: "global" | "repo",
  target: string,
  opts: Options,
  hookSum: string,
  downloaded: Uint8Array | null,
): boolean {
  const hd = kind === "global" ? target : repoHooksDir(target);
  if (!hd) {
    err(`${target}: not a git repository; skipping`);
    return false;
  }
  const label = kind === "global" ? "global" : target;
  const dest = `${hd}/${HOOK_NAME}`;
  const ts = beforeTs();

  if (opts.uninstall) {
    if (!existsSync(dest)) {
      if (kind === "global" && managedHooksDir() === hd) {
        globalPostAction(hd, "uninstall");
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
    if (sha256File(dest) !== hookSum && !opts.force) {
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
    if (kind === "global") globalPostAction(hd, "uninstall");
    return true;
  }

  if (existsSync(dest)) {
    if (sha256File(dest) === hookSum && !opts.force) {
      process.stdout.write(`${label}: already at ${TAG}; refreshing anyway\n`);
    } else if (looksLikeQuadHook(dest)) {
      copyFileSync(dest, `${dest}.bak.${ts}`);
      process.stdout.write(
        `${label}: existing quad hook backed up to ${HOOK_NAME}.bak.${ts}; upgrading to ${TAG}\n`,
      );
    } else if (opts.force) {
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
  if (kind === "global") return globalPostAction(hd, "install");
  return true;
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const opts = parseArgs(argv);
  if (!opts) process.exit(2);

  if (spawnSync("git", ["--version"]).error) {
    err("'git' not found; install it and retry");
    process.exit(1);
  }

  const env = process.env;
  const raw = rawBase(env);
  let hookSum = "";
  try {
    hookSum = publishedSum(await fetchText(`${raw}/checksums.txt`), HOOK_NAME);
  } catch {
    /* an unreachable checksums endpoint leaves hookSum empty */
  }

  let downloaded: Uint8Array | null = null;
  let tmpd = "";
  if (!opts.uninstall) {
    try {
      tmpd = mkdtempSync(`${tmpdir()}/quad-install-`);
    } catch {
      err("mktemp -d failed");
      process.exit(1);
    }
    try {
      if (!hookSum) {
        err("could not fetch checksums.txt from the tag; refusing to install unverified code");
        process.exit(1);
      }
      downloaded = await downloadVerified(raw, HOOK_NAME, hookSum);
    } catch (error) {
      err(error instanceof Error ? error.message : String(error));
      process.exit(1);
    }
  }

  let rc = 0;
  try {
    if (opts.global || (opts.dirs.length === 0 && !opts.allRoot)) {
      const gh = globalHooksDir(env);
      if (!gh) process.exit(1);
      if (!installOne("global", gh, opts, hookSum, downloaded)) rc = 1;
    } else {
      let found = 0;
      for (const repo of discoverRepos(opts)) {
        if (!repo) continue;
        found = 1;
        if (!installOne("repo", repo, opts, hookSum, downloaded)) rc = 1;
      }
      if (found === 0) {
        err(`no git repositories found${opts.allRoot ? ` under '${opts.allRoot}'` : ""}`);
        rc = 1;
      }
    }
  } finally {
    if (tmpd) rmSync(tmpd, { recursive: true, force: true });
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
  process.exit(rc);
}

await main();
