/** Run install.sh, forwarding all arguments (global by default). */
import { resolve } from "node:path";
import { run } from "./shared-run";

const root = resolve(import.meta.dir, "..");
process.exit(run("bash", [`${root}/install.sh`, ...process.argv.slice(2)], { cwd: root }));
