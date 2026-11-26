#!/usr/bin/env bash
# Regenerate the knob documentation blocks from the constants in prepare-commit-msg.
# Run via `make generate-knobs`; `make test` runs `make check-generated` (both
# generators in --check mode). Never hand-edit a generated block — the hook is the
# only source of truth for these values.
set -eu

ROOT="$(cd -- "$(dirname -- "$0")" && pwd)"
HOOK="$ROOT/prepare-commit-msg"
README="$ROOT/README.md"
AGENTS="$ROOT/AGENTS.md"

B_RD='<!-- BEGIN GENERATED KNOBS -->'
E_RD='<!-- END GENERATED KNOBS -->'
B_AG='<!-- BEGIN GENERATED KNOB CONTRACT -->'
E_AG='<!-- END GENERATED KNOB CONTRACT -->'

CHECK=0
case "${1:-}" in
  '') ;;
  --check) CHECK=1 ;;
  *) printf 'usage: %s [--check]\n' "$0" >&2; exit 2 ;;
esac

for f in "$HOOK" "$README" "$AGENTS"; do
  [ -f "$f" ] || { printf 'generate-knobs: missing %s\n' "$f" >&2; exit 1; }
done

# Extract one assignment, stripping quotes and any trailing comment/whitespace.
value() {  # <NAME> -> literal
  sed -n "s/^$1=\([^[:space:]#]*\).*/\1/p" "$HOOK" | head -1 | tr -d "\"'"
}

MODEL="$(value DEFAULT_MODEL)"
TOKENS="$(value DEFAULT_MAX_INPUT_TOKENS)"
TIMEOUT="$(value DEFAULT_TIMEOUT)"
BODY_WIDTH="$(value BODY_WRAP_WIDTH)"
SUBJECT_WIDTH="$(value SUBJECT_WRAP_WIDTH)"
CHARS="$(value CHARS_PER_TOKEN)"
OVERHEAD="$(value PROMPT_OVERHEAD_CHARS)"
FLOOR="$(sed -n 's/.*TOKEN_DERIVED_CHARS" -lt \([0-9][0-9]*\).*/\1/p' "$HOOK" | head -1)"
D_TOKENS="$(sed -n 's/.*validate_uint "\$MAX_INPUT_TOKENS" \([0-9][0-9]*\).*/\1/p' "$HOOK" | head -1)"
D_DIFF="$(sed -n 's/.*validate_uint "\$MAX_DIFF_CHARS" \([0-9][0-9]*\).*/\1/p' "$HOOK" | head -1)"
D_TIMEOUT="$(sed -n 's/.*validate_uint "\$TIMEOUT" \([0-9][0-9]*\).*/\1/p' "$HOOK" | head -1)"
STAT_BYTES="$(grep -oE 'tail -c [0-9]+' "$HOOK" | head -1 | awk '{print $3}')"
FILESIZE="$(grep -oE 'max-filesize [0-9]+' "$HOOK" | head -1 | awk '{print $2}')"

# Every sourced value must be present and numeric except MODEL. Fail closed: a
# regex that stops matching must never silently publish a stale doc block.
[ -n "$MODEL" ] || { printf 'generate-knobs: could not read DEFAULT_MODEL\n' >&2; exit 1; }
for n in TOKENS TIMEOUT BODY_WIDTH SUBJECT_WIDTH CHARS OVERHEAD FLOOR \
         D_TOKENS D_DIFF D_TIMEOUT STAT_BYTES FILESIZE; do
  v="$(eval "printf '%s' \"\$$n\"")"
  case "$v" in ''|*[!0-9]*) printf 'generate-knobs: bad %s: %s\n' "$n" "$v" >&2; exit 1 ;; esac
done

CAP=$((TOKENS * CHARS - OVERHEAD))
[ "$CAP" -lt "$FLOOR" ] && CAP="$FLOOR"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

subst() {
  sed \
    -e "s|{{MODEL}}|$MODEL|g" \
    -e "s|{{TOKENS}}|$TOKENS|g" \
    -e "s|{{TIMEOUT}}|$TIMEOUT|g" \
    -e "s|{{BODY_WIDTH}}|$BODY_WIDTH|g" \
    -e "s|{{SUBJECT_WIDTH}}|$SUBJECT_WIDTH|g" \
    -e "s|{{CHARS}}|$CHARS|g" \
    -e "s|{{OVERHEAD}}|$OVERHEAD|g" \
    -e "s|{{FLOOR}}|$FLOOR|g" \
    -e "s|{{CAP}}|$CAP|g" \
    -e "s|{{D_TOKENS}}|$D_TOKENS|g" \
    -e "s|{{D_DIFF}}|$D_DIFF|g" \
    -e "s|{{D_TIMEOUT}}|$D_TIMEOUT|g" \
    -e "s|{{STAT_BYTES}}|$STAT_BYTES|g" \
    -e "s|{{FILESIZE}}|$FILESIZE|g"
}

subst > "$TMP/readme" <<'TPL'
The draft is post-processed once: trailing dangling connector words (e.g. a response ending in
"and the") are dropped, and the body is re-wrapped to {{BODY_WIDTH}} columns while the subject line is left
as the model wrote it.

| Variable | Default | Meaning |
| --- | --- | --- |
| `GEMINI_API_KEY` | — | Required. Sent to curl via stdin config, never argv |
| `GEMINI_MODEL` | `{{MODEL}}` | Model ID |
| `GEMINI_MAX_INPUT_TOKENS` | `{{TOKENS}}` | Input token budget; derives the diff cap |
| `GEMINI_MAX_DIFF_CHARS` | (derived: `{{CAP}}`) | Manual cap override; may only narrow the budget |
| `GEMINI_TIMEOUT` | `{{TIMEOUT}}` | Seconds before curl gives up |
| `GEMINI_DETAIL_LEVEL` | `minimal` | Detail tier: `minimal` \| `standard` \| `detailed` |

Knob fallbacks: values that are non-numeric, zero-style (e.g. `00`), or oversized fall back to the
default (`>{{D_TOKENS}}`-digit token budget, `>{{D_DIFF}}`-digit diff, `>{{D_TIMEOUT}}`-digit timeout). An invalid
`GEMINI_MODEL` id warns and falls back to `{{MODEL}}`.

The diff cap is derived from the input token budget rather than fixed, so it tracks your plan
tier: `cap = GEMINI_MAX_INPUT_TOKENS * {{CHARS}} - {{OVERHEAD}}`, floored at {{FLOOR}} characters. The default {{TOKENS}}
tokens yields an {{CAP}}-character cap. **This is a heuristic, not exact token accounting:** the
`{{CHARS}}` chars/token ratio and the `{{OVERHEAD}}`-character overhead are conservative rules of thumb that
have never been measured against Gemini's tokenizer or a real per-minute quota. The formula
deliberately truncates early (code tokenizes denser than prose, and the cushion reserves room
for the prompt and model output) rather than risk a request the API rejects. Treat the default
as a safe starting point and tune `GEMINI_MAX_INPUT_TOKENS` empirically: **on a free tier,
lower it; on a paid tier, raise it.**
Setting `GEMINI_MAX_DIFF_CHARS` explicitly overrides the derived value but can only narrow it — a
larger value is clamped down, because the token budget is the hard ceiling. If the cap falls
mid-line, the raw slice is used and the truncation note says so; the note also names the token
budget that caused the cut. API responses over 10 MiB are refused by curl.
TPL

subst > "$TMP/agents" <<'TPL'
- Diff cap is derived from an **input-token budget**, not a blind constant:
  `cap_chars = GEMINI_MAX_INPUT_TOKENS * {{CHARS}} - {{OVERHEAD}}` (floored at {{FLOOR}}), because the diff has to fit
  the plan tier's input quota — a fixed 30000 chars can blow a free-tier per-minute budget and
  surface as a silent `no message generated`. `GEMINI_MAX_INPUT_TOKENS` default {{TOKENS}} (⇒ {{CAP}}-char
  cap); the {{CHARS}} chars/token ratio is deliberately conservative (code tokenizes denser than prose, so
  under-estimating truncates early rather than risking a rejected request). Raise it for a paid
  tier; the NOTE names the budget so a truncated payload is self-explaining. The `{{CHARS}}` chars/token
  ratio and `{{OVERHEAD}}`-char overhead are **unmeasured heuristics**, not tokenizer/quota measurements;
  keep describing them that way in docs and tune the budget empirically rather than claiming
  exact accounting.
  `GEMINI_MAX_DIFF_CHARS`, when set, is a manual override that may only **narrow**: a value above
  the derived cap is clamped down to it (the token budget is a hard ceiling), so a stale large
  value cannot silently push the request past the quota. Truncation itself is unchanged: cut at a
  line boundary, or a raw slice with different NOTE wording when no newline exists in the cut.
  `GEMINI_MODEL` default `{{MODEL}}` (validated against `A-Za-z0-9._-`; anything else
  warns and falls back); `GEMINI_TIMEOUT` default {{TIMEOUT}}s (over {{D_TIMEOUT}} digits ⇒ {{TIMEOUT}}).
  Env-var fallback rules (all zero-style values such as `00` count as zero, which
  also falls back): `GEMINI_MAX_INPUT_TOKENS` non-numeric, ≤0, or >{{D_TOKENS}} digits → {{TOKENS}};
  `GEMINI_MAX_DIFF_CHARS` non-numeric, ≤0, or >{{D_DIFF}} digits → the token-derived cap;
  `GEMINI_TIMEOUT` non-numeric, ≤0, or >{{D_TIMEOUT}} digits → {{TIMEOUT}}. `git diff` runs with `--no-ext-diff --no-textconv`
  so user config/textconv drivers can't alter or leak the payload; `--stat` is capped at
  {{STAT_BYTES}} bytes (byte-accurate `wc -c` precheck; a possibly partial first tail line is dropped on cut;
  a single >{{STAT_BYTES}}-byte stat line with no newline is kept as the raw {{STAT_BYTES}}-byte slice).
- Output: Conventional Commits is requested in the prompt; there is no configurable subject or
  body knob. After fence/control-char stripping, the response goes through one post-processing
  pipeline: `clean_dangling_words` drops trailing connector words from the last non-empty line,
  then `wrap_text` re-wraps the body to a fixed {{BODY_WIDTH}} columns (`BODY_WRAP_WIDTH`), reassembling it
  under the untouched subject. Prepends the draft above git's existing comment block (written
  via same-dir temp file + `mv`).
- `GEMINI_DETAIL_LEVEL` picks the detail tier sent in the prompt: `minimal` (default) | `standard`
  | `detailed` (case-insensitive); anything unrecognized warns and falls back to minimal. It does
  not alter the message text.
TPL

for f in "$TMP/readme" "$TMP/agents"; do
  [ -s "$f" ] || { printf 'generate-knobs: empty payload %s\n' "$f" >&2; exit 1; }
done

rewrite() {  # <file> <begin> <end> <payload> <label>
  local file="$1" b="$2" e="$3" payload="$4" label="$5"
  for marker in "$b" "$e"; do
    grep -Fqx -- "$marker" "$file" || {
      printf 'generate-knobs: marker not found in %s: %s\n' "$file" "$marker" >&2
      exit 1
    }
  done
  awk -v b="$b" -v e="$e" -v s="$payload" '
    $0 == b { print; while ((getline line < s) > 0) print line; close(s); inside=1; next }
    inside && $0 == e { print; inside=0; next }
    inside { next }
    { print }
  ' "$file" > "$TMP/out"
  [ -s "$TMP/out" ] || { printf 'generate-knobs: empty rewrite of %s\n' "$label" >&2; exit 1; }
  if [ "$CHECK" -eq 1 ]; then
    cmp -s "$TMP/out" "$file" || {
      printf 'generate-knobs: generated block is stale in %s (run make generate-knobs)\n' "$file" >&2
      exit 1
    }
  else
    cat "$TMP/out" > "$file"
  fi
}

rewrite "$README" "$B_RD" "$E_RD" "$TMP/readme" README
rewrite "$AGENTS" "$B_AG" "$E_AG" "$TMP/agents" AGENTS

if [ "$CHECK" -eq 1 ]; then
  printf 'generated knob blocks are current\n'
else
  printf 'regenerated knob blocks in README and AGENTS from %s\n' "$HOOK"
fi
