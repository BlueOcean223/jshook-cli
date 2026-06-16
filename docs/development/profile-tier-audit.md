# Profile tier audit

Audit date: 2026-06-16.

## Current counts

| Profile | Tool count | Scope |
|---|---:|---|
| `search` | 29 | Lightweight discovery, static analysis, read-only transforms |
| `workflow` | 198 | Default CLI profile for common workflows and browser/debugging tasks |
| `full` | 459 | Complete tool set, including heavy native/mobile/runtime domains |

## Selection rules

The `search` tier is intentionally small but no longer a placeholder. It includes tools that are:

- Read-only or preview-only.
- Useful for capability discovery and first-pass static triage.
- Usable without keeping browser, debugger, network, process, or device state.
- Safe to lazy-load in a short-lived CLI process.

The `search` tier excludes tools that:

- Launch or attach to browsers, debuggers, processes, devices, proxies, or long-running monitors.
- Write files, mutate state, patch memory, push/pull device files, or manage sessions.
- Depend on live page/browser state instead of explicit input data.
- Execute native/mobile runtimes or heavyweight reverse-engineering engines.

## Included search-tier groups

- JavaScript static analysis and deobfuscation previews:
  `detect_obfuscation`, `detect_crypto`, `understand_code`, `deobfuscate`,
  `webcrack_unpack`, `analysis_ast_match`, `analysis_deflat_control_flow`,
  `analysis_decode_string_array`, `js_analyze_vm`, `js_solve_constraints`,
  `js_deobfuscate_jsvmp`, `js_deobfuscate_pipeline`.
- Encoding and binary payload inspection:
  `binary_detect_format`, `binary_decode`, `binary_encode`, `binary_entropy_analysis`,
  `protobuf_decode_raw`.
- Sourcemap inspection:
  `sourcemap_fetch_and_parse`, `sourcemap_coverage`, `sourcemap_lookup`,
  `sourcemap_parse_v4`.
- WASM static inspection:
  `wasm_capabilities`, `wasm_inspect_sections`, `wasm_detect_obfuscation`.
- Transform previews and deterministic comparison/workbench tools:
  `ast_transform_preview`, `crypto_test_harness`, `crypto_compare`,
  `transform_workbench`.

## Explicit exclusions

- Browser/session tools: `browser_launch`, `page_navigate`, `get_all_scripts`.
- Debugger/network/proxy/process tools: `debugger_pause`, `network_monitor`, `proxy_start`,
  `memory_scan`.
- Mutating transform/source-map tools: `ast_transform_apply`, `ast_transform_chain`,
  `sourcemap_reconstruct_tree`.
- Heavy WASM/runtime tools: `wasm_offline_run`, `wasm_optimize`, `wasm_dump`.
