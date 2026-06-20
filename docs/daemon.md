# Daemon sessions

`jshook-cli daemon` provides local, daemon-backed sessions for tools that need state across CLI
commands. It is a CLI session state container, not a general protocol server; the CLI talks to a
local HTTP RPC endpoint on `127.0.0.1` using a per-process bearer token stored in the daemon state file.

## Commands

```bash
node dist/cli.mjs daemon start --json
node dist/cli.mjs daemon status --json
node dist/cli.mjs daemon session close work --json
node dist/cli.mjs daemon stop --json
```

Stateful workflows (`browser inspect`, `network capture`, `debugger snapshot`, `proxy capture`,
`reverse session`) require a session. Without `--session` they fail with
`VALIDATION: Workflow requires daemon/session mode`. Use `--session <name>` on tool commands to
route them through the daemon:

```bash
node dist/cli.mjs browser inspect https://example.com --session work --json
node dist/cli.mjs network capture https://example.com --session work --json
node dist/cli.mjs debugger snapshot https://example.com --session work --json
node dist/cli.mjs proxy capture --session work --json
node dist/cli.mjs reverse session --session work --action create --platform android --package-name com.example.app --json
node dist/cli.mjs tools call browser_launch --session work --args '{"headless":true}' --json
node dist/cli.mjs tools call page_navigate --session work --args '{"url":"https://example.com"}' --json
```

## State

By default the daemon stores state under `~/.jshook-cli/daemon`.

- `daemon.json` records pid, host, port, token, log path, and start time.
- `daemon.log` receives daemon stdout/stderr.
- `daemon.lock` serializes concurrent `daemon start` calls.

Override the directory with `JSHOOK_DAEMON_STATE_DIR` or `--state-dir`.

State writes are atomic: the daemon writes a temporary file and renames it into place. `daemon start`
also uses a lock file and removes stale state when the recorded process is unreachable.

## Sessions

Each named session owns a `LocalCoreRuntime` instance. Reusing the same `--session` name preserves
runtime state such as launched browsers, selected pages, activated tools, and enabled domains.
`daemon status --json` reports each session's active tool count, enabled domain count, active tool
names, enabled domain names, and runtime resource diagnostics for stateful resources that expose
sync status or lifecycle hooks. It also reports the configured `sessionTtlMs`, `maxSessions`, and
current `sessionCount`.

Session cleanup is controlled by:

- `JSHOOK_DAEMON_SESSION_TTL_MS`, default `1800000`.
- `JSHOOK_DAEMON_MAX_SESSIONS`, default `32`.

Expired sessions are closed during status/RPC handling and by a periodic sweep.

Use `jshook-cli daemon session close <name> --json` to release one named session without stopping the
daemon. Closing a missing session is safe and returns `closed:false`.

## Browser Smoke

The default test suite avoids launching a real browser. To run the opt-in cross-command browser
smoke locally:

```powershell
$env:JSHOOK_DAEMON_BROWSER_SMOKE = '1'
corepack pnpm exec vitest run --project pure tests/cli/daemon-session.test.ts
```

The smoke starts the daemon, calls `browser_launch` in a named session, then calls `page_navigate`
in the same session. The navigation only succeeds when the browser runtime survives across CLI
commands.

`jshook-cli network capture <url> --session <name> --json` uses the same daemon-held browser runtime,
enables network monitoring before navigation, then returns network status, captured requests, and
network stats.

`jshook-cli debugger snapshot <url> --session <name> --json` enables the daemon-held debugger around
navigation, then returns page status, scripts, paused state, breakpoint state, and blackbox rules.

`jshook-cli proxy capture [url-filter] --session <name> --json` starts or reuses a daemon-held
interception proxy, adds a catch-all pass-through rule, then returns proxy status and captured
requests. Tune it with `--port`, `--restart`, `--clear-before`, `--include-ca`, and `--stop-after`.

`jshook-cli reverse session --session <name> --json` drives a daemon-held reverse-engineering session.
`--action create|plan|list|status|run` selects the step; scope a target with `--platform`,
`--package-name`, `--apk-path`, or `--pid`.
