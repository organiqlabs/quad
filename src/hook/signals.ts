/** Per-run cleanup context and the INT/TERM traps bound to it. */

import { unlinkSync } from "node:fs";

/**
 * One hook invocation's cleanup state: the path of the half-written draft
 * sibling that an interrupt must unlink. Owned by the caller, never module state.
 */
export type RunContext = { sibling: string };

export function newRunContext(): RunContext {
  return { sibling: "" };
}

/** Unlink the half-written draft sibling, if any; best effort. */
export function cleanup(ctx: RunContext): void {
  if (!ctx.sibling) return;
  try {
    unlinkSync(ctx.sibling);
  } catch {
    /* best effort */
  }
  ctx.sibling = "";
}

/** Install the INT/TERM traps bound to this run's context. Any abort exits with the conventional status. */
export function installSignalTraps(ctx: RunContext): void {
  process.on("SIGINT", () => {
    cleanup(ctx);
    process.exit(130);
  });
  process.on("SIGTERM", () => {
    cleanup(ctx);
    process.exit(143);
  });
}
