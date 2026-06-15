# Roadmap

## Completed

- Phase 1: CLI tools protocol (`list`, `search`, `route`, `describe`, `call`).
- Phase 2: stateless workflows (`run`, `analyze`, `deobfuscate`).
- Phase 3 baseline: local daemon process management and named `--session` tool calls.
- Initial `skills/jshook/SKILL.md` for agent usage.

## In progress

- Phase 0 cleanup: replace transitional `src/core` adapters that still import `src/server` modules with protocol-neutral core modules. The migrated domains (`adb-bridge`, `analysis`, `binary-instrument`, `boringssl-inspector`, `browser`, `canvas`, `coordination`, `cross-domain`, `dart-inspector`, `debugger`, `encoding`, `extension-registry`, `graphql`, `instrumentation`, `maintenance`, `memory`, `mojo-ipc`, `native-emulator`, `network`, `platform`, `process`, `protocol-analysis`, `proxy`, `sourcemap`, `streaming`, `syscall-hook`, `trace`, `transform`, `v8-inspector`, `wasm`) now load from `src/core/domains/*`.
- Phase 3 hardening: richer stateful workflows, resource-specific cleanup, and deeper browser/debugger/network session coverage.
- Repository cleanup: keep only docs, scripts, and configs required by the CLI project.
