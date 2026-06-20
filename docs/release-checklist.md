# Release Checklist

Use this checklist for release preparation. Do not publish until every item is checked.

## Metadata

- Confirm `package.json` version is correct.
- Confirm `package.json` repository, bugs, and homepage fields point to the final public repository.
- Confirm `bin.jshook-cli` points to `dist/cli.mjs`.
- Confirm `files` includes the built runtime, corresponding source files, build scripts/config, docs, license, NOTICE, and skill instructions.
- Confirm generated artifacts, local references, coverage, tests, and scratch directories are not packed.
- Confirm `NOTICE` still credits the original `jshookmcp` project and author.

## Quality Gates

```bash
corepack pnpm run format:check
corepack pnpm run lint
corepack pnpm run lint:md
corepack pnpm run typecheck
corepack pnpm test
corepack pnpm run build
```

## CLI Smoke

```bash
node dist/cli.mjs --version
node dist/cli.mjs tools list --json
node dist/cli.mjs tools search "javascript deobfuscation" --top 10 --json
node dist/cli.mjs tools describe detect_obfuscation --json
node dist/cli.mjs tools route "javascript deobfuscation" --json
node dist/cli.mjs analyze README.md --json
```

## Pack Smoke

```bash
corepack pnpm pack --dry-run
corepack pnpm run smoke:pack
```

Then install the generated tarball in a temporary directory and run:

```bash
jshook-cli --version
jshook-cli tools list --json
jshook-cli tools search "javascript deobfuscation" --top 10 --json
jshook-cli tools describe detect_obfuscation --json
jshook-cli tools route "javascript deobfuscation" --json
jshook-cli analyze README.md --json
jshook-cli daemon start --json
jshook-cli daemon status --json
jshook-cli daemon session close pack-smoke-missing --json
jshook-cli daemon stop --json
```

## License And Source Availability

- Confirm `LICENSE` is the complete AGPL-3.0-only text.
- Confirm `package.json.license` is `AGPL-3.0-only`.
- Confirm the npm package includes corresponding source and build scripts/config for the bundled CLI.
- Confirm the release commit is tagged so users can retrieve the exact corresponding source from git.

## Optional Dependencies

- Basic install must support `jshook-cli --version`, `tools list/search/route/describe --json`, and static `analyze`.
- Basic install must also support daemon start/status/stop and idempotent named session close.
- Browser, native, ADB, proxy, vector search, and binary deobfuscation dependencies must remain lazy-loaded.
- Missing optional dependencies must produce structured errors with install hints. The automated pack
  smoke checks `browser_jsdom_parse` after `npm install --omit=optional` and expects
  `data.result.code=MISSING_OPTIONAL_DEPENDENCY`.
- `install:full` remains the local setup command for complete browser/native capability preparation.

## Platform Smoke

Run the CLI smoke on:

- Windows with supported Node.
- Linux with supported Node.
- macOS with supported Node.

## Publish And Rollback

- Run `npm publish --dry-run` before the real publish.
- Publish only from a clean git worktree and tagged commit.
- If publish fails before package availability, fix locally and retry with the same version.
- If a bad package is published, deprecate the version with a clear message and publish a fixed patch version.
