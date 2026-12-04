#!/usr/bin/env bash
# quad installer bootstrap — resolves the release tag, hands off to the Bun installer.
# The tag is the single source of truth and --print-tag works without Bun, because the
# version checker and its suite consume that stable reader.
set -u

TAG="v1.0.2"
ORG_REPO="organiqlabs/quad"
RAW="https://raw.githubusercontent.com/${ORG_REPO}/${TAG}"

err() { printf 'quad-install: %s\n' "$*" >&2; }

# Stable reader: runs before any dependency check or config write.
for arg in "$@"; do
  case "$arg" in
    --print-tag) printf '%s\n' "$TAG"; exit 0 ;;
  esac
done

if ! command -v bun >/dev/null 2>&1; then
  err "bun not found; install Bun (https://bun.com) and retry"
  exit 1
fi

SELF_DIR="$(cd "$(dirname "$0")" && pwd)"
QUAD_TAG="$TAG"; export QUAD_TAG
QUAD_RAW="${QUAD_RAW_URL:-$RAW}"; export QUAD_RAW

# From a checkout, use the local sources. When piped, download the bundled installer
# from the same tag and verify it against the published checksums first.
if [ -f "$SELF_DIR/src/installer/main.ts" ]; then
  exec bun "$SELF_DIR/src/installer/main.ts" "$@"
fi

TMPD="$(mktemp -d)" || { err 'mktemp -d failed'; exit 1; }
trap 'rm -rf "$TMPD"' EXIT
curl -fsSL --proto '=https' --tlsv1.2 -o "$TMPD/checksums.txt" "$QUAD_RAW/checksums.txt" \
  || { err "could not fetch checksums.txt from the tag"; exit 1; }
curl -fsSL --proto '=https' --tlsv1.2 -o "$TMPD/installer.ts" "$QUAD_RAW/installer.ts" \
  || { err "download of $QUAD_RAW/installer.ts failed"; exit 1; }
want="$(awk '$2 == "installer.ts" { print $1; exit }' "$TMPD/checksums.txt")"
[ -n "$want" ] || { err 'could not find installer.ts in checksums.txt; refusing to run unverified code'; exit 1; }
if command -v sha256sum >/dev/null 2>&1; then
  have="$(sha256sum "$TMPD/installer.ts" | awk '{ print $1 }')"
else
  have="$(shasum -a 256 "$TMPD/installer.ts" | awk '{ print $1 }')"
fi
[ "$want" = "$have" ] || { err "checksum mismatch for installer.ts (want $want, got $have); refusing to run"; exit 1; }
exec bun "$TMPD/installer.ts" "$@"
