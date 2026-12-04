/** Differential parity: the frozen bash hook and the Bun rewrite on the same fixture. */
import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { HOOK, REFERENCE_HOOK, messageFile, scratchRepo, stage } from "../helpers/repo";
import { stubApi } from "../helpers/server";

const RESPONSE = {
  candidates: [
    {
      content: {
        parts: [
          {
            text: "feat: add a widget\n\nThis adds a widget that does something useful for users.",
          },
        ],
      },
    },
  ],
};

function referenceRun(repo: string, msg: string, bodyOut: string) {
  const bin = join(repo, "stubbin");
  mkdirSync(bin, { recursive: true });
  const curl = join(bin, "curl");
  writeFileSync(
    curl,
    `#!/usr/bin/env bash\nfor a in "$@"; do :; done\ncp "$3" "${bodyOut}" 2>/dev/null || true\ncat <<'JSON'\n${JSON.stringify(RESPONSE)}\nJSON\n`,
  );
  // The reference passes -d @file; capture whichever argument ends in body.json.
  writeFileSync(
    curl,
    `#!/usr/bin/env bash\nprev=""\nfor a in "$@"; do\n  case "$prev" in -d) cp "\${a#@}" "${bodyOut}" 2>/dev/null || true ;; esac\n  prev="$a"\ndone\ncat <<'JSON'\n${JSON.stringify(RESPONSE)}\nJSON\n`,
  );
  spawnSync("chmod", ["+x", curl]);
  const r = spawnSync(REFERENCE_HOOK, [msg], {
    cwd: repo,
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      GEMINI_API_KEY: "k",
      GIT_CONFIG_NOSYSTEM: "1",
    } as Record<string, string>,
    encoding: "utf8",
  });
  return { code: r.status ?? -1, stderr: r.stderr ?? "" };
}

describe("differential hook parity", () => {
  test("--print-knobs renders identically", () => {
    const old = spawnSync(REFERENCE_HOOK, ["--print-knobs"], { encoding: "utf8" });
    const neu = spawnSync(HOOK, ["--print-knobs"], { encoding: "utf8" });
    expect(neu.stdout).toBe(old.stdout);
    expect(neu.status).toBe(old.status);
  });

  test("success fixture produces identical message bytes and exit status", async () => {
    const oldRepo = scratchRepo("parity-old");
    const newRepo = scratchRepo("parity-new");
    const stub = stubApi(RESPONSE);
    try {
      for (const s of [oldRepo, newRepo]) {
        stage(s, "widget.ts", "export const widget = 1;\n");
      }
      const oldMsg = messageFile(oldRepo);
      const newMsg = messageFile(newRepo);
      const bodyOut = join(oldRepo.dir, "old-body.json");
      const old = referenceRun(oldRepo.dir, oldMsg, bodyOut);

      const neuProc = Bun.spawn([HOOK, newMsg], {
        cwd: newRepo.dir,
        env: { ...newRepo.env, GEMINI_API_KEY: "k", GEMINI_API_URL: stub.url } as Record<
          string,
          string
        >,
        stdout: "pipe",
        stderr: "pipe",
      });
      await neuProc.exited;

      expect(await neuProc.exited).toBe(old.code);
      expect(readFileSync(newMsg, "utf8")).toBe(readFileSync(oldMsg, "utf8"));
    } finally {
      stub.stop();
      oldRepo.cleanup();
      newRepo.cleanup();
    }
  });
});
