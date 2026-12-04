/** Verify that install.sh's TAG is the single source of truth for the release version. */
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const TAG_RE = /^v[0-9]+\.[0-9]+\.[0-9]+$/;
const RELEASE_FILES = [
  "install.sh",
  "README.md",
  "src/installer/main.ts",
  "src/installer/checksum.ts",
];

const printed = spawnSync("bash", ["install.sh", "--print-tag"], {
  cwd: root,
  encoding: "utf8",
});
const tag = (printed.stdout ?? "").replace(/\n+$/, "");
if (printed.error || printed.status !== 0 || !TAG_RE.test(tag)) {
  process.stderr.write(
    `check-version: install.sh --print-tag did not return a vX.Y.Z tag${tag ? ` (got: ${tag})` : ""}\n`,
  );
  process.exit(1);
}

const grep = spawnSync(
  "git",
  ["grep", "-IhoE", "v[0-9]+\\.[0-9]+\\.[0-9]+", "--", ...RELEASE_FILES],
  { cwd: root, encoding: "utf8" },
);
if (grep.error || (grep.status !== 0 && grep.status !== 1)) {
  process.stderr.write(
    `check-version: could not scan tracked files; run this from a git clone (git grep exited ${grep.status})\n`,
  );
  process.exit(1);
}
const versions = [...new Set((grep.stdout ?? "").split("\n").filter(Boolean))].sort();
if (versions.length === 0) {
  process.stderr.write(
    `check-version: scan found no version references (expected TAG=${tag} from install.sh)\n`,
  );
  process.stderr.write("run this from a git clone with install.sh tracked; see RELEASING.md\n");
  process.exit(1);
}
if (versions.length === 1 && versions[0] === tag) {
  process.stdout.write(`check-version: all release references match TAG=${tag}\n`);
  process.exit(0);
}
process.stderr.write(
  `check-version: TAG=${tag} but these release-bearing files disagree:\n${versions.join("\n")}\n`,
);
process.stderr.write(`update ${RELEASE_FILES.join(" ")} to match; see RELEASING.md\n`);
process.exit(1);
