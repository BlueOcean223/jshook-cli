# jshook-cli

`jshook-cli` exposes jshook's JavaScript analysis and security tooling through a normal CLI.

The goal is to support AI agents and humans through ordinary shell commands.

## Current status

Current status:

- Phase 1 tools protocol is available.
- Phase 2 stateless workflows are available.
- Daemon/session mode is available for named `--session` tool calls and stateful workflows.
- CLI route output is CLI-native: use `describe`, then `call`; no separate activation command is needed.
- The legacy server protocol runtime has been removed; the shipped runtime is CLI/core only.

## Usage

Build first:

```bash
corepack pnpm install
corepack pnpm run build
```

Run CLI commands:

```bash
node dist/cli.mjs tools list --json
node dist/cli.mjs tools search "javascript deobfuscation" --top 10 --json
node dist/cli.mjs tools route "collect scripts from a page and detect obfuscation" --json
node dist/cli.mjs tools describe detect_obfuscation --json
node dist/cli.mjs tools call detect_obfuscation --args '{"code":"console.log(1)"}' --json
node dist/cli.mjs tools describe adb_device_list --json  # full-tier tool, loaded on demand
```

High-level workflows:

```bash
node dist/cli.mjs workflows list --json
node dist/cli.mjs analyze app.js --json
node dist/cli.mjs deobfuscate obfuscated.js --out clean.js --json
```

Daemon-backed sessions:

```bash
node dist/cli.mjs daemon start --json
node dist/cli.mjs browser inspect https://example.com --session work --json
node dist/cli.mjs tools describe detect_obfuscation --session work --json
node dist/cli.mjs daemon status --json
node dist/cli.mjs daemon stop --json
```

## Development checks

```bash
corepack pnpm run lint
corepack pnpm run lint:md
corepack pnpm run typecheck
corepack pnpm test
corepack pnpm run build
```

Release preparation is tracked in [docs/release-checklist.md](docs/release-checklist.md).

## License

This project is licensed under AGPL-3.0-only.
