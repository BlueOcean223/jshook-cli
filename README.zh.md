# jshook-cli

[English](./README.md) | 中文

CLI-first 的 JavaScript 分析与安全研究工具集。

`jshook-cli` 把 jshook 能力通过普通 shell 命令暴露给 AI Agent 和人类用户，适用于 JavaScript 逆向、反混淆、浏览器插桩、网络抓取与相关安全分析任务。

## 特性

- 面向 Agent 的工具协议：`tools list`、`tools search`、`tools route`、`tools describe`、`tools call`。
- 面向人的高层工作流：`analyze`、`deobfuscate`、`browser inspect`、`network capture`、`debugger snapshot`、`proxy capture`、`reverse session`。
- JSON-first 输出：使用 `--json` 获取适合脚本处理的 stdout envelope。
- daemon-backed 命名 session：用于需要跨命令保留状态的 browser、network、debugger、proxy、reverse 工作流。
- 内置可移植的 Agent Skill（`skills/jshook/SKILL.md`），支持 skill 的 agent CLI（Claude Code、opencode、pi、Codex 等）都能加载。
- browser、native、ADB、proxy、vector 等重型依赖保持 optional，并按需 lazy-load。

## 安装 / 构建

从 package 安装：

```bash
npm install -g jshook-cli
jshook-cli --version
```

从源码构建：

```bash
corepack pnpm install
corepack pnpm run build
node dist/cli.mjs --version
```

下面示例使用 `jshook-cli`。如果从源码运行，请替换为 `node dist/cli.mjs`。

## 快速开始

先发现、再调用工具：

```bash
jshook-cli tools list --json
jshook-cli tools search "javascript deobfuscation" --top 10 --json
jshook-cli tools route "collect scripts from a page and detect obfuscation" --json
jshook-cli tools describe detect_obfuscation --json
jshook-cli tools call detect_obfuscation --args '{"code":"console.log(1)"}' --json
```

复杂参数建议使用 `--args-file <path>`，避免 shell 转义问题。

高层工作流：

```bash
jshook-cli workflows list --json
jshook-cli analyze app.js --json
jshook-cli deobfuscate obfuscated.js --out clean.js --json
```

有状态 daemon session（`browser`、`network`、`debugger`、`proxy`、`reverse` 工作流必须使用；传入相同 `--session` 以复用状态）：

```bash
jshook-cli daemon start --json
jshook-cli browser inspect https://example.com --session work --json
jshook-cli network capture https://example.com --session work --json
jshook-cli debugger snapshot https://example.com --session work --json
jshook-cli proxy capture --session work --json
jshook-cli reverse session --session work --action create --platform android --package-name com.example.app --json
jshook-cli daemon status --json
jshook-cli daemon session close work --json
jshook-cli daemon stop --json
```

## Agent skill

本包内置一个可移植的 [Agent Skill](skills/jshook/SKILL.md)——一个带 YAML frontmatter 的 `SKILL.md` 文件——告诉支持 skill 的 agent CLI（Claude Code、opencode、pi、Codex 等）何时、如何驱动 `jshook-cli`。把它放到你的 agent 发现 skill 的位置即可。

以 Claude Code 为例，全局安装后，用软链（推荐，随包更新自动同步）或拷贝把 skill 目录放进 `~/.claude/skills/`：

```bash
# 软链 skill 目录
mkdir -p ~/.claude/skills
ln -s "$(npm root -g)/jshook-cli/skills/jshook" ~/.claude/skills/jshook

# 或拷贝
mkdir -p ~/.claude/skills/jshook
cp "$(npm root -g)/jshook-cli/skills/jshook/SKILL.md" ~/.claude/skills/jshook/
```

只想在某个项目里启用时，放到该项目的 `.claude/skills/jshook/SKILL.md`。目录名（`jshook`）即命令名——Claude Code 会在请求匹配其 description 时自动触发，也可用 `/jshook` 直接调用（`/skills` 查看，`/doctor` 排查）。

其它 agent CLI 从各自的位置读取 skill，把同一个 `jshook/` 目录放到对应工具查找 skill 的地方即可（参见其文档）。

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
