/**
 * Network release gate: verify the published TAG artifacts (checksums match the
 * files at the tag, install.sh/installer.ts report the tag, and a throwaway
 * --dir install places the published hook). Requires a pushed tag.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { publishedSum, sha256File } from "../src/installer/checksum";
import { run } from "./shared-run";

const root = resolve(import.meta.dir, "..");
const RAW_URL = "https://raw.githubusercontent.com/organiqlabs/quad";
const ARTIFACTS = ["checksums.txt", "install.sh", "prepare-commit-msg", "installer.ts"] as const;
const BUNDLES = ["prepare-commit-msg", "install.sh", "installer.ts"] as const;

/** Run capturing stdout; return {ok, stdout} with trailing newlines stripped. */
function capture(command: string, args: string[]): { ok: boolean; stdout: string } {
  const r = spawnSync(command, args, { encoding: "utf8" });
  return { ok: !r.error && r.status === 0, stdout: (r.stdout ?? "").replace(/\n+$/, "") };
}

function main(): number {
  const tagRun = capture("bash", [join(root, "install.sh"), "--print-tag"]);
  const tag = tagRun.stdout;
  if (!tagRun.ok || !/^v[0-9]+\.[0-9]+\.[0-9]+$/.test(tag)) {
    process.stderr.write(`check-release: unusable TAG ${tag}; expected vX.Y.Z\n`);
    return 1;
  }

  const tmp = mkdtempSync(join(tmpdir(), "quad-release-"));
  try {
    const base = `${RAW_URL}/${tag}`;
    for (const file of ARTIFACTS) {
      const code = run("curl", [
        "-fsSL",
        "--proto",
        "=https",
        "--tlsv1.2",
        "-o",
        join(tmp, file),
        `${base}/${file}`,
      ]);
      if (code !== 0) {
        process.stderr.write(`check-release: cannot fetch ${file} from ${tag}\n`);
        return 1;
      }
    }

    const sums = readFileSync(join(tmp, "checksums.txt"), "utf8");
    for (const file of BUNDLES) {
      if (!publishedSum(sums, file)) {
        process.stderr.write(
          `check-release: published checksums.txt at ${tag} has no entry for ${file}\n`,
        );
        process.stderr.write(
          "check-release: the Bun rewrite publishes installer.ts; publish it at the tag (bump TAG if needed) and regenerate checksums with `bun run checksums`\n",
        );
        return 1;
      }
    }
    for (const file of BUNDLES) {
      if (sha256File(join(tmp, file)) !== publishedSum(sums, file)) {
        process.stderr.write(
          `check-release: published checksums do not match the files at ${tag}\n`,
        );
        return 1;
      }
    }

    const pubTag = capture("bash", [join(tmp, "install.sh"), "--print-tag"]);
    if (pubTag.ok && pubTag.stdout !== tag) {
      process.stderr.write(
        `check-release: published install.sh reports TAG ${pubTag.stdout}, not ${tag}\n`,
      );
      return 1;
    }
    const jsTag = capture("bun", [join(tmp, "installer.ts"), "--print-tag"]);
    if (jsTag.ok && jsTag.stdout !== tag) {
      process.stderr.write(
        `check-release: published installer.ts reports TAG ${jsTag.stdout}, not ${tag}\n`,
      );
      return 1;
    }

    mkdirSync(join(tmp, "home"), { recursive: true });
    mkdirSync(join(tmp, "repo"), { recursive: true });
    if (run("git", ["-C", join(tmp, "repo"), "init", "-q"]) !== 0) {
      process.stderr.write(`check-release: could not init throwaway repo for ${tag}\n`);
      return 1;
    }
    const install = spawnSync("bash", [join(tmp, "install.sh"), "--dir", join(tmp, "repo")], {
      encoding: "utf8",
      env: {
        ...process.env,
        HOME: join(tmp, "home"),
        XDG_CONFIG_HOME: join(tmp, "home", ".config"),
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_GLOBAL: join(tmp, "gitconfig"),
      },
    });
    if (install.error || install.status !== 0) {
      writeFileSync(join(tmp, "install.log"), `${install.stdout ?? ""}${install.stderr ?? ""}`);
      process.stderr.write(readFileSync(join(tmp, "install.log"), "utf8"));
      process.stderr.write(`check-release: throwaway --dir install of ${tag} failed\n`);
      return 1;
    }
    const placed = readFileSync(join(tmp, "repo", ".git", "hooks", "prepare-commit-msg"));
    const published = readFileSync(join(tmp, "prepare-commit-msg"));
    if (!placed.equals(published)) {
      process.stderr.write(`check-release: throwaway install did not place the published hook\n`);
      return 1;
    }
    process.stdout.write(
      `check-release: ${tag} verified (published checksums and throwaway --dir install)\n`,
    );
    return 0;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

process.exit(main());
