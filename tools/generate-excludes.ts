/**
 * Regenerate every copy of the staged-diff deny-list from secret-excludes.registry.
 * Run via `make generate-excludes`; `make check-generated` runs --check.
 * The registry is the only source of truth; generated blocks are never hand-edited.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseRegistry, toGitPathspec, type ExcludeEntry } from "../src/shared/registry";

const root = resolve(import.meta.dir, "..");
const regPath = join(root, "secret-excludes.registry");
const files = {
  hook: join(root, "src/hook/excludes.ts"),
  sentinels: join(root, "tests/sentinels.test.ts"),
  readme: join(root, "README.md"),
  agents: join(root, "AGENTS.md"),
};
const markers = {
  hook: ["// BEGIN GENERATED EXCLUDES", "// END GENERATED EXCLUDES"],
  sentinels: ["// BEGIN GENERATED SENTINELS", "// END GENERATED SENTINELS"],
  readme: ["<!-- BEGIN GENERATED DENY-LIST -->", "<!-- END GENERATED DENY-LIST -->"],
  agents: ["  <!-- BEGIN GENERATED DENY-LIST -->", "  <!-- END GENERATED DENY-LIST -->"],
} as const;

const check = process.argv[2] === "--check";
if (process.argv[2] && !check) {
  process.stderr.write("usage: generate-excludes.ts [--check]\n");
  process.exit(2);
}

const registry = parseRegistry(readFileSync(regPath, "utf8"));
if (!registry.entries.length || !registry.sentinels.length) {
  process.stderr.write("generate-excludes: registry sections are empty\n");
  process.exit(1);
}

function hookPayload(entries: ExcludeEntry[]): string {
  const lines = entries.map((e) => `  "${toGitPathspec(e.glob)}",`);
  return [
    "// BEGIN GENERATED EXCLUDES",
    "export const EXCLUDES: readonly string[] = [",
    ...lines,
    "] as const;",
    "// END GENERATED EXCLUDES",
  ].join("\n");
}

function sentinelPayload(registry: ReturnType<typeof parseRegistry>): string {
  const lines = registry.sentinels.map((s) => `  ["${s.path}", "${s.token}"],`);
  return [
    "// BEGIN GENERATED SENTINELS",
    "export const SENTINELS: readonly [string, string][] = [",
    ...lines,
    "] as const;",
    "// END GENERATED SENTINELS",
  ].join("\n");
}

function docPayload(entries: ExcludeEntry[], indent: string): string {
  const groups: { label: string; globs: string[] }[] = [];
  const byCategory = new Map<string, { label: string; globs: string[] }>();
  for (const entry of entries) {
    let group = byCategory.get(entry.category);
    if (!group) {
      group = { label: entry.label || entry.category, globs: [] };
      byCategory.set(entry.category, group);
      groups.push(group);
    }
    group.globs.push(`\`${entry.glob}\``);
  }
  return groups.map((g) => `${indent}- ${g.label}: ${g.globs.join(", ")}.`).join("\n");
}

const payloads: Record<keyof typeof files, string> = {
  hook: hookPayload(registry.entries),
  sentinels: sentinelPayload(registry),
  readme: docPayload(registry.entries, ""),
  agents: docPayload(registry.entries, "  "),
};

let failed = false;
for (const key of Object.keys(files) as (keyof typeof files)[]) {
  const path = files[key];
  const [begin, end] = markers[key];
  const text = readFileSync(path, "utf8");
  const start = text.indexOf(begin);
  const stop = text.indexOf(end, start + begin.length);
  if (start < 0 || stop < 0) {
    process.stderr.write(`generate-excludes: marker not found in ${path}: ${begin}\n`);
    process.exit(1);
  }
  // Hook and sentinel payloads include their own markers; doc payloads are bodies only,
  // so the surrounding markers come from the existing file.
  const out =
    key === "hook" || key === "sentinels"
      ? `${text.slice(0, start)}${payloads[key]}${text.slice(stop + end.length)}`
      : `${text.slice(0, start + begin.length)}\n\n${payloads[key]}\n\n${text.slice(stop)}`;
  if (check) {
    if (out !== text) {
      process.stderr.write(
        `generate-excludes: generated block is stale in ${path} (run make generate-excludes)\n`,
      );
      failed = true;
    }
  } else {
    writeFileSync(path, out);
  }
}
if (failed) process.exit(1);
process.stdout.write(
  check
    ? "generated deny-list blocks are current\n"
    : "regenerated deny-list in hook, tests, README and AGENTS\n",
);
