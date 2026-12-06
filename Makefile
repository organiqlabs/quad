# quad — single source of truth for the install and verification commands.
# Bun runs the TypeScript implementation, generators, checker, and test suites.
# There is no CI: these are the gates for contributors and releases (check-release needs network).

SHELL := /bin/bash

HOOK         := prepare-commit-msg
INSTALLER    := install.sh
INSTALLER_TS := installer.ts
CHECKSUMS    := checksums.txt
VERSION_CHK  := tools/check-version.ts
GENERATOR    := tools/generate-excludes.ts
KNOBS_GEN    := tools/generate-knobs.ts
REGISTRY     := secret-excludes.registry
RAW_URL := https://raw.githubusercontent.com/organiqlabs/quad
SHA256       := $(shell if command -v sha256sum >/dev/null 2>&1; then printf sha256sum; else printf 'shasum -a 256'; fi)

.PHONY: help build check-syntax check-generated generate-excludes generate-knobs check-version check-version-test check-hook check-install check-parity check-checksums check-bundles check-installed-hook check-release test checksums install uninstall

help:  ## list targets
	@printf 'quad targets (single source of truth for install/test):\n'
	@printf '  make test                  run every local gate\n'
	@printf '  make build                 rebuild hook and installer bundles\n'
	@printf '  make generate-excludes     regenerate deny-list copies from secret-excludes.registry\n'
	@printf '  make generate-knobs        regenerate knob docs from hook constants\n'
	@printf '  make checksums             regenerate checksums.txt after an artifact edit\n'
	@printf '  make check-bundles         verify published bundles match a fresh rebuild from src/\n'
	@printf '  make install [ARGS]        run install.sh (global by default)\n'
	@printf '  make uninstall [ARGS]      run install.sh --uninstall (e.g. ARGS="--dir PATH")\n'
	@printf '  make check-installed-hook  verify the installed hook matches checksums.txt\n'
	@printf '  make check-release         verify the published TAG (network; requires a pushed tag)\n'
	@printf '  make help                  this text\n'

build:  ## rebuild the published artifacts from TypeScript sources
	bun run tools/build-hook.ts
	bun run tools/build-installer.ts

check-syntax:  ## type-check TypeScript, check formatting, shell-check the bootstrap
	bun check
	bun fmt --check src tools tests
	bash -n $(INSTALLER)

check-generated:  ## generated deny-list and knob blocks match their sources
	bun run $(GENERATOR) --check
	bun run $(KNOBS_GEN) --check

generate-excludes:  ## regenerate the four deny-list copies from the registry
	bun run $(GENERATOR)

generate-knobs:  ## regenerate knob docs from the hook constants
	bun run $(KNOBS_GEN)

check-version:  ## release-bearing vX.Y.Z references match TAG
	bun run $(VERSION_CHK)

check-version-test:  ## checker suite (scratch git repos; no network)
	bun test tests/version.test.ts

check-hook:  ## hook suite (local stub server; no network)
	bun test tests/hook.test.ts tests/hook-knobs.test.ts tests/hook-diff.test.ts tests/hook-request.test.ts tests/hook-message.test.ts tests/hook-signals.test.ts

check-install:  ## installer suite (sandboxed HOME/gitconfig; no network)
	bun test tests/installer.test.ts

check-parity:  ## differential and security suites (no network)
	bun test tests/parity

check-checksums:  ## published hashes match the working-tree artifacts
	$(SHA256) $(HOOK) $(INSTALLER) $(INSTALLER_TS) | diff - $(CHECKSUMS)

check-bundles:  ## published bundles byte-match a fresh rebuild from src/ (scratch copy)
	@set -eu; \
	tmp="$$(mktemp -d)"; \
	trap 'rm -rf "$$tmp"' EXIT; \
	cp -R src tools "$$tmp/"; \
	( cd "$$tmp" && bun run tools/build-hook.ts >/dev/null && bun run tools/build-installer.ts >/dev/null ); \
	for f in $(HOOK) $(INSTALLER_TS); do \
	  if ! cmp -s "$$f" "$$tmp/$$f"; then \
	    printf 'check-bundles: %s is stale relative to src/; run `make build` then `make checksums`\n' "$$f" >&2; exit 1; \
	  fi; \
	done; \
	printf 'check-bundles: published bundles match a fresh rebuild\n'

INSTALLED_HOOK := $(shell git rev-parse --git-path hooks)/prepare-commit-msg
check-installed-hook:  ## installed hook matches the published checksum
	@[ -f "$(INSTALLED_HOOK)" ] || { printf 'check-installed-hook: no hook at %s\n' "$(INSTALLED_HOOK)" >&2; exit 1; }
	@want="$$(awk '$$2 == "$(HOOK)" { print $$1 }' $(CHECKSUMS))"; \
	got="$$($(SHA256) "$(INSTALLED_HOOK)" | awk '{ print $$1 }')"; \
	if [ "$$want" = "$$got" ]; then \
	  printf 'check-installed-hook: installed hook matches published checksum\n'; \
	else \
	  printf 'check-installed-hook: STALE installed hook (want %s, got %s)\n' "$$want" "$$got" >&2; \
	  exit 1; \
	fi

check-release: ## verify published TAG artifacts (network; required before announcing)
	@set -eu; \
	tag="$$(bash $(INSTALLER) --print-tag)"; \
	if ! printf '%s\n' "$$tag" | grep -Eq '^v[0-9]+\.[0-9]+\.[0-9]+$$'; then \
	  printf 'check-release: unusable TAG %s; expected vX.Y.Z\n' "$$tag" >&2; exit 1; \
	fi; \
	tmp="$$(mktemp -d)"; \
	trap 'rm -rf "$$tmp"' EXIT; \
	base="$(RAW_URL)/$$tag"; \
	for f in $(CHECKSUMS) $(INSTALLER) $(HOOK) $(INSTALLER_TS); do \
	  if ! curl -fsSL --proto '=https' --tlsv1.2 -o "$$tmp/$$f" "$$base/$$f"; then \
	    printf 'check-release: cannot fetch %s from %s\n' "$$f" "$$tag" >&2; exit 1; \
	  fi; \
	done; \
	for f in $(HOOK) $(INSTALLER) $(INSTALLER_TS); do \
	  if ! awk -v f="$$f" '$$2 == f { found = 1 } END { exit !found }' "$$tmp/$(CHECKSUMS)"; then \
	    printf 'check-release: published %s at %s has no entry for %s\n' "$(CHECKSUMS)" "$$tag" "$$f" >&2; \
	    printf 'check-release: the Bun rewrite publishes installer.ts; publish it at the tag (bump TAG if needed) and regenerate checksums with `make checksums`\n' >&2; \
	    exit 1; \
	  fi; \
	done; \
	if ! ( cd "$$tmp" && $(SHA256) -c $(CHECKSUMS) >/dev/null ); then \
	  printf 'check-release: published checksums do not match the files at %s\n' "$$tag" >&2; exit 1; \
	fi; \
	if pub_tag="$$(bash "$$tmp/$(INSTALLER)" --print-tag 2>/dev/null)"; then \
	  if [ "$$pub_tag" != "$$tag" ]; then \
	    printf 'check-release: published %s reports TAG %s, not %s\n' "$(INSTALLER)" "$$pub_tag" "$$tag" >&2; exit 1; \
	  fi; \
	fi; \
	if js_tag="$$(bun "$$tmp/$(INSTALLER_TS)" --print-tag 2>/dev/null)"; then \
	  if [ "$$js_tag" != "$$tag" ]; then \
	    printf 'check-release: published %s reports TAG %s, not %s\n' "$(INSTALLER_TS)" "$$js_tag" "$$tag" >&2; exit 1; \
	  fi; \
	fi; \
	mkdir -p "$$tmp/home" "$$tmp/repo"; \
	git -C "$$tmp/repo" init -q; \
	if ! HOME="$$tmp/home" XDG_CONFIG_HOME="$$tmp/home/.config" GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL="$$tmp/gitconfig" \
	  bash "$$tmp/$(INSTALLER)" --dir "$$tmp/repo" >"$$tmp/install.log" 2>&1; then \
	  cat "$$tmp/install.log" >&2; \
	  printf 'check-release: throwaway --dir install of %s failed\n' "$$tag" >&2; exit 1; \
	fi; \
	if ! cmp -s "$$tmp/$(HOOK)" "$$tmp/repo/.git/hooks/$(HOOK)"; then \
	  printf 'check-release: throwaway install did not place the published hook\n' >&2; exit 1; \
	fi; \
	printf 'check-release: %s verified (published checksums and throwaway --dir install)\n' "$$tag"

test: check-syntax check-generated check-version check-version-test check-checksums check-bundles check-hook check-install check-parity  ## run every local gate

checksums:  ## regenerate the published checksums
	$(SHA256) $(HOOK) $(INSTALLER) $(INSTALLER_TS) > $(CHECKSUMS)

install:  ## run the installer; pass ARGS="--dir PATH" etc. for narrower scopes
	bash $(INSTALLER) $(ARGS)

uninstall:  ## run the installer's uninstall path; pass ARGS="--dir PATH" etc.
	bash $(INSTALLER) --uninstall $(ARGS)
