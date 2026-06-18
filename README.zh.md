# jshook-cli

[English](./README.md) | 中文

CLI-first 的 JavaScript 分析与安全研究工具集。

`jshook-cli` 把 jshook 能力通过普通 shell 命令暴露给 AI Agent 和人类用户，适用于 JavaScript 逆向、反混淆、浏览器插桩、网络抓取与相关安全分析任务。

## 特性

- 面向 Agent 的工具协议：`tools list`、`tools search`、`tools route`、`tools describe`、`tools call`。
- 面向人的高层工作流：`analyze`、`deobfuscate`、`browser inspect`、`network capture`、`debugger snapshot`。
- JSON-first 输出：使用 `--json` 获取适合脚本处理的 stdout envelope。
- daemon-backed 命名 session：用于需要跨命令保留状态的 browser/debugger/network 工作流。
- browser、native、ADB、proxy、vector 等重型依赖保持 optional，并按需 lazy-load。

## 安装 / 构建

从 package 安装：

```bash
npm install -g jshook-cli
jshook --version
```

从源码构建：

```bash
corepack pnpm install
corepack pnpm run build
node dist/cli.mjs --version
```

下面示例使用 `jshook`。如果从源码运行，请替换为 `node dist/cli.mjs`。

## 快速开始

先发现、再调用工具：

```bash
jshook tools list --json
jshook tools search "javascript deobfuscation" --top 10 --json
jshook tools route "collect scripts from a page and detect obfuscation" --json
jshook tools describe detect_obfuscation --json
jshook tools call detect_obfuscation --args '{"code":"console.log(1)"}' --json
```

复杂参数建议使用 `--args-file <path>`，避免 shell 转义问题。

高层工作流：

```bash
jshook workflows list --json
jshook analyze app.js --json
jshook deobfuscate obfuscated.js --out clean.js --json
```

有状态 daemon session：

```bash
jshook daemon start --json
jshook browser inspect https://example.com --session work --json
jshook network capture https://example.com --session work --json
jshook debugger snapshot https://example.com --session work --json
jshook daemon status --json
jshook daemon session close work --json
jshook daemon stop --json
```

## 鸣谢

`jshook-cli` 是原 [`jshookmcp`](https://github.com/vmoranv/jshookmcp) 项目的 CLI-first 重构版，很多内置工具域和核心思路都来自原项目。感谢 [vmoranv](https://github.com/vmoranv) 创建并维护原项目。

## 文档

- [CLI 使用说明](docs/cli.md)
- [Daemon sessions](docs/daemon.md)
- [发布检查清单](docs/release-checklist.md)

## 开发检查

```bash
corepack pnpm run lint
corepack pnpm run lint:md
corepack pnpm run typecheck
corepack pnpm test
corepack pnpm run build
```

## 许可证

本项目许可证为 AGPL-3.0-only。本项目是 [`jshookmcp`](https://github.com/vmoranv/jshookmcp) 的 CLI-first 重构版；原项目同样使用 AGPL-3.0-only。归属说明与重构说明见 [NOTICE](NOTICE)。

发布包包含已构建 CLI，以及满足 AGPL source availability 所需的对应源码和构建脚本。
