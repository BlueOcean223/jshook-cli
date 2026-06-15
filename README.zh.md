# jshook-cli

`jshook-cli` 的目标是把 jshook 的 JavaScript 分析和安全研究能力通过普通 CLI 暴露出来。

它面向两类使用者：

- 能执行 shell 命令但不支持 MCP 的 AI Agent；
- 希望直接用命令行完成分析/反混淆任务的人类用户。

## 当前状态

项目仍在迁移中：

- Phase 1 tools protocol 已可用；
- Phase 2 无状态 workflow 已可用；
- 基础 daemon/session 模式已可用于命名 `--session` 工具调用；
- 部分 core 内部仍通过 transitional adapter 复用原 server 模块。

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
node dist/cli.mjs tools describe detect_obfuscation --session work --json
node dist/cli.mjs daemon status --json
node dist/cli.mjs daemon stop --json
```

## 开发检查

```bash
corepack pnpm run typecheck
corepack pnpm test
corepack pnpm run build
```

## License

本项目许可证为 AGPL-3.0-only。
