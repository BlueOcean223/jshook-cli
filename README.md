# jshook-cli

`jshook-cli` exposes jshook's JavaScript analysis and security tooling through a normal CLI.

The goal is to support AI agents and humans that can run shell commands but do not support MCP.

## Current status

This repository is in active migration:

- Phase 1 tools protocol is available.
- Phase 2 stateless workflows are available.
- Baseline daemon/session mode is available for named `--session` tool calls.
- Some core internals still use transitional adapters around the original server modules.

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
node dist/cli.mjs tools describe detect_obfuscation --session work --json
node dist/cli.mjs daemon status --json
node dist/cli.mjs daemon stop --json
```

## Development checks

```bash
corepack pnpm run typecheck
corepack pnpm test
corepack pnpm run build
```

## License

This project is licensed under AGPL-3.0-only.
