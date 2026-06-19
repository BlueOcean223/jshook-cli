import { describe, expect, it } from 'vitest';

import type { CoreDomainContext } from '@core/domains/shared/registry';
import { ResponseBuilder } from '@core/domains/shared/ResponseBuilder';
import { WebGPUHandlers } from '@core/domains/webgpu';
import { resetShaderCaches } from '@modules/webgpu/ShaderCache';

function createHandlers(pageController?: { getPage(): Promise<unknown> }): WebGPUHandlers {
  const ctx = {
    eventBus: {
      emit: async () => undefined,
    },
  } as unknown as CoreDomainContext;

  return new WebGPUHandlers(ctx, {
    pageController: pageController ?? null,
  });
}

describe('WebGPUHandlers', () => {
  it('returns a structured capability failure without an active page', async () => {
    const response = await createHandlers().webgpu_adapter_info({});
    const payload = ResponseBuilder.parse<Record<string, unknown>>(response);

    expect(payload.success).toBe(false);
    expect(payload.capability).toBe('browser-webgpu');
    expect(String(payload.fix)).toContain('browser_launch');
  });

  it('disassembles WGSL shaders without requiring a browser page', async () => {
    resetShaderCaches();
    const shader = `
      struct Uniforms { value: f32, }
      @group(0) @binding(1) var<uniform> uniforms: Uniforms;
      @vertex fn main(@location(0) position: vec4<f32>) -> @builtin(position) vec4<f32> {
        return position;
      }
    `;

    const response = await createHandlers().webgpu_shader_disassemble({ shaderCode: shader });
    const payload = ResponseBuilder.parse<{
      success: boolean;
      ast: {
        functions: string[];
        uniforms: Array<{ name: string; binding: number; group: number }>;
        attributes: Array<{ name: string; location: number }>;
      };
      disassembly: string;
    }>(response);

    expect(payload.success).toBe(true);
    expect(payload.ast.functions).toContain('main');
    expect(payload.ast.uniforms[0]).toMatchObject({ name: 'uniforms', binding: 1, group: 0 });
    expect(payload.ast.attributes[0]).toMatchObject({ name: 'position', location: 0 });
    expect(payload.disassembly).toContain('1 |');
  });

  it('serves cached shader disassembly results', async () => {
    resetShaderCaches();
    const handlers = createHandlers();
    const shader = '@compute fn main() {}';

    await handlers.webgpu_shader_disassemble({ shaderCode: shader });
    const response = await handlers.webgpu_shader_disassemble({ shaderCode: shader });
    const payload = ResponseBuilder.parse<Record<string, unknown>>(response);

    expect(payload.success).toBe(true);
    expect(payload._cached).toBe(true);
  });
});
