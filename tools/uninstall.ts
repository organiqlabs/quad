/** Run install.sh --uninstall, forwarding all arguments. */
import { resolve } from "node:path";
import { run } from "./shared-run";

const root = resolve(import.meta.dir, "..");
process.exit(
  run("bash", [`${root}/install.sh`, "--uninstall", ...process.argv.slice(2)], { cwd: root }),
);
