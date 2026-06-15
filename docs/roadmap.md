# Roadmap

## Completed

- Phase 1: CLI tools protocol (`list`, `search`, `route`, `describe`, `call`).
- Phase 2: stateless workflows (`run`, `analyze`, `deobfuscate`).
- Phase 3 baseline: local daemon process management and named `--session` tool calls.
- Initial `skills/jshook/SKILL.md` for agent usage.

## In progress

- Phase 0 cleanup: replace transitional `src/core` adapters that still import `src/server` modules with protocol-neutral core modules. The first A/B-bucket domains (`analysis`, `coordination`, `encoding`, `graphql`, `protocol-analysis`, `sourcemap`, `streaming`, `transform`) now load from `src/core/domains/*`.
- Phase 3 hardening: richer stateful workflows, resource-specific cleanup, and deeper browser/debugger/network session coverage.
- Repository cleanup: keep only docs, scripts, and configs required by the CLI project.
