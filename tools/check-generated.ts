/** Gate: generated deny-list and knob blocks match their sources. */
import { resolve } from "node:path";
import { mustRunTool } from "./shared-run";

const root = resolve(import.meta.dir, "..");
mustRunTool(root, "generate-excludes.ts", ["--check"]);
mustRunTool(root, "generate-knobs.ts", ["--check"]);
