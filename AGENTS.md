# AGENTS.md

Standalone Gemini-backed commit-message drafting hook. Published files: `prepare-commit-msg`
(POSIX sh preamble + bundled TypeScript run by Bun, built from `src/hook/`), `installer.ts`
(Bun bundle built from `src/installer/`, downloaded and checksum-verified by `install.sh`),
and `install.sh` (curl installer for the hook; default target is the global git hooks
directory — sets `core.hooksPath` to `~/.config/git/hooks` globally after a successful global
install when unset; `--dir`/`--all` target specific repos; `--global` is the explicit form of
the default). Plus `src/` (hook, installer, and shared TypeScript sources), `tests/` (Bun test
suites), `tools/` (Bun generators, checker, and bundle builders), `README.md`, `.gitignore`,
`.gitattributes`, `LICENSE` (MIT), and `checksums.txt` (published sha256 of all three published
artifacts — `prepare-commit-msg`, `install.sh`, `installer.ts` — read from the tag at install
time; regenerate after any edit to any of them with `bun run checksums`). Local quality findings
live in the gitignored `.specify/extensions/pomona/tasks.md` queue, consumed via
`SPECIFY_FEATURE_DIRECTORY=.specify/extensions/pomona /speckit.implement` — local state, not
shipped. Git repo, branch `main`; no CI — every gate is a `tools/*.ts` script invoked
through package.json scripts. Don't invent
toolchain commands. This repo is published as `organiqlabs/quad` — `install.sh`
downloads the release tag defined by `TAG` in `install.sh`, not the worktree. See
`RELEASING.md` for the release procedure; `TAG` is the single source of truth and
`bun run check-version` verifies the release-bearing files (`install.sh`, `README.md`,
`src/installer/main.ts`, `src/installer/checksum.ts`) match it.
Read the tag through `bash install.sh --print-tag`; `tools/check-version.ts` and its suite consume
that stable reader instead of parsing the assignment.
Unrelated docs may quote historical versions without blocking a bump.

## Identity

- The file is named `prepare-commit-msg`; install it as Git's `prepare-commit-msg` hook:
  `install -m755 prepare-commit-msg /path/to/repo/.git/hooks/prepare-commit-msg`.
  Dogfooding: `core.hooksPath` set anywhere (e.g. the installer's own global default,
  `~/.config/git/hooks`) shadows `$GIT_DIR/hooks` entirely — a repo-local copy then never
  runs. On hooksPath machines, dogfood by refreshing the hooksPath-resolved copy instead:
  `install -m755 prepare-commit-msg "$(git rev-parse --git-path hooks)/prepare-commit-msg"`
  (`--git-path hooks` resolves correctly either way).
- Not the pre-commit framework (pre-commit.com): no `.pre-commit-config.yaml`, no Python
  dep, no pip. Don't look for framework config here.
- Not the same as `../hooks/` (sibling Bun/TypeScript project, organiqbit-hooks, with
  consent/audit/TOML config). This file is a self-contained POSIX sh preamble plus a
  bundled TypeScript bundle run by Bun; don't port code between them.

## Behavior contract (preserve when editing)

- Never blocks a commit: every failure path warns on stderr and `exit 0`.
  TypeScript runs under Bun with strict mode. Sole exception: SIGINT/SIGTERM (the user or git
  aborts the commit anyway) clean up and exit 130/143.
- Silent no-op when: no message-file argument; `SKIP_AI_COMMIT=1` (checked before any git/network
  call); commit source is `message|merge|squash|commit` (i.e. `-m`, merge, squash, amend); the
  message file already has non-comment content; the staged diff is empty.
- Warns and exits 0 (message/file untouched) when: the message file is not readable, a directory,
  or a fifo; `git` (or Bun in the sh preamble) missing; the message file cannot be inspected
  (rc≥2); the message directory is not writable; `GEMINI_API_KEY` unset or contains characters
  unsafe for the request header (`"`, `\`, CR, LF); the response is unparseable, empty after
  fence-stripping, or over 10 MiB.
- Diff excludes (case-insensitive, matched at any depth — root and nested; `*`-prefixed
  patterns apply everywhere):
  <!-- BEGIN GENERATED DENY-LIST -->

  - Environment files: `*.env`, `*.env.*`, `*.envrc*`.
  - Credential and config files: `*.npmrc`, `*.pypirc`, `*.netrc`, `*.git-credentials`, `*credentials*.json`, `*secrets.*`, `*.pgpass`, `*.htpasswd`, `*.docker/config.json`, `*.kube/config`, `*.aws/credentials`, `*.m2/settings.xml`, `*.dockercfg`, `*_netrc`, `*.cargo/credentials*`, `*.gem/credentials`.
  - Private keys and certificates: `*id_rsa*`, `*id_dsa*`, `*id_ecdsa*`, `*id_ed25519*`, `*.ppk`, `*.p12`, `*.pfx`, `*.jks`, `*.keystore`, `*.pem`, `*.key`, `*.asc`, `*.gpg`.
  - Terraform material: `*.tfstate*`.
  - Vault material: `*.vault-token`, `*.vault_pass`, `*vault-password*`, `*vault_password*`.
  - Kerberos material: `*.keytab`.
  - Apple keys: `*.p8`.
  - Yarnrc auth: `*.yarnrc*`.
  - Lockfiles: `*.lock`, `*package-lock.json`, `*npm-shrinkwrap.json`, `*pnpm-lock.yaml`, `*bun.lockb`.
  - Minified assets: `*.min.js`, `*.min.css`, `*.map`.

  <!-- END GENERATED DENY-LIST -->

  The deny-list errs on the safe side by design: a legitimate source file whose name matches an
  exclude pattern (e.g. `*secrets.*`) is kept out of the payload; tightening it risks leaking a real
  credential. Keep these intact — they exist so secrets never reach the API.
  `tests/sentinels.test.ts` has the generated sentinel matrix. The list and the
  sentinel matrix are generated from `secret-excludes.registry` by `bun run generate-excludes`;
  edit only the registry, never the generated blocks.

- API key goes in the request header, never argv (keeps it out of `ps`). Don't "simplify" this.

<!-- BEGIN GENERATED KNOB CONTRACT -->

- Diff cap is derived from an **input-token budget**, not a blind constant:
  `cap_chars = GEMINI_MAX_INPUT_TOKENS * 3 - 6000` (floored at 2000), because the diff has to fit
  the plan tier's input quota — a fixed 30000 chars can blow a free-tier per-minute budget and
  surface as a silent `no message generated`. `GEMINI_MAX_INPUT_TOKENS` default 8000 (⇒ 18000-char
  cap); the 3 chars/token ratio is deliberately conservative (code tokenizes denser than prose, so
  under-estimating truncates early rather than risking a rejected request). Raise it for a paid
  tier; the NOTE names the budget so a truncated payload is self-explaining. The `3` chars/token
  ratio and `6000`-char overhead are **unmeasured heuristics**, not tokenizer/quota measurements;
  keep describing them that way in docs and tune the budget empirically rather than claiming
  exact accounting.
  `GEMINI_MAX_DIFF_CHARS`, when set, is a manual override that may only **narrow**: a value above
  the derived cap is clamped down to it (the token budget is a hard ceiling), so a stale large
  value cannot silently push the request past the quota. Truncation itself is unchanged: cut at a
  line boundary, or a raw slice with different NOTE wording when no newline exists in the cut.
  `GEMINI_MODEL` default `gemini-3.5-flash-lite` (validated against `A-Za-z0-9._-`; anything else
  warns and falls back); `GEMINI_TIMEOUT` default 20s (over 2 digits ⇒ 20).
  Env-var fallback rules (all zero-style values such as `00` count as zero, which
  also falls back): `GEMINI_MAX_INPUT_TOKENS` non-numeric, ≤0, or >9 digits → 8000;
  `GEMINI_MAX_DIFF_CHARS` non-numeric, ≤0, or >15 digits → the token-derived cap;
  `GEMINI_TIMEOUT` non-numeric, ≤0, or >2 digits → 20. `git diff` runs with `--no-ext-diff --no-textconv`
  so user config/textconv drivers can't alter or leak the payload; `--stat` is capped at
  4000 bytes (byte-accurate precheck; a possibly partial first tail line is dropped on cut;
  a single >4000-byte stat line with no newline is kept as the raw 4000-byte slice).
- Output: Conventional Commits is requested in the prompt; there is no configurable subject or
  body knob. After fence/control-char stripping, the response goes through one post-processing
  pipeline: `clean_dangling_words` drops trailing connector words from the last non-empty line,
  then `wrap_text` re-wraps the body to a fixed 82 columns (`BODY_WRAP_WIDTH`), reassembling it
  under the untouched subject. Prepends the draft above git's existing comment block (written
  via same-dir temp file + rename).
- `GEMINI_DETAIL_LEVEL` picks the detail tier sent in the prompt: `minimal` (default) | `standard`
  | `detailed` (case-insensitive); anything unrecognized warns and falls back to minimal. It does
  not alter the message text.

<!-- END GENERATED KNOB CONTRACT -->

## Verify

- `bun run test` is the single source of truth for all local gates (package.json scripts,
  each delegating one line to a `tools/*.ts` gate); `bun run help` lists the
  install/uninstall/checksums/generate-excludes/check-installed-hook and check-release
  commands. Don't add a new install or test command to the docs without adding its
  `tools/*.ts` script and package.json script first.
- `bun run check-installed-hook` is the dogfooding drift guard: it compares the
  hooksPath-resolved installed hook against the published hash in `checksums.txt`. It is
  environment-dependent and deliberately outside `bun run test`. If it reports STALE, refresh
  the local copy with `install -m755 prepare-commit-msg "$(git rev-parse --git-path hooks)/prepare-commit-msg"`.
- `bun run check-release` is the network release gate: it reads `TAG` via
  `bash install.sh --print-tag`, fetches `checksums.txt`, `install.sh`, `installer.ts` and
  `prepare-commit-msg` from that tag, verifies the published hashes, and performs a
  throwaway `--dir` install in a scratch repo. It requires network access and
  `curl`/`git` subprocesses. Run it after pushing a tag; it is
  required by `RELEASING.md` and deliberately outside `bun run test` (offline).
- The secret deny-list has four generated copies: hook `EXCLUDES`, the README and AGENTS
  lists, and the sentinel fixture. `secret-excludes.registry` is the only source of truth;
  `bun run generate-excludes` rewrites all four and `bun run check-generated` (part of `bun run test`)
  fails on a stale block. Never hand-edit a generated block. The hook stays self-contained,
  so the release has no runtime dependency on the registry.
- The knob reference in README.md and AGENTS.md is generated from the constants in
  `src/hook/knobs.ts` by `bun run generate-knobs`; `bun run check-generated` (part of `bun run test`)
  fails on a stale block. Edit the TypeScript constants, never the generated blocks.
- Deps: `bash` for the install bootstrap and **Bun 1.4+** for the hook and installer. The
  hook is a single file: a POSIX sh preamble execs Bun; with no Bun on `PATH` it warns and
  exits 0. The API key travels in the request header, never argv. The bootstrap needs
  `curl`, `git`, `awk` and `sha256sum`/`shasum` for piped installs; a checkout only needs
  `git`. The hook only shells out to git.
- `bun run test` runs `bun check`, `bun fmt --check src tools tests`, both generators in check
  mode, the version checker and its suite, a checksum recompute/diff, a bundle-drift check
  (`check-bundles`: rebuild both published bundles from `src/` in a scratch dir and byte-compare),
  and the `bun test` hook and installer suites. The version suite builds scratch git repos (no network) and
  asserts the checker fails rather than passing vacuously when it cannot scan. The hook
  suites use a local stub server for the API, never touch the network, and run in temp git
  repos with isolated `GIT_CONFIG_NOSYSTEM`/`GIT_CONFIG_GLOBAL`.
- The installer suite serves the published artifacts from a local stub and sandboxes
  `HOME`/`GIT_CONFIG_GLOBAL` per case, so it never touches the real home or global config.
