# Roadmap

## Completed

- Phase 1: CLI tools protocol (`list`, `search`, `route`, `describe`, `call`).
- Phase 2: stateless workflows (`run`, `analyze`, `deobfuscate`).
- Phase 3 baseline: local daemon process management and named `--session` tool calls.
- Phase 0 cleanup: all generated domains now load from `src/core/domains/*`; `src/server/domains/*` files are compatibility shims.
- Initial `skills/jshook/SKILL.md` for agent usage.

## In progress

- Phase 3 hardening: richer stateful workflows, resource-specific cleanup, and deeper browser/debugger/network session coverage.
- Repository cleanup: keep only docs, scripts, and configs required by the CLI project.
