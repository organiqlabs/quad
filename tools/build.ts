/** Rebuild both published bundles from TypeScript sources. */
import { resolve } from "node:path";
import { mustRunTool } from "./shared-run";

const root = resolve(import.meta.dir, "..");
mustRunTool(root, "build-hook.ts");
mustRunTool(root, "build-installer.ts");
