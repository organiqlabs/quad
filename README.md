# quad

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

One Gemini request drafts a Conventional Commits message from your staged diff and
pre-fills the commit editor. It never blocks a commit: every failure path falls
back to the normal empty message. (Sole exception: Ctrl-C/kill aborts the commit
— and cleans up its temp files — as any interrupt would.)

## Install

```sh
curl -fsSL https://raw.githubusercontent.com/organiqlabs/quad/v1.0.2/install.sh | bash
```

**Prerequisite: Bun 1.4+** must be on your `PATH` when you commit. The published hook is a
single file with a POSIX sh preamble that hands off to Bun; without Bun it prints one
warning and exits 0, so your commit still proceeds — you just do not get an AI draft.
Install Bun from <https://bun.com> before installing quad if you want drafting.

That installs the `prepare-commit-msg` hook into your **global git hooks directory** —
`~/.config/git/hooks` by default, or the directory your global `core.hooksPath` points at —
so it runs in every repository. If `core.hooksPath` isn't set yet, the installer creates
`~/.config/git/hooks`, sets `core.hooksPath` globally to point at it, and warns loudly:
**a global `core.hooksPath` makes Git ignore every repository's `.git/hooks` directory, so
any pre-existing repo-local hooks stop running.** Use `--dir PATH` or `--all ROOT` to avoid
that. Other modes: `--dir PATH` (one repo at PATH; repeatable), `--all ~/src` (every repo under a root),
`--global` (explicit form of the default), `--uninstall` (removes only if it matches the
published checksum; add `--force` to override), `--print-tag` (prints the release tag and
exits). The installer verifies the downloaded hook against `checksums.txt` from the same tag
and refuses to install unverified code. `--print-tag` is the stable reader for the tag: it
prints `TAG` and exits 0 before any dependency checks or config writes, so tooling never has
to parse the assignment out of this script. `tools/check-version.ts` and `tests/version.test.ts` consume it.
Note: when `core.hooksPath` is set anywhere (global or repo-local), `--dir`/`--all` install
into the hooks directory git resolves for those repos — possibly a shared global directory —
not `.git/hooks`.
Installer download overrides (test seams): `QUAD_RAW_URL` (or its legacy alias `QUAD_RAW`)
replaces the base URL from which `install.sh` fetches `checksums.txt` and `installer.js`;
`QUAD_TAG` replaces the tag in the default base when the bundled installer runs directly.
`install.sh` exports `QUAD_TAG` and `QUAD_RAW` itself, so setting those by hand does not
change a bootstrap-driven install. **Warning:** these variables choose the source of the
checksums and of the executable the installer verifies and runs. They exist for the offline
installer test suite; do not set them in production, because a redirected base can install
code you did not audit.

Then verify:

```sh
test -x "$(git config --global core.hooksPath)/prepare-commit-msg" && echo hook-installed
```

Prefer no curl-pipe? The manual equivalent:

```sh
mkdir -p "$HOME/.config/git/hooks"
[ -n "$(git config --global core.hooksPath)" ] || git config --global core.hooksPath "$HOME/.config/git/hooks"
curl -fsSL -o "$(git config --global core.hooksPath)/prepare-commit-msg" \
  https://raw.githubusercontent.com/organiqlabs/quad/v1.0.2/prepare-commit-msg
chmod 0755 "$(git config --global core.hooksPath)/prepare-commit-msg"
```

Per-repo instead of global? Swap `$(git config --global core.hooksPath)` for
`$(git rev-parse --git-path hooks)` and skip the config line. To go back,
`git config --global --unset core.hooksPath` restores per-repo hooks. `--uninstall` does
that automatically when quad set the path and no other hooks share the directory; it
never removes a `core.hooksPath` you configured yourself.

The default/global install resolves `~/...` and the XDG config dir from `HOME`; if `HOME`
is unset it exits with a clear error telling you to set it or use `--dir`/`--all`.
Per-repo installs do not need `HOME`.

The file is named `prepare-commit-msg`, and that's what it installs as — Git's
`prepare-commit-msg` hook. It is not the `pre-commit.com` framework and not the
sibling `organiqbit-hooks` TypeScript project. For dogfooding, refresh the hook in the
directory Git actually resolves for this repo. When `core.hooksPath` is set — the installer
sets it globally by default — a copy in `.git/hooks` is shadowed and never runs:

```sh
install -m755 prepare-commit-msg "$(git rev-parse --git-path hooks)/prepare-commit-msg"
```

`git rev-parse --git-path hooks` resolves correctly with or without `core.hooksPath`.

## Use

```sh
git commit                  # editor opens pre-filled with an AI draft
SKIP_AI_COMMIT=1 git commit # bypass entirely
```

Set `GEMINI_API_KEY` first. On the warning paths — e.g. a missing tool, an unreadable or
fifo message file, an unparseable or oversized API response, an unwritable message directory,
a backend tool failure (mktemp/jq/mv), an unsafe or unset key — the hook prints a one-line
reason to stderr and exits 0 without modifying your message. On `SKIP_AI_COMMIT=1`, `-m`/merge/squash/amend, a message file that already has content, or an empty staged diff it exits 0 silently. Either way, the commit behaves exactly as if the hook weren't installed.

<!-- BEGIN GENERATED KNOBS -->

The draft is post-processed once: trailing dangling connector words (e.g. a response ending in
"and the") are dropped, and the body is re-wrapped to 82 columns while the subject line is left
as the model wrote it.

| Variable                  | Default                 | Meaning                                            |
| ------------------------- | ----------------------- | -------------------------------------------------- |
| `GEMINI_API_KEY`          | —                       | Required. Sent in the request header, never argv   |
| `GEMINI_MODEL`            | `gemini-3.5-flash-lite` | Model ID                                           |
| `GEMINI_MAX_INPUT_TOKENS` | `8000`                  | Input token budget; derives the diff cap           |
| `GEMINI_MAX_DIFF_CHARS`   | (derived: `18000`)      | Manual cap override; may only narrow the budget    |
| `GEMINI_TIMEOUT`          | `20`                    | Seconds before the request gives up                |
| `GEMINI_DETAIL_LEVEL`     | `minimal`               | Detail tier: `minimal` \| `standard` \| `detailed` |

Knob fallbacks: values that are non-numeric, zero-style (e.g. `00`), or oversized fall back to the
default (`>9`-digit token budget, `>15`-digit diff, `>2`-digit timeout). An invalid
`GEMINI_MODEL` id warns and falls back to `gemini-3.5-flash-lite`.

The diff cap is derived from the input token budget rather than fixed, so it tracks your plan
tier: `cap = GEMINI_MAX_INPUT_TOKENS * 3 - 6000`, floored at 2000 characters. The default 8000
tokens yields an 18000-character cap. **This is a heuristic, not exact token accounting:** the
`3` chars/token ratio and the `6000`-character overhead are conservative rules of thumb that
have never been measured against Gemini's tokenizer or a real per-minute quota. The formula
deliberately truncates early (code tokenizes denser than prose, and the cushion reserves room
for the prompt and model output) rather than risk a request the API rejects. Treat the default
as a safe starting point and tune `GEMINI_MAX_INPUT_TOKENS` empirically: **on a free tier,
lower it; on a paid tier, raise it.**
Setting `GEMINI_MAX_DIFF_CHARS` explicitly overrides the derived value but can only narrow it — a
larger value is clamped down, because the token budget is the hard ceiling. If the cap falls
mid-line, the raw slice is used and the truncation note says so; the note also names the token
budget that caused the cut. API responses over 10 MiB are refused by the transport.

<!-- END GENERATED KNOBS -->

### Endpoint overrides (test seams, not production settings)

`GEMINI_API_URL` replaces the Gemini endpoint used by the hook. **Warning:** the full staged
diff is sent to that URL and `GEMINI_API_KEY` is still attached in the `x-goog-api-key`
header. It exists so the local test suite can point the hook at a stub server. Do not set it
in a real commit environment and never point it at an endpoint you do not control. It is not
part of the generated knob table above; the public endpoint is
`https://generativelanguage.googleapis.com/v1beta/models/<model>:generateContent`.

Staged secret/credential material is excluded from the diff sent to the API, matched
at any depth (root and nested), case-insensitively. The generated deny-list is:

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

The exclude list deliberately errs on the safe side: a legitimate file whose name matches an
exclude pattern (e.g. `*secrets.*`) is kept out of the payload — that is intentional. `.git` history and
hook files are not part of the payload, and the API key is never exposed in `ps` output.
The list above is generated from [secret-excludes.registry](secret-excludes.registry); edit the
registry and run `make generate-excludes`, never the generated block.

## Development

The [Makefile](Makefile) is the single source of truth for the install and verification
commands. Run every local gate with:

```sh
make test                  # syntax, generated-block drift, version, suites, checksums
make generate-excludes     # regenerate the four deny-list copies from the registry
make generate-knobs        # regenerate knob docs from the hook constants
make check-installed-hook  # dogfooding: does the installed hook match checksums.txt?
make help                  # all targets (install, uninstall, checksums, ...)
```

After pushing a release tag, run `make check-release` (network): it fetches `checksums.txt`,
`install.sh` and `prepare-commit-msg` from `TAG`, verifies the published hashes, and performs
a throwaway `--dir` install in a scratch repo. [RELEASING.md](RELEASING.md) requires it; it is
deliberately outside `make test`, which stays offline.

From a checkout, `make install` runs the installer (global by default); pass
`make install ARGS="--dir PATH"` for a narrower scope. The plain `curl … | bash` command
above remains the way to install without a checkout.

Deps: `bash` (install/bootstrap) and **Bun 1.4+** (hook and installer runtime). The hook
is a single self-contained file: a POSIX sh preamble hands off to Bun, which runs the
bundled TypeScript. With no Bun on `PATH` it prints one warning and exits 0 rather than
blocking the commit. The API key goes in the request header, never in process arguments.

The installer bootstrap needs `curl`, `git`, `awk`, and `sha256sum` (or `shasum` on
BSD/macOS) for the piped install; a checkout uses the local TypeScript sources and only
needs `git`. `make test` runs `bun check`, `bun fmt --check`, the generators in check mode,
the version checker and its suite, a checksum diff, and the `bun test` suites. No CI and
no runtime npm dependencies (`@types/bun` is a dev-only type package). `make check-release`
needs network access and also uses `grep`, `mktemp` and `cmp`.

Release procedure (bumping the tag, checksums, and docs): [RELEASING.md](RELEASING.md). `TAG` in
`install.sh` is the single source of truth for the version; read it through
`bash install.sh --print-tag` rather than parsing the assignment.
Repo conventions for agents: [AGENTS.md](AGENTS.md).

## License

[MIT](LICENSE). © 2026 Abdulwahab
