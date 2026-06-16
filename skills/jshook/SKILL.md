# jshook skill

Use `jshook` for JavaScript security analysis, browser instrumentation, deobfuscation, network capture, hook generation, WASM/native inspection, Android reverse engineering, and related tasks.

Always prefer JSON output: add `--json` to every command.

## When to use jshook

- JavaScript security analysis or reverse engineering
- Code deobfuscation or protection analysis
- Browser instrumentation or web scraping with JS interception
- Network traffic capture and analysis
- Android APK / native binary reverse engineering
- WASM inspection
- Hook/patch generation for JS runtimes

## When NOT to use jshook

- General JavaScript development such as linting, formatting, or bundling
- Simple HTTP requests; use curl/fetch instead
- Static file serving

## Discovery-first protocol

If you do not know the exact command or tool:

1. Route the task. The route result contains CLI commands for `describe` and `call`; do not use MCP-style activation commands.

   ```bash
   jshook tools route "<task>" --json
   ```

2. If routing is insufficient, search with distilled keywords:

   ```bash
   jshook tools search "<2-5 keywords>" --top 10 --json
   ```

3. To see all available tools, or filter by domain:

   ```bash
   jshook tools list --json
   jshook tools list --domain browser --json
   ```

4. Before calling a tool, inspect its schema:

   ```bash
   jshook tools describe <tool> --json
   ```

5. Execute the tool. Prefer `--args-file` for complex arguments:

   ```bash
   jshook tools call <tool> --args-file args.json --json
   ```

Do not guess tool arguments. Use `describe` first. Use `route` for multi-step tasks. Use `search` for finding exact tools. Use `list` to browse by domain. Use `call` as the universal execution escape hatch. `tools call` automatically loads out-of-profile domains when needed.

For complex arguments (nested JSON or more than about 200 characters), write a temporary JSON file and use `--args-file` instead of `--args` to avoid shell escaping issues.

Prefer high-level commands when they directly match the task:

```bash
jshook analyze <file-or-url> --json
jshook deobfuscate <file-or-url> --out clean.js --json
```

## Examples

### Analyze a JavaScript file

```bash
jshook analyze app.js --json
```

### Deobfuscate a JavaScript file

```bash
jshook deobfuscate obfuscated.js --out clean.js --json
```

### Collect a tool plan for a browser task

```bash
jshook tools route "collect all scripts from a page and detect obfuscation" --json
```

### Call a specific tool with JSON args

```bash
cat > args.json <<'JSON'
{"code":"var _0x1=[\"log\"];console[_0x1[0]](1);"}
JSON
jshook tools call detect_obfuscation --args-file args.json --json
```
