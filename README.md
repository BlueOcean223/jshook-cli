# jshook-cli

English | [中文](./README.zh.md)

CLI-first JavaScript analysis and security research toolkit.

`jshook-cli` exposes jshook capabilities through ordinary shell commands for AI agents and human users. It is useful for JavaScript reverse engineering, deobfuscation, browser instrumentation, network capture, and related security analysis tasks.

## Highlights

- Agent-friendly tool protocol: `tools list`, `tools search`, `tools route`, `tools describe`, `tools call`.
- Human-friendly workflows: `analyze`, `deobfuscate`, `browser inspect`, `network capture`, `debugger snapshot`, `proxy capture`, `reverse session`.
- JSON-first output: use `--json` for scriptable stdout envelopes.
- Daemon-backed named sessions for stateful browser, network, debugger, proxy, and reverse workflows.
- Ships a portable Agent Skill (`skills/jshook/SKILL.md`) that skill-aware agent CLIs (Claude Code, opencode, pi, Codex, …) can load.
- Heavy browser, native, ADB, proxy, and vector dependencies are optional and lazy-loaded.

## Install / build

From a package install:

```bash
npm install -g jshook-cli
jshook --version
```

From source:

```bash
corepack pnpm install
corepack pnpm run build
node dist/cli.mjs --version
```

Examples below use `jshook`. When running from source, replace it with `node dist/cli.mjs`.

## Quick start

Discovery-first tool usage:

```bash
jshook tools list --json
jshook tools search "javascript deobfuscation" --top 10 --json
jshook tools route "collect scripts from a page and detect obfuscation" --json
jshook tools describe detect_obfuscation --json
jshook tools call detect_obfuscation --args '{"code":"console.log(1)"}' --json
```

For complex arguments, prefer `--args-file <path>` to avoid shell escaping issues.

High-level workflows:

```bash
jshook workflows list --json
jshook analyze app.js --json
jshook deobfuscate obfuscated.js --out clean.js --json
```

Stateful daemon sessions (required for `browser`, `network`, `debugger`, `proxy`, and `reverse` workflows — pass the same `--session` to reuse state):

```bash
jshook daemon start --json
jshook browser inspect https://example.com --session work --json
jshook network capture https://example.com --session work --json
jshook debugger snapshot https://example.com --session work --json
jshook proxy capture --session work --json
jshook reverse session --session work --action create --platform android --package-name com.example.app --json
jshook daemon status --json
jshook daemon session close work --json
jshook daemon stop --json
```

## Agent skill

This package ships a portable [Agent Skill](skills/jshook/SKILL.md) — a `SKILL.md` file with YAML frontmatter — that teaches skill-aware agent CLIs (Claude Code, opencode, pi, Codex, …) when and how to drive `jshook`. Install it wherever your agent discovers skills.

For Claude Code, after a global install, symlink (recommended — stays in sync with package updates) or copy the skill directory into `~/.claude/skills/`:

```bash
# Symlink the skill directory
mkdir -p ~/.claude/skills
ln -s "$(npm root -g)/jshook-cli/skills/jshook" ~/.claude/skills/jshook

# Or copy it
mkdir -p ~/.claude/skills/jshook
cp "$(npm root -g)/jshook-cli/skills/jshook/SKILL.md" ~/.claude/skills/jshook/
```

To enable it for one project only, place it at that project's `.claude/skills/jshook/SKILL.md` instead. The directory name (`jshook`) becomes the command name — Claude Code triggers the skill automatically when your request matches its description, and you can invoke it directly with `/jshook` (`/skills` lists it, `/doctor` debugs).

Other agent CLIs read skills from their own locations; drop the same `jshook/` directory wherever that tool looks for skills (see its documentation).

## Acknowledgements

`jshook-cli` is a CLI-first refactor of the original [`jshookmcp`](https://github.com/vmoranv/jshookmcp) project. Many built-in tool domains and core ideas come from that work. Thanks to [vmoranv](https://github.com/vmoranv) for creating and maintaining the original project.

## Documentation

- [CLI usage](docs/cli.md)
- [Daemon sessions](docs/daemon.md)
- [Release checklist](docs/release-checklist.md)

## Development checks

```bash
corepack pnpm run lint
corepack pnpm run lint:md
corepack pnpm run typecheck
corepack pnpm test
corepack pnpm run build
```

## License

This project is licensed under AGPL-3.0-only. It is a CLI-first refactor of [`jshookmcp`](https://github.com/vmoranv/jshookmcp), which is also AGPL-3.0-only; see [NOTICE](NOTICE) for attribution and refactor notes.

Release packages include the built CLI plus corresponding source files and build scripts needed for AGPL source availability.
