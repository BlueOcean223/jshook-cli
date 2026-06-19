import type { CoreDomainContext, DomainManifest } from '@core/domains/shared/registry';
import {
  defineMethodRegistrations,
  ensureBrowserCore,
  toolLookup,
} from '@core/domains/shared/registry';
import { webgpuTools } from '@core/domains/webgpu/definitions';
import type { WebGPUHandlers } from '@core/domains/webgpu/index';
import type { WebGPUDomainDependencies } from '@core/domains/webgpu/types';

const DOMAIN = 'webgpu' as const;
const DEP_KEY = 'webgpuHandlers' as const;
type H = WebGPUHandlers;
const t = toolLookup(webgpuTools);

const registrations = defineMethodRegistrations<H, (typeof webgpuTools)[number]['name']>({
  domain: DOMAIN,
  depKey: DEP_KEY,
  lookup: t,
  entries: [
    { tool: 'webgpu_adapter_info', method: 'webgpu_adapter_info' },
    { tool: 'webgpu_shader_compile', method: 'webgpu_shader_compile' },
    { tool: 'webgpu_shader_disassemble', method: 'webgpu_shader_disassemble' },
    { tool: 'webgpu_timing_analysis', method: 'webgpu_timing_analysis' },
    { tool: 'webgpu_memory_layout', method: 'webgpu_memory_layout' },
    { tool: 'webgpu_capture_commands', method: 'webgpu_capture_commands' },
  ],
});

async function ensure(ctx: CoreDomainContext): Promise<H> {
  const { WebGPUHandlers } = await import('@core/domains/webgpu/index');
  await ensureBrowserCore(ctx);

  if (!ctx.webgpuHandlers) {
    const deps: WebGPUDomainDependencies = {
      pageController: ctx.pageController,
    };
    ctx.webgpuHandlers = new WebGPUHandlers(ctx, deps);
  }
  return ctx.webgpuHandlers;
}

const manifest = {
  kind: 'domain-manifest',
  version: 1,
  domain: DOMAIN,
  depKey: DEP_KEY,
  profiles: ['full'],
  ensure,
  registrations,
  prerequisites: {
    webgpu_adapter_info: [
      { condition: 'Browser must be launched', fix: 'Call browser_launch or browser_attach first' },
    ],
    webgpu_shader_compile: [
      { condition: 'Browser must be launched', fix: 'Call browser_launch or browser_attach first' },
    ],
    webgpu_timing_analysis: [
      { condition: 'Browser must be launched', fix: 'Call browser_launch or browser_attach first' },
    ],
    webgpu_memory_layout: [
      { condition: 'Browser must be launched', fix: 'Call browser_launch or browser_attach first' },
    ],
    webgpu_capture_commands: [
      { condition: 'Browser must be launched', fix: 'Call browser_launch or browser_attach first' },
    ],
  },
} satisfies DomainManifest<typeof DEP_KEY, H, typeof DOMAIN>;

export default manifest;
