# CLI usage

Build the project first:

```bash
corepack pnpm install
corepack pnpm run build
```

Use the tools protocol for discovery and low-level invocation. Route output is CLI-native: inspect a schema with `describe`, then invoke with `call`; there is no separate activation command in CLI mode.

```bash
node dist/cli.mjs tools list --json
node dist/cli.mjs tools search "javascript deobfuscation" --top 10 --json
node dist/cli.mjs tools route "collect scripts from a page and detect obfuscation" --json
node dist/cli.mjs tools describe detect_obfuscation --json
node dist/cli.mjs tools call detect_obfuscation --args '{"code":"console.log(1)"}' --json
node dist/cli.mjs tools describe adb_device_list --json  # full-tier tool, loaded on demand
```

Use high-level workflows when they match the task:

```bash
node dist/cli.mjs workflows list --json
node dist/cli.mjs analyze app.js --json
node dist/cli.mjs deobfuscate obfuscated.js --out clean.js --json
```

Use daemon-backed sessions when tools need state across commands:

```bash
node dist/cli.mjs daemon start --json
node dist/cli.mjs browser inspect https://example.com --session work --json
node dist/cli.mjs tools describe browser_launch --session work --json
node dist/cli.mjs tools call browser_launch --session work --args '{}' --json
node dist/cli.mjs daemon status --json
node dist/cli.mjs daemon stop --json
```

For complex arguments, prefer `--args-file` over inline `--args` to avoid shell escaping problems.

## Environment variables

A `.env` file is optional. The CLI auto-loads it when present, but this repo does not keep a `.env.example` because the default config is enough for the MVP.

Most usage should pass options on the command line. Environment variables are mainly for local runtime tuning, for example:

- `CHROME_PATH` / `BROWSER_EXECUTABLE_PATH` / `PUPPETEER_EXECUTABLE_PATH` for browser-backed tools.
- `PUPPETEER_HEADLESS=true` and `PUPPETEER_TIMEOUT=30000` for browser launch behavior.
- `ENABLE_CACHE=true`, `CACHE_DIR=.cache`, `CACHE_TTL=3600` for local cache experiments.
- `MAX_CONCURRENT_ANALYSIS` and `MAX_CODE_SIZE_MB` for static analysis limits.
- `JSHOOK_DAEMON_STATE_DIR` to override the daemon pid/port/token state directory.
- `JSHOOK_DAEMON_SESSION_TTL_MS` and `JSHOOK_DAEMON_MAX_SESSIONS` for session cleanup tuning.

Some legacy environment variable names are still accepted for artifact paths and plugin settings. Prefer CLI flags where available; these names should be normalized as the CLI configuration surface matures.
