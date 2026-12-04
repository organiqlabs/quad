#!/bin/sh
":"; //; command -v bun >/dev/null 2>&1 || { printf 'quad: bun not found\n' >&2; exit 0; }; exec bun "$0" "$@"
/**
 * quad prepare-commit-msg hook. Never blocks a commit: every failure warns on stderr
 * and exits 0. SIGINT/SIGTERM clean up temporary files and exit 130/143.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

import { collectDiff } from "./diff";
import { DEFAULTS, printKnobs, resolveKnobs } from "./knobs";
import { buildPrompt, buildRequestBody } from "./prompt";
import { callApi, cleanResponse, formatErrorText, parseResponse } from "./response";
import { postprocess } from "./postprocess";
import {
  hasContent,
  isReadableRegularFile,
  isWritableDir,
  messageDir,
  readMessage,
  writeDraft,
} from "./message";
import { cleanup, installSignalTraps, setSibling, setTempDir } from "./signals";

const argv = process.argv.slice(2);
const messageFile = argv[0] ?? "";
const commitSource = argv[1] ?? "";
const env = process.env;

function warn(message: string): void {
  process.stderr.write(`quad: ${message}\n`);
}

async function run(): Promise<void> {
  if (argv[0] === "--print-knobs") {
    printKnobs((s) => process.stdout.write(s));
    return;
  }

  // --- Guards, in the reference order ---
  if (!messageFile) return;
  if (env.SKIP_AI_COMMIT === "1") return;
  if (["message", "merge", "squash", "commit"].includes(commitSource)) return;
  if (!isReadableRegularFile(messageFile)) {
    warn(
      `message file '${messageFile}' not readable (missing, not a regular file, or no permission); skipping`,
    );
    return;
  }

  // The TypeScript hook only shells out to git. The reference guarded nine tools;
  // the rest are no longer used and guarding them would be false (tracked in plan.md).
  if (spawnSync("git", ["--version"]).error) {
    warn("'git' not found; skipping");
    return;
  }

  let original: string;
  try {
    original = readMessage(messageFile);
  } catch {
    warn(`could not inspect message file '${messageFile}'; skipping`);
    return;
  }
  if (hasContent(original)) return;

  if (!isWritableDir(messageDir(messageFile))) {
    warn(`directory '${messageDir(messageFile)}' is not writable; skipping`);
    return;
  }

  const apiKey = env.GEMINI_API_KEY ?? "";
  if (!apiKey) {
    warn("GEMINI_API_KEY not set; skipping");
    return;
  }
  if (/["\\\r\n]/.test(apiKey)) {
    warn("GEMINI_API_KEY contains characters unsafe for curl config; skipping");
    return;
  }

  const { knobs, warnings } = resolveKnobs(env);
  for (const w of warnings) warn(w);

  let tempDir: string;
  try {
    tempDir = mkdtempSync(join(tmpdir(), "quad-hook-"));
  } catch {
    warn("mktemp -d failed; skipping");
    return;
  }
  setTempDir(tempDir);
  installSignalTraps();

  const ctx = collectDiff(knobs);
  if (!ctx) {
    cleanup();
    return;
  }

  const prompt = buildPrompt(knobs, ctx);
  const body = buildRequestBody(prompt);
  const result = await callApi({
    url: knobs.apiUrl,
    apiKey,
    body,
    timeout: knobs.timeout,
  });
  const parsed = parseResponse(result.ok ? result.text : "", result.ok ? "" : result.error);
  if (!parsed.msg) {
    const detail = formatErrorText(parsed.error);
    warn(`no message generated${detail ? `: ${detail}` : ""}`);
    cleanup();
    return;
  }

  const cleaned = cleanResponse(parsed.msg);
  if (!cleaned) {
    warn("response contained only formatting noise; skipping");
    cleanup();
    return;
  }

  const draft = postprocess(cleaned, DEFAULTS.BODY_WRAP_WIDTH);
  const written = writeDraft(messageFile, draft.rendered, original, setSibling);
  cleanup();
  if (!written.ok) warn("could not write message file; leaving it unchanged");
}

await run();
