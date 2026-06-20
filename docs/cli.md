# CLI usage

Build the project first:

```bash
corepack pnpm install
corepack pnpm run build
```

Examples below use `node dist/cli.mjs`. With a global install (`npm install -g jshook-cli`), use `jshook-cli` instead.

Common options work on every command: `--json` (force a compact JSON envelope), `--format json|pretty|ndjson`, `--profile search|workflow|full`, and `--session <name>`. Prefer `--json` for scripting. For complex arguments, prefer `--args-file <path>` over inline `--args` to avoid shell escaping.

## Output envelope

Each command prints one JSON envelope on stdout; diagnostic logs go to stderr, so parse stdout directly and do not merge `2>&1`.

- Success: `{"success":true,"command":"...","data":<result>,"meta":{"elapsedMs":N,"profile":"workflow"}}` — read `data`.
- Failure: `{"success":false,"error":{"code":"...","message":"...","details":...},"hint":"..."}` and a non-zero exit code — read `hint`.

## Tools protocol

Use the tools protocol for discovery and low-level invocation. Route output is CLI-native: inspect a schema with `describe`, then invoke with `call`; there is no separate activation command in CLI mode.

```bash
node dist/cli.mjs tools list --json
node dist/cli.mjs tools search "javascript deobfuscation" --top 10 --json
node dist/cli.mjs tools route "collect scripts from a page and detect obfuscation" --json
node dist/cli.mjs tools describe detect_obfuscation --json
node dist/cli.mjs tools call detect_obfuscation --args '{"code":"console.log(1)"}' --json
```

`tools list|search|route|describe|call` are also available as top-level aliases (e.g. `node dist/cli.mjs route "..."`).

## Profiles

`--profile` controls how many tools discovery surfaces: `search` (smallest), `workflow` (default), or `full` (everything, including heavy ADB, native, and syscall tools).

`list`, `search`, and `route` are scoped to the active profile, so full-tier tools stay hidden under the default profile. `describe` and `call` work for any tool regardless of profile — out-of-profile tools and their domains are loaded on demand, and `tools call` auto-activates a tool's domain when needed.

```bash
node dist/cli.mjs tools list --profile full --json
node dist/cli.mjs tools list --domain adb-bridge --profile full --json
node dist/cli.mjs tools describe adb_device_list --json  # full-tier tool, loaded on demand
```

## High-level workflows

Use a high-level command when one matches the task. `analyze` and `deobfuscate` are stateless and run without a daemon:

```bash
node dist/cli.mjs workflows list --json
node dist/cli.mjs analyze app.js --json
node dist/cli.mjs deobfuscate obfuscated.js --out clean.js --json
node dist/cli.mjs run js.analyze --args '{"input":"app.js"}' --json
```

The stateful workflows — `browser inspect`, `network capture`, `debugger snapshot`, `proxy capture`, and `reverse session` — require a daemon session (see below).

## Daemon sessions

Stateful tools need state across commands, so they run through a daemon session. Start the daemon, then pass the same `--session <name>` to every related command. Without a session, stateful workflows fail with `VALIDATION: Workflow requires daemon/session mode`.

```bash
node dist/cli.mjs daemon start --json
node dist/cli.mjs browser inspect https://example.com --session work --json
node dist/cli.mjs network capture https://example.com --session work --json
node dist/cli.mjs debugger snapshot https://example.com --session work --json
node dist/cli.mjs proxy capture --session work --json
node dist/cli.mjs reverse session --session work --action create --platform android --package-name com.example.app --json
node dist/cli.mjs tools call page_navigate --session work --args '{"url":"https://example.com"}' --json
node dist/cli.mjs daemon status --json
node dist/cli.mjs daemon stop --json
```

See [Daemon sessions](./daemon.md) for state, lifecycle, and per-workflow details.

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
