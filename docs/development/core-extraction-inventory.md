# Core extraction inventory

This is the Phase 0.1 working inventory for `jshook-cli`. It captures the current transitional code layout before extracting protocol-neutral core services.

## Current baseline

- Source baseline: copied into repo root as the initial transitional implementation.
- Registry style: core tool registry lives under `src/core/tools/*`; `src/server/registry/*` is now a compatibility adapter/re-export layer.
- Known domains: 31 generated domain manifests.
- Core-migrated domains: `adb-bridge`, `analysis`, `binary-instrument`, `boringssl-inspector`, `canvas`, `coordination`, `cross-domain`, `dart-inspector`, `debugger`, `encoding`, `extension-registry`, `graphql`, `memory`, `mojo-ipc`, `native-emulator`, `network`, `platform`, `process`, `protocol-analysis`, `proxy`, `sourcemap`, `streaming`, `syscall-hook`, `trace`, `transform`, `v8-inspector`, and `wasm` now live under `src/core/domains/*`; matching `src/server/domains/*` paths keep compatibility shims for legacy imports and tests.
- Tool registrations: about 459 tools. A lightweight manifest scan counts 459 direct `tool:` registrations.
- MCP coupling hotspot: `MCPServerContext` in `src/server/MCPServer.context.ts` is still the main context type for non-migrated manifests and stateful handlers.

## Risk buckets

- **A**: pure static / file / transform handlers. Expected to move first.
- **B**: depends on registry, search, config, cache, event bus, or extension state.
- **C**: needs live process/browser/debugger/network/session state. CLI Phase 1 can run single-process calls, but cross-command state waits for daemon.
- **D**: heavy native/mobile/runtime integrations (ADB, native emulator, binary instrumentation, WASM/V8). Keep lazy-loaded and test separately.

## Domain inventory

| Domain | Manifest dir | Profiles | Dep key | Secondary deps | Direct registration count | Risk |
|---|---|---|---|---|---:|---|
| adb-bridge | `adb-bridge` | full | `adbBridgeHandlers` | - | 12 | D |
| core | `analysis` | search, workflow, full | `coreAnalysisHandlers` | - | 22 | A/B |
| binary-instrument | `binary-instrument` | full | `binaryInstrumentHandlers` | `apkPackerHandlers`, `binarySecretsHandlers` | 36 | D |
| boringssl-inspector | `boringssl-inspector` | full | `boringsslInspectorHandlers` | - | 28 | D |
| browser | `browser` | workflow, full | `browserHandlers` | - | 64 | C |
| canvas | `canvas` | workflow, full | `canvasHandlers` | `skiaCaptureHandlers` | 7 | B |
| coordination | `coordination` | workflow, full | `coordinationHandlers` | `sharedStateBoardHandlers` | 10 | B |
| cross-domain | `cross-domain` | full | `crossDomainHandlers` | - | 6 | B |
| dart-inspector | `dart-inspector` | full | `dartInspectorHandlers` | - | 7 | D |
| debugger | `debugger` | workflow, full | `debuggerHandlers` | `antidebugHandlers` | 18 | C |
| encoding | `encoding` | workflow, full | `encodingHandlers` | - | 5 | A |
| extension-registry | `extension-registry` | full | `extensionRegistryHandlers` | - | 5 | B |
| graphql | `graphql` | workflow, full | `graphqlHandlers` | - | 6 | A/B |
| instrumentation | `instrumentation` | full | `instrumentationHandlers` | `aiHookHandlers`, `hookPresetHandlers`, `evidenceHandlers` | 10 | C |
| maintenance | `maintenance` | workflow, full | `coreMaintenanceHandlers` | `extensionManagementHandlers`, `sandboxHandlers` | 13 | B |
| memory | `memory` | full | `memoryScanHandlers` | - | 30 | C |
| mojo-ipc | `mojo-ipc` | full | `mojoIpcHandlers` | - | 5 | D |
| native-emulator | `native-emulator` | full | `nativeEmulatorHandlers` | - | 20 | D |
| network | `network` | workflow, full | `advancedHandlers` | - | 37 | C |
| platform | `platform` | full | `platformHandlers` | - | 14 | A/B |
| process | `process` | full | `processHandlers` | - | 17 | C |
| protocol-analysis | `protocol-analysis` | full | `protocolAnalysisHandlers` | - | 16 | A/B |
| proxy | `proxy` | full | `proxyHandlers` | - | 8 | C |
| sourcemap | `sourcemap` | full | `sourcemapHandlers` | - | 6 | A |
| streaming | `streaming` | workflow, full | `streamingHandlers` | - | 5 | B |
| syscall-hook | `syscall-hook` | full | `syscallHookHandlers` | - | 7 | D |
| trace | `trace` | full | `traceHandlers` | - | 9 | C |
| transform | `transform` | full | `transformHandlers` | - | 7 | A |
| v8-inspector | `v8-inspector` | workflow, full | `v8InspectorHandlers` | - | 8 | D |
| wasm | `wasm` | full | `wasmHandlers` | - | 12 | D |
| workflow | `workflow` | workflow, full | `workflowHandlers` | `macroHandlers` | 9 | B |

## MCP-only / protocol coupling hotspots

These must not leak into final `src/core/**`:

- `@modelcontextprotocol/sdk/server/mcp.js`
- `McpServer`, `RegisteredTool`, `McpError`, JSON-RPC transport types
- `src/server/MCPServer.transport.ts`
- `src/server/http/*`
- `src/server/transport/*`
- MCP resources/prompts registration
- `LLMSamplingBridge` and `ElicitationBridge` as MCP-specific implementations

## Current transitional core status

`src/core/context.ts` and `src/core/runtime.ts` provide the local CLI runtime facade. It deliberately does **not** start MCP transports. Registry/catalog/schema/validation/event-bus/domain proxy/search/router code now has core-owned implementations. Current boundary check:

```bash
rg "@server|@modelcontextprotocol|McpServer" src/core src/cli
# no results

rg "server/" src/core src/cli
# only src/core/tools/generated-domains.ts dynamic-loads the remaining non-migrated src/server/domains/* manifests
```

Remaining coupling is domain-level: the non-migrated `browser`, `instrumentation`, `maintenance`, and `workflow` manifests still load from `src/server/domains/*`, and their stateful handlers may still expect `MCPServerContext`-shaped dependencies. The generated domain index now prefers `src/core/domains/<domain>/manifest.ts` when present and falls back to the server manifest for domains that have not been migrated yet.

Expected final direction:

```text
src/server -> src/core  # allowed
src/core   -> src/server # not allowed after Phase 0 completion
src/cli    -> src/core   # allowed
src/cli    -> src/server # not allowed after Phase 0 completion
```

## Next migration batches

1. Move domain manifests and shared domain registry helpers from `src/server/domains/*` to `src/core/domains/*`.
2. Convert manifests from `MCPServerContext` to `CoreContext` in A/B domains first.
3. Convert C/D domains after daemon/session boundaries are explicit.
4. Collapse server-side duplicate search/router modules into adapters/re-exports once MCP tests are migrated to core import paths.
5. Keep `src/server` focused on protocol entry, transport, MCP registration/resources/prompts, and compatibility shims.
