/** Cleanup state shared by normal exit and the interrupt traps. */

import { rmSync, unlinkSync } from "node:fs";

export type Cleanup = { tempDir: string; sibling: string };

const state: Cleanup = { tempDir: "", sibling: "" };

export function cleanup(): void {
  if (state.tempDir) {
    try {
      rmSync(state.tempDir, { recursive: true, force: true });
    } catch {
      /* best effort */
    }
    state.tempDir = "";
  }
  if (state.sibling) {
    try {
      unlinkSync(state.sibling);
    } catch {
      /* best effort */
    }
    state.sibling = "";
  }
}

export function setTempDir(path: string): void {
  state.tempDir = path;
}

export function setSibling(path: string): void {
  state.sibling = path;
}

/** Install the INT/TERM traps. Any abort exits with the conventional status. */
export function installSignalTraps(): void {
  process.on("SIGINT", () => {
    cleanup();
    process.exit(130);
  });
  process.on("SIGTERM", () => {
    cleanup();
    process.exit(143);
  });
}
