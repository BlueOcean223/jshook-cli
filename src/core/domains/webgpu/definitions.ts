import { tool } from '@core/tools/tool-builder';
import type { CoreTool } from '@core/tools/types';

export const webgpuTools: CoreTool[] = [
  tool('webgpu_adapter_info', (t) =>
    t.desc('Get WebGPU adapter information for GPU capability and fingerprint analysis.').query(),
  ),
  tool('webgpu_shader_compile', (t) =>
    t
      .desc('Validate WGSL shader code in a browser WebGPU context and extract metadata.')
      .string('shaderCode', 'WGSL shader source code')
      .enum('format', ['wgsl'], 'Shader format', { default: 'wgsl' })
      .required('shaderCode')
      .query(),
  ),
  tool('webgpu_shader_disassemble', (t) =>
    t
      .desc('Parse WGSL shader code into a lightweight AST and line-numbered disassembly.')
      .string('shaderCode', 'WGSL shader source code')
      .enum('format', ['wgsl'], 'Shader format', { default: 'wgsl' })
      .required('shaderCode')
      .query(),
  ),
  tool('webgpu_timing_analysis', (t) =>
    t
      .desc('Collect GPU command timing samples for side-channel variance analysis.')
      .number('iterations', 'Number of timing samples to collect', { minimum: 1 })
      .boolean('detectAnomalies', 'Detect timing outliers using standard deviation', {
        default: false,
      })
      .required('iterations')
      .query(),
  ),
  tool('webgpu_memory_layout', (t) =>
    t.desc('Analyze WebGPU allocation tracking and GPU memory usage for the active page.').query(),
  ),
  tool('webgpu_capture_commands', (t) =>
    t
      .desc('Capture WebGPU command queue submissions for the active page.')
      .number('captureCount', 'Maximum number of command submissions to capture', { minimum: 1 })
      .required('captureCount')
      .query(),
  ),
];

export type WebGPUToolName = (typeof webgpuTools)[number]['name'];
