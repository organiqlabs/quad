/**
 * Assertion-inventory extractor: maps the frozen shell-suite case groups to the Bun
 * suites that now assert them. Used by `tests/parity/inventory.md`.
 */
export type InventoryEntry = { oldSuite: string; oldCase: string; newFile: string };

export const INVENTORY: readonly InventoryEntry[] = [
  {
    oldSuite: "prepare-commit-msg.test.sh",
    oldCase: "SKIP_AI_COMMIT bypass",
    newFile: "tests/hook.test.ts",
  },
  {
    oldSuite: "prepare-commit-msg.test.sh",
    oldCase: "message source / -m / merge / squash / amend",
    newFile: "tests/hook.test.ts",
  },
  {
    oldSuite: "prepare-commit-msg.test.sh",
    oldCase: "unreadable / directory / fifo message file",
    newFile: "tests/hook-message.test.ts",
  },
  {
    oldSuite: "prepare-commit-msg.test.sh",
    oldCase: "missing tool guards",
    newFile: "tests/hook.test.ts",
  },
  {
    oldSuite: "prepare-commit-msg.test.sh",
    oldCase: "knobs and --print-knobs",
    newFile: "tests/hook-knobs.test.ts",
  },
  {
    oldSuite: "prepare-commit-msg.test.sh",
    oldCase: "prompt per detail level",
    newFile: "tests/hook-request.test.ts",
  },
  {
    oldSuite: "prepare-commit-msg.test.sh",
    oldCase: "secret sentinels / excludes",
    newFile: "tests/sentinels.test.ts",
  },
  {
    oldSuite: "prepare-commit-msg.test.sh",
    oldCase: "diff cap / stat cap / truncation",
    newFile: "tests/hook-diff.test.ts",
  },
  {
    oldSuite: "prepare-commit-msg.test.sh",
    oldCase: "response fences / controls / noise",
    newFile: "tests/hook-request.test.ts",
  },
  {
    oldSuite: "prepare-commit-msg.test.sh",
    oldCase: "dangling words / body wrap / comment block",
    newFile: "tests/hook-message.test.ts",
  },
  {
    oldSuite: "prepare-commit-msg.test.sh",
    oldCase: "SIGINT / SIGTERM cleanup",
    newFile: "tests/hook-signals.test.ts",
  },
  {
    oldSuite: "install.test.sh",
    oldCase: "global / --dir / --all / --print-tag",
    newFile: "tests/installer.test.ts",
  },
  {
    oldSuite: "install.test.sh",
    oldCase: "ownership / foreign hook / --force",
    newFile: "tests/installer.test.ts",
  },
  {
    oldSuite: "install.test.sh",
    oldCase: "uninstall / managed hooksPath",
    newFile: "tests/installer.test.ts",
  },
  {
    oldSuite: "check-version.test.sh",
    oldCase: "scratch repo / broken reader",
    newFile: "tests/version.test.ts",
  },
];
