/** Canonical knob constants and environment validation for the hook. */

export const DEFAULTS = {
  DEFAULT_MODEL: "gemini-3.5-flash-lite",
  DEFAULT_MAX_INPUT_TOKENS: 8000,
  DEFAULT_TIMEOUT: 20,
  CHARS_PER_TOKEN: 3,
  PROMPT_OVERHEAD_CHARS: 6000,
  MIN_DIFF_CHARS: 2000,
  BODY_WRAP_WIDTH: 82,
  SUBJECT_WRAP_WIDTH: 60,
  DETAIL_TEXT_MINIMAL: "Minimal:  Subject line + single paragraph of technical reasoning.",
  DETAIL_TEXT_STANDARD: "Standard: Multi-paragraph technical justification: problem and solution.",
  DETAIL_TEXT_DETAILED:
    "Detailed: Exhaustive docs: before/after state, logic flow, architectural implications.",
} as const;

export const MODEL_RE = /^[A-Za-z0-9._-]+$/;

/**
 * Numeric validation limits mirrored verbatim in the knob documentation
 * (tools/generate-knobs.ts). Change them here, never in the docs.
 */
export const LIMITS = {
  /** Digit ceiling for GEMINI_MAX_INPUT_TOKENS. */
  MAX_DIGITS_TOKENS: 9,
  /** Digit ceiling for GEMINI_MAX_DIFF_CHARS. */
  MAX_DIGITS_DIFF: 15,
  /** Digit ceiling for GEMINI_TIMEOUT. */
  MAX_DIGITS_TIMEOUT: 2,
  /** Byte cap applied to `git diff --stat` output. */
  STAT_CAP_BYTES: 4000,
} as const;

/** The stable, side-effect-free reader used by tooling and the test suite. */
export function printKnobs(write: (s: string) => void): void {
  for (const [name, value] of Object.entries(DEFAULTS)) {
    write(`${name}\t${value}\n`);
  }
}

/**
 * One representation of the fallback policy: non-numeric, over-long, or zero-style
 * values fall back. Leading zeros are parsed as decimal (the shell used `10#`).
 */
export function validateUint(
  value: string | undefined,
  maxDigits: number,
  fallback: number,
): number {
  if (!value || !/^[0-9]+$/.test(value) || value.length > maxDigits) return fallback;
  const n = Number.parseInt(value, 10);
  return n > 0 ? n : fallback;
}

export type DetailLevel = "minimal" | "standard" | "detailed";

export type Knobs = {
  model: string;
  apiUrl: string;
  maxDiffChars: number;
  maxInputTokens: number;
  timeout: number;
  detail: DetailLevel;
  detailText: string;
};

export type KnobResult = { knobs: Knobs; warnings: string[] };

/** Resolve all knobs from the environment, collecting warnings in order. */
export function resolveKnobs(env: NodeJS.ProcessEnv): KnobResult {
  const warnings: string[] = [];
  const d = DEFAULTS;

  const rawModel = env.GEMINI_MODEL || d.DEFAULT_MODEL;
  const modelValid = MODEL_RE.test(rawModel);
  const model = modelValid ? rawModel : d.DEFAULT_MODEL;

  const maxInputTokens = validateUint(
    env.GEMINI_MAX_INPUT_TOKENS,
    LIMITS.MAX_DIGITS_TOKENS,
    d.DEFAULT_MAX_INPUT_TOKENS,
  );
  const tokenDerived = Math.max(
    d.MIN_DIFF_CHARS,
    maxInputTokens * d.CHARS_PER_TOKEN - d.PROMPT_OVERHEAD_CHARS,
  );
  let maxDiffChars = tokenDerived;
  if (env.GEMINI_MAX_DIFF_CHARS) {
    maxDiffChars = validateUint(env.GEMINI_MAX_DIFF_CHARS, LIMITS.MAX_DIGITS_DIFF, tokenDerived);
  }
  // The token budget is a hard ceiling; an explicit override may only narrow.
  if (maxDiffChars > tokenDerived) maxDiffChars = tokenDerived;

  const timeout = validateUint(env.GEMINI_TIMEOUT, LIMITS.MAX_DIGITS_TIMEOUT, d.DEFAULT_TIMEOUT);

  const rawDetail = env.GEMINI_DETAIL_LEVEL ?? "minimal";
  let detail: DetailLevel = "minimal";
  let detailText: string = d.DETAIL_TEXT_MINIMAL;
  switch (rawDetail.toLowerCase()) {
    case "minimal":
      detail = "minimal";
      detailText = d.DETAIL_TEXT_MINIMAL;
      break;
    case "standard":
      detail = "standard";
      detailText = d.DETAIL_TEXT_STANDARD;
      break;
    case "detailed":
      detail = "detailed";
      detailText = d.DETAIL_TEXT_DETAILED;
      break;
    default:
      warnings.push(
        `GEMINI_DETAIL_LEVEL '${rawDetail}' is not one of minimal|standard|detailed; using minimal`,
      );
  }

  // The reference validates the detail level before the model; preserve warning order.
  if (!modelValid) {
    warnings.push(`GEMINI_MODEL '${rawModel}' is not a valid model id; using '${d.DEFAULT_MODEL}'`);
  }

  const baseUrl = "https://generativelanguage.googleapis.com/v1beta/models";
  // Test seam only, documented in README under "Endpoint overrides". A redirected URL
  // receives the full staged diff and the API key header; never set it in production.
  const apiUrl = env.GEMINI_API_URL ?? `${baseUrl}/${model}:generateContent`;

  return {
    knobs: { model, apiUrl, maxDiffChars, maxInputTokens, timeout, detail, detailText },
    warnings,
  };
}
