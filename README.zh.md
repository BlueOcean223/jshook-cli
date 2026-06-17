# jshook-cli

`jshook-cli` 的目标是把 jshook 的 JavaScript 分析和安全研究能力通过普通 CLI 暴露出来。

它面向两类使用者：

- 能执行 shell 命令的 AI Agent；
- 希望直接用命令行完成分析/反混淆任务的人类用户。

## 当前状态

当前状态：

- Phase 1 tools protocol 已可用；
- Phase 2 无状态 workflow 已可用；
- daemon/session 模式已可用于命名 `--session` 工具调用和有状态 workflow；
- `route` 输出已是 CLI-native：先 `describe`，再 `call`，不需要单独 activation 命令；
- legacy server protocol runtime 已删除；当前发布运行时只保留 CLI/core。

## 使用方式

先构建：

```bash
corepack pnpm install
corepack pnpm run build
```

工具协议命令：

```bash
node dist/cli.mjs tools list --json
node dist/cli.mjs tools search "javascript deobfuscation" --top 10 --json
node dist/cli.mjs tools route "collect scripts from a page and detect obfuscation" --json
node dist/cli.mjs tools describe detect_obfuscation --json
node dist/cli.mjs tools call detect_obfuscation --args '{"code":"console.log(1)"}' --json
node dist/cli.mjs tools describe adb_device_list --json  # full-tier 工具，按需加载
```

高层 workflow：

```bash
node dist/cli.mjs workflows list --json
node dist/cli.mjs analyze app.js --json
node dist/cli.mjs deobfuscate obfuscated.js --out clean.js --json
```

daemon session：

```bash
node dist/cli.mjs daemon start --json
node dist/cli.mjs browser inspect https://example.com --session work --json
node dist/cli.mjs tools describe detect_obfuscation --session work --json
node dist/cli.mjs daemon status --json
node dist/cli.mjs daemon stop --json
```

## 开发检查

```bash
corepack pnpm run lint
corepack pnpm run lint:md
corepack pnpm run typecheck
corepack pnpm test
corepack pnpm run build
```

发布准备流程见 [docs/release-checklist.md](docs/release-checklist.md)。

## License

本项目许可证为 AGPL-3.0-only。
