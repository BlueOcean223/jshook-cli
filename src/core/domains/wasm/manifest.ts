import type { DomainManifest, CoreDomainContext } from '@core/domains/shared/registry';
import { defineMethodRegistrations, toolLookup } from '@core/domains/shared/registry';
import { wasmTools } from '@core/domains/wasm/definitions';
import type { WasmToolHandlers } from '@core/domains/wasm/index';

const DOMAIN = 'wasm' as const;
const DEP_KEY = 'wasmHandlers' as const;
type H = WasmToolHandlers;
const t = toolLookup(wasmTools);
const SEARCH_PROFILES = ['search', 'workflow', 'full'] as const;
const registrations = defineMethodRegistrations<H, (typeof wasmTools)[number]['name']>({
  domain: DOMAIN,
  depKey: DEP_KEY,
  lookup: t,
  entries: [
    { tool: 'wasm_capabilities', method: 'handleWasmCapabilities', profiles: SEARCH_PROFILES },
    { tool: 'wasm_dump', method: 'handleWasmDump' },
    { tool: 'wasm_disassemble', method: 'handleWasmDisassemble' },
    { tool: 'wasm_decompile', method: 'handleWasmDecompile' },
    {
      tool: 'wasm_inspect_sections',
      method: 'handleWasmInspectSections',
      profiles: SEARCH_PROFILES,
    },
    { tool: 'wasm_offline_run', method: 'handleWasmOfflineRun' },
    { tool: 'wasm_optimize', method: 'handleWasmOptimize' },
    { tool: 'wasm_vmp_trace', method: 'handleWasmVmpTrace' },
    { tool: 'wasm_memory_inspect', method: 'handleWasmMemoryInspect' },
    { tool: 'wasm_to_c', method: 'handleWasmToC' },
    {
      tool: 'wasm_detect_obfuscation',
      method: 'handleWasmDetectObfuscation',
      profiles: SEARCH_PROFILES,
    },
    { tool: 'wasm_instrument_trace', method: 'handleWasmInstrumentTrace' },
  ],
});

async function ensure(ctx: CoreDomainContext): Promise<H> {
  const { CodeCollector } = await import('@core/domains/shared/modules/collector');
  const { WasmToolHandlers } = await import('@core/domains/wasm/index');
  if (!ctx.collector) {
    ctx.collector = new CodeCollector(ctx.config.puppeteer);
    void ctx.registerCaches?.();
  }
  if (!ctx.wasmHandlers) ctx.wasmHandlers = new WasmToolHandlers(ctx.collector);
  return ctx.wasmHandlers;
}

const manifest = {
  kind: 'domain-manifest',
  version: 1,
  domain: DOMAIN,
  depKey: DEP_KEY,
  profiles: ['full'],
  ensure,
  registrations,
} satisfies DomainManifest<typeof DEP_KEY, H, typeof DOMAIN>;

export default manifest;
