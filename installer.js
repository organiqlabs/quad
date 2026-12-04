#!/usr/bin/env bash
// @bun

// src/installer/main.ts
import { spawnSync as spawnSync2 } from "child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync as existsSync2,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  writeFileSync as writeFileSync2,
} from "fs";
import { tmpdir } from "os";

// src/installer/checksum.ts
import { createHash } from "crypto";
import { readFileSync, writeFileSync } from "fs";
function rawBase(env) {
  return (
    env.QUAD_RAW_URL ??
    env.QUAD_RAW ??
    `https://raw.githubusercontent.com/organiqlabs/quad/${env.QUAD_TAG ?? "v1.0.2"}`
  );
}
function sha256File(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}
function sha256Bytes(bytes) {
  return createHash("sha256").update(Buffer.from(bytes)).digest("hex");
}
function publishedSum(text, filename) {
  for (const line of text.split(/\r?\n/)) {
    const fields = line.trim().split(/\s+/);
    if (fields.length >= 2 && fields[1] === filename) return fields[0] ?? "";
  }
  return "";
}
async function fetchText(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  return response.text();
}
async function downloadVerified(raw, filename, expected) {
  const response = await fetch(`${raw}/${filename}`);
  if (!response.ok) throw new Error(`download of ${raw}/${filename} failed`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (sha256Bytes(bytes) !== expected) {
    throw new Error(
      `checksum mismatch for ${filename} (want ${expected}, got ${sha256Bytes(bytes)})`,
    );
  }
  return bytes;
}

// src/installer/hooks-path.ts
import { spawnSync } from "child_process";
import { existsSync, readdirSync, readFileSync as readFileSync2, statSync } from "fs";
import { resolve } from "path";
var HOOK_NAME = "prepare-commit-msg";
var MANAGED_KEY = "quad.hooksPathManaged";
var LEGACY_MANAGED_KEY = "hoosky.hooksPathManaged";
function err(message) {
  process.stderr.write(`quad-install: ${message}
`);
}
function gitConfig(args) {
  const r = spawnSync("git", ["config", "--global", ...args], { encoding: "utf8" });
  if (r.error || r.status !== 0) return "";
  return r.stdout.replace(/\n+$/, "");
}
function git(args) {
  const r = spawnSync("git", args, { encoding: "utf8" });
  if (r.error || r.status !== 0) return "";
  return r.stdout.replace(/\n+$/, "");
}
function hasGitConfig(key) {
  const r = spawnSync("git", ["config", "--global", key], { encoding: "utf8" });
  return !r.error && r.status === 0;
}
function gitOk(args) {
  const r = spawnSync("git", args, { encoding: "utf8" });
  return !r.error && r.status === 0;
}
function requireHome(env) {
  if (!env.HOME) {
    err(
      "HOME is not set; cannot resolve the global git hooks directory. Set HOME, or pass --dir PATH / --all ROOT to install into specific repositories.",
    );
    return null;
  }
  return env.HOME;
}
function expandHooksPath(value, env) {
  if (value.startsWith("~/")) {
    const home = requireHome(env);
    return home ? `${home}/${value.slice(2)}` : null;
  }
  if (value === "~") return requireHome(env);
  if (value.startsWith("/")) return value;
  return null;
}
function globalHooksDir(env) {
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
function managedHooksDir() {
  return gitConfig([MANAGED_KEY]) || gitConfig([LEGACY_MANAGED_KEY]);
}
function globalPostAction(hd, phase) {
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
    err(`set global core.hooksPath to ${hd} \u2014 quad now runs in every git repository`);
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
        err(
          "removed the global core.hooksPath quad set \u2014 per-repo .git/hooks are active again",
        );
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
function repoHooksDir(repo) {
  const hd = git(["-C", repo, "rev-parse", "--git-path", "hooks"]);
  if (!hd) return null;
  return hd.startsWith("/") ? hd : resolve(repo, hd);
}
function looksLikeQuadHook(path) {
  try {
    const text = readFileSync2(path, "utf8");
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

// src/installer/main.ts
var TAG = process.env.QUAD_TAG ?? "v1.0.2";
var ORG_REPO = "organiqlabs/quad";
function usage() {
  process.stdout.write(`quad installer \u2014 installs the prepare-commit-msg hook (release ${TAG})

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
function parseArgs(argv) {
  const opts = { dirs: [], allRoot: "", global: false, uninstall: false, force: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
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
        process.stdout.write(`${TAG}
`);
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
function git2(args) {
  const r = spawnSync2("git", args, { encoding: "utf8" });
  if (r.error || r.status !== 0) return "";
  return r.stdout.replace(/\n+$/, "");
}
function discoverRepos(opts) {
  if (opts.dirs.length > 0) return [...new Set(opts.dirs)].sort();
  const roots = new Set();
  const top = git2(["-C", opts.allRoot, "rev-parse", "--show-toplevel"]);
  if (top) roots.add(top);
  const r = spawnSync2("find", [opts.allRoot, "-name", ".git", "-prune", "-print"], {
    encoding: "utf8",
  });
  if (!r.error && r.status === 0) {
    for (const line of r.stdout.split(`
`)) {
      if (!line) continue;
      roots.add(line.replace(/\/\.git$/, ""));
    }
  }
  return [...roots]
    .filter((d) => git2(["-C", d, "rev-parse", "--git-path", "hooks"]) !== "")
    .sort();
}
function beforeTs() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${process.pid}`;
}
function installOne(kind, target, opts, hookSum, downloaded) {
  const hd = kind === "global" ? target : repoHooksDir(target);
  if (!hd) {
    err(`${target}: not a git repository; skipping`);
    return false;
  }
  const label = kind === "global" ? "global" : target;
  const dest = `${hd}/${HOOK_NAME}`;
  const ts = beforeTs();
  if (opts.uninstall) {
    if (!existsSync2(dest)) {
      if (kind === "global" && managedHooksDir() === hd) {
        globalPostAction(hd, "uninstall");
        process.stdout
          .write(`${label}: no hook file at ${dest}; removing the global hooksPath quad set
`);
      } else {
        process.stdout.write(`${label}: no hook installed; nothing to do
`);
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
    process.stdout.write(`${label}: uninstalled (moved to ${HOOK_NAME}.uninstalled.${ts})
`);
    if (kind === "global") globalPostAction(hd, "uninstall");
    return true;
  }
  if (existsSync2(dest)) {
    if (sha256File(dest) === hookSum && !opts.force) {
      process.stdout.write(`${label}: already at ${TAG}; refreshing anyway
`);
    } else if (looksLikeQuadHook(dest)) {
      copyFileSync(dest, `${dest}.bak.${ts}`);
      process.stdout
        .write(`${label}: existing quad hook backed up to ${HOOK_NAME}.bak.${ts}; upgrading to ${TAG}
`);
    } else if (opts.force) {
      copyFileSync(dest, `${dest}.bak.${ts}`);
      process.stdout.write(`${label}: existing hook backed up to ${HOOK_NAME}.bak.${ts}
`);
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
    writeFileSync2(dest, downloaded);
    chmodSync(dest, 493);
  } catch {
    err(`${label}: could not copy hook to ${dest}`);
    return false;
  }
  process.stdout.write(`${label}: quad installed (hook: ${dest})
`);
  if (kind === "global") return globalPostAction(hd, "install");
  return true;
}
async function main() {
  const argv = process.argv.slice(2);
  const opts = parseArgs(argv);
  if (!opts) process.exit(2);
  if (spawnSync2("git", ["--version"]).error) {
    err("'git' not found; install it and retry");
    process.exit(1);
  }
  const env = process.env;
  const raw = rawBase(env);
  let hookSum = "";
  try {
    hookSum = publishedSum(await fetchText(`${raw}/checksums.txt`), HOOK_NAME);
  } catch {}
  let downloaded = null;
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
Next: export GEMINI_API_KEY=... and run \`git commit\` \u2014 the editor opens with an AI draft.
Installed globally by default, the hook runs in every git repository. NOTE: this shadows
every repo-local .git/hooks directory; use --dir PATH or --all ROOT to avoid that.
--uninstall restores per-repo hooks when quad set the path and no other hooks share it.
The hook never blocks a commit; without a key it is inert. SKIP_AI_COMMIT=1 bypasses.
`);
  }
  process.exit(rc);
}
await main();
