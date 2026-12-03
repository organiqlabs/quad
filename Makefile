# quad — single source of truth for the install and verification commands.
# Docs point here instead of repeating shell invocations; `make help` lists targets.
# There is no build or CI: these are the gates for contributors and releases (check-release needs network).

SHELL := /bin/bash

HOOK         := prepare-commit-msg
INSTALLER    := install.sh
CHECKSUMS    := checksums.txt
HOOK_TEST    := $(HOOK).test.sh
INSTALL_TEST := install.test.sh
VERSION_CHK  := check-version.sh
VERSION_TEST := check-version.test.sh
GENERATOR    := generate-excludes.sh
KNOBS_GEN    := generate-knobs.sh
REGISTRY     := secret-excludes.registry
RAW_URL := https://raw.githubusercontent.com/organiqlabs/quad
# shasum -a 256 is the macOS/BSD fallback; both emit "<hash>  <file>".
SHA256       := $(shell if command -v sha256sum >/dev/null 2>&1; then printf sha256sum; else printf 'shasum -a 256'; fi)

.PHONY: help check-syntax check-generated generate-excludes generate-knobs check-version check-version-test check-hook check-install check-checksums check-installed-hook check-release test checksums install uninstall

help:  ## list targets
	@printf 'quad targets (single source of truth for install/test):\n'
	@printf '  make test                  run every local gate\n'
	@printf '  make generate-excludes     regenerate deny-list copies from secret-excludes.registry\n'
	@printf '  make generate-knobs        regenerate knob docs from prepare-commit-msg constants\n'
	@printf '  make checksums             regenerate checksums.txt after a hook/installer edit\n'
	@printf '  make install [ARGS]        run install.sh (global by default)\n'
	@printf '  make uninstall [ARGS]      run install.sh --uninstall (e.g. ARGS="--dir PATH")\n'
	@printf '  make check-installed-hook  verify the installed hook matches checksums.txt\n'
	@printf '  make check-release         verify the published TAG (network; requires a pushed tag)\n'
	@printf '  make help                  this text\n'

check-syntax:  ## bash -n on all shell scripts
	bash -n $(HOOK)
	bash -n $(INSTALLER)
	bash -n $(HOOK_TEST)
	bash -n $(INSTALL_TEST)
	bash -n $(VERSION_CHK)
	bash -n $(VERSION_TEST)
	bash -n $(GENERATOR)
	bash -n $(KNOBS_GEN)

check-generated:  ## generated deny-list and knob blocks match their sources
	bash $(GENERATOR) --check
	bash $(KNOBS_GEN) --check

generate-excludes:  ## regenerate the four deny-list copies from the registry
	bash $(GENERATOR)

generate-knobs:  ## regenerate knob docs from the hook constants
	bash $(KNOBS_GEN)

check-version:  ## release-bearing vX.Y.Z references (install.sh, README.md) match TAG
	bash $(VERSION_CHK)

check-version-test:  ## checker suite (scratch git repos; no network)
	bash $(VERSION_TEST)

check-hook:  ## hook suite (stubs curl; no network)
	bash $(HOOK_TEST)

check-install:  ## installer suite (stubs curl; sandboxed HOME/gitconfig)
	bash $(INSTALL_TEST)

check-checksums:  ## published hashes match the working-tree hook and installer
	$(SHA256) $(HOOK) $(INSTALLER) | diff - $(CHECKSUMS)

# Dogfooding drift guard. Environment-dependent on purpose, so it stays out of
# `make test`: a fresh checkout with no installed hook must still have a reproducible
# suite. It compares the hooksPath-resolved copy against the *published* checksum,
# which is what install.sh verifies and what a fresh user would receive.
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


# Network release gate. install.test.sh serves files from this worktree, so passing it
# proves nothing about what was pushed. Fetch the release files from TAG, verify the
# published checksums, and do a throwaway --dir install in a scratch repo so install.sh's
# own checksum verification runs against the tag. Required after pushing a tag;
# deliberately outside `make test`, which stays offline.
check-release: ## verify published TAG artifacts (network; required before announcing)
	@set -eu; \
	tag="$$(bash $(INSTALLER) --print-tag)"; \
	if ! printf '%s\n' "$$tag" | grep -Eq '^v[0-9]+\.[0-9]+\.[0-9]+$$'; then \
	  printf 'check-release: unusable TAG %s; expected vX.Y.Z\n' "$$tag" >&2; exit 1; \
	fi; \
	if ! tmp="$$(mktemp -d)"; then printf 'check-release: mktemp -d failed\n' >&2; exit 1; fi; \
	trap 'rm -rf "$$tmp"' EXIT; \
	base="$(RAW_URL)/$$tag"; \
	for f in $(CHECKSUMS) $(INSTALLER) $(HOOK); do \
	  if ! curl -fsSL --proto '=https' --tlsv1.2 -o "$$tmp/$$f" "$$base/$$f"; then \
	    printf 'check-release: cannot fetch %s from %s\n' "$$f" "$$tag" >&2; exit 1; \
	  fi; \
	done; \
	for f in $(HOOK) $(INSTALLER); do \
	  if ! awk -v f="$$f" '$$2 == f { found = 1 } END { exit !found }' "$$tmp/$(CHECKSUMS)"; then \
	    printf 'check-release: published %s has no entry for %s\n' "$(CHECKSUMS)" "$$f" >&2; exit 1; \
	  fi; \
	done; \
	if ! ( cd "$$tmp" && $(SHA256) -c $(CHECKSUMS) >/dev/null ); then \
	  printf 'check-release: published checksums do not match the files at %s\n' "$$tag" >&2; exit 1; \
	fi; \
	if pub_tag="$$(bash "$$tmp/$(INSTALLER)" --print-tag 2>/dev/null)"; then \
	  if [ "$$pub_tag" != "$$tag" ]; then \
	    printf 'check-release: published %s reports TAG %s, not %s\n' "$(INSTALLER)" "$$pub_tag" "$$tag" >&2; exit 1; \
	  fi; \
	else \
	  printf 'check-release: note: published %s predates --print-tag; skipping tag-agreement check\n' "$(INSTALLER)"; \
	fi; \
	bash -n "$$tmp/$(INSTALLER)"; \
	bash -n "$$tmp/$(HOOK)"; \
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

# Generated blocks and checksums first: a stale block or checksum makes later
# cases fail with confusing "refusing to install"/stale-string symptoms instead
# of telling you to run `make generate-excludes` / `make checksums`.
test: check-syntax check-generated check-version check-version-test check-checksums check-hook check-install  ## run every local gate

checksums:  ## regenerate the published checksums
	$(SHA256) $(HOOK) $(INSTALLER) > $(CHECKSUMS)

install:  ## run the installer; pass ARGS="--dir PATH" etc. for narrower scopes
	bash $(INSTALLER) $(ARGS)

uninstall:  ## run the installer's uninstall path; pass ARGS="--dir PATH" etc.
	bash $(INSTALLER) --uninstall $(ARGS)
