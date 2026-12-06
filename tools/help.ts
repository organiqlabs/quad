/** Print the gate/install entry points (package.json scripts delegating to tools/*.ts). */
process.stdout.write(`quad commands (package.json scripts are the single source of truth):

  bun run test                    run every local gate
  bun run build                   rebuild hook and installer bundles
  bun run generate-excludes       regenerate deny-list copies from secret-excludes.registry
  bun run generate-knobs          regenerate knob docs from hook constants
  bun run checksums               regenerate checksums.txt after an artifact edit
  bun run check-bundles           verify published bundles match a fresh rebuild from src/
  bun run install [-- args]       run install.sh (global by default)
  bun run uninstall [-- args]     run install.sh --uninstall (e.g. -- --dir PATH)
  bun run check-installed-hook    verify the installed hook matches checksums.txt
  bun run check-release           verify the published TAG (network; requires a pushed tag)
  bun run help                    this text

Individual gates: check-syntax, check-generated, generate-excludes, generate-knobs,
check-version, check-version-test, check-hook, check-install, check-parity,
check-checksums, check-bundles, check-installed-hook, check-release.
`);
