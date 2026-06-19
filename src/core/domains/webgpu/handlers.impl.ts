import { DetailedDataManager } from '@utils/DetailedDataManager';
import { getPageLockManager } from '@modules/webgpu/PageLockManager';
import { getShaderCompileCache, getShaderDisassemblyCache } from '@modules/webgpu/ShaderCache';
import {
  analyzeCommandTrace,
  getGPUCommandTrace,
  getGPUMemoryStats,
  installGPUCommandHook,
} from '@modules/webgpu/CDPIntegration';
import { argBool, argNumber, argString } from '@core/domains/shared/parse-args';
import { handleSafe, R, type ToolResponse } from '@core/domains/shared/ResponseBuilder';
import type { CoreDomainContext } from '@core/domains/shared/registry';
import type {
  GPUAdapterInfo,
  ShaderMetadata,
  WebGPUDomainDependencies,
  WebGPUPageLike,
} from '@core/domains/webgpu/types';

interface ShaderAst {
  type: 'Module';
  functions: string[];
  structs: ShaderMetadata['structs'];
  uniforms: ShaderMetadata['uniforms'];
  attributes: ShaderMetadata['attributes'];
}

function isWebGPUPageLike(value: unknown): value is WebGPUPageLike {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { evaluate?: unknown }).evaluate === 'function'
  );
}

async function getActivePage(deps: WebGPUDomainDependencies): Promise<WebGPUPageLike | null> {
  const controller = deps.pageController;
  if (!controller) return null;

  try {
    const activePage =
      typeof controller.getActivePage === 'function'
        ? await controller.getActivePage()
        : await controller.getPage?.();
    return isWebGPUPageLike(activePage) ? activePage : null;
  } catch {
    return null;
  }
}

function getPageId(page: WebGPUPageLike): string {
  try {
    return page.url?.() ?? 'active-page';
  } catch {
    return 'active-page';
  }
}

function capabilityFailure(toolName: string, reason: string): ToolResponse {
  return R.fail(`${toolName}: ${reason}`)
    .set('capability', 'browser-webgpu')
    .set(
      'fix',
      'Call browser_launch or browser_attach first, select a tab, and use a browser/runtime with WebGPU enabled.',
    )
    .json();
}

async function requirePage(
  toolName: string,
  deps: WebGPUDomainDependencies,
): Promise<WebGPUPageLike | ToolResponse> {
  const page = await getActivePage(deps);
  if (!page) {
    return capabilityFailure(toolName, 'No active page available');
  }
  return page;
}

function extractShaderMetadata(code: string): ShaderMetadata {
  const entryPoints: ShaderMetadata['entryPoints'] = [];
  const uniforms: NonNullable<ShaderMetadata['uniforms']> = [];
  const attributes: NonNullable<ShaderMetadata['attributes']> = [];
  const structs: NonNullable<ShaderMetadata['structs']> = [];
  const bindingsByType: NonNullable<ShaderMetadata['bindingsByType']> = {};

  const vertexMatch = code.match(/@vertex\s+fn\s+(\w+)/);
  const fragmentMatch = code.match(/@fragment\s+fn\s+(\w+)/);
  const computeMatch = code.match(/@compute\s+fn\s+(\w+)/);

  if (vertexMatch?.[1]) entryPoints.push({ name: vertexMatch[1], stage: 'vertex' });
  if (fragmentMatch?.[1]) entryPoints.push({ name: fragmentMatch[1], stage: 'fragment' });
  if (computeMatch?.[1]) entryPoints.push({ name: computeMatch[1], stage: 'compute' });

  const structRegex = /struct\s+(\w+)\s*\{([^}]*)\}/g;
  for (const match of code.matchAll(structRegex)) {
    const name = match[1];
    const body = match[2];
    if (!name || body === undefined) continue;

    const fields: Array<{ name: string; type: string }> = [];
    for (const fieldMatch of body.matchAll(/(\w+)\s*:\s*([^,;]+)/g)) {
      const fieldName = fieldMatch[1];
      const fieldType = fieldMatch[2];
      if (fieldName === undefined || fieldType === undefined) continue;
      fields.push({ name: fieldName.trim(), type: fieldType.trim() });
    }
    structs.push({ name, fields });
  }

  const bindingRegex =
    /@group\s*\(\s*(\d+)\s*\)\s*@binding\s*\(\s*(\d+)\s*\)[\s\S]*?var[\s\S]*?(\w+)\s*:\s*([\w\s<>*(),]+)/g;
  for (const match of code.matchAll(bindingRegex)) {
    const groupText = match[1];
    const bindingText = match[2];
    const name = match[3];
    const type = match[4];
    if (!groupText || !bindingText || !name || !type) continue;

    uniforms.push({ name, binding: Number(bindingText), group: Number(groupText) });
    const baseType = type.split('<')[0]?.split('(')[0]?.trim() ?? 'unknown';
    bindingsByType[baseType] = (bindingsByType[baseType] ?? 0) + 1;
  }

  for (const match of code.matchAll(/@location\s*\(\s*(\d+)\s*\)\s*(\w+)\s*:/g)) {
    const locationText = match[1];
    const name = match[2];
    if (!locationText || !name) continue;
    attributes.push({ location: Number(locationText), name });
  }

  return { entryPoints, uniforms, attributes, structs, bindingsByType };
}

function extractShaderAst(code: string): ShaderAst {
  const functions: string[] = [];
  for (const match of code.matchAll(/fn\s+(\w+)/g)) {
    if (match[1]) functions.push(match[1]);
  }

  const metadata = extractShaderMetadata(code);
  return {
    type: 'Module',
    functions,
    structs: metadata.structs,
    uniforms: metadata.uniforms,
    attributes: metadata.attributes,
  };
}

function generateDisassembly(shaderCode: string): string {
  return shaderCode
    .split('\n')
    .map((line, index) => `${String(index + 1).padStart(4, ' ')} | ${line}`)
    .join('\n');
}

function parseRequiredShaderCode(args: Record<string, unknown>): string {
  const shaderCode = argString(args, 'shaderCode');
  if (!shaderCode) {
    throw new Error('Missing required argument: shaderCode');
  }

  const format = argString(args, 'format', 'wgsl');
  if (format !== 'wgsl') {
    throw new Error('Only WGSL format is currently supported');
  }

  return shaderCode;
}

export class WebGPUHandlers {
  private readonly pageLockManager = getPageLockManager();
  private readonly compileCache = getShaderCompileCache();
  private readonly disassemblyCache = getShaderDisassemblyCache();
  private readonly detailedData: DetailedDataManager;

  constructor(
    private readonly ctx: CoreDomainContext,
    private readonly deps: WebGPUDomainDependencies,
  ) {
    this.detailedData = ctx.detailedData ?? DetailedDataManager.getInstance();
  }

  async webgpu_adapter_info(_args: Record<string, unknown>): Promise<ToolResponse> {
    const page = await requirePage('webgpu_adapter_info', this.deps);
    if (!isWebGPUPageLike(page)) return page;

    return handleSafe(async () => {
      const adapter = await this.pageLockManager.withLock(getPageId(page), async () =>
        page.evaluate<GPUAdapterInfo>(async () => {
          const gpu = (
            navigator as Navigator & {
              gpu?: {
                requestAdapter(): Promise<{
                  info?: Partial<GPUAdapterInfo>;
                  requestAdapterInfo?: () => Promise<Partial<GPUAdapterInfo>>;
                } | null>;
              };
            }
          ).gpu;
          if (!gpu) throw new Error('WebGPU not available in this browser');

          const requestedAdapter = await gpu.requestAdapter();
          if (!requestedAdapter) throw new Error('Failed to request GPU adapter');

          const adapterRecord = requestedAdapter as unknown as {
            info?: Partial<GPUAdapterInfo>;
            requestAdapterInfo?: () => Promise<Partial<GPUAdapterInfo>>;
          };
          const info = adapterRecord.info ?? (await adapterRecord.requestAdapterInfo?.()) ?? {};
          return {
            vendor: info.vendor ?? 'unknown',
            architecture: info.architecture ?? 'unknown',
            device: info.device ?? 'unknown',
            description: info.description ?? 'unknown',
          };
        }),
      );

      return { adapter };
    });
  }

  async webgpu_shader_compile(args: Record<string, unknown>): Promise<ToolResponse> {
    let shaderCode: string;
    try {
      shaderCode = parseRequiredShaderCode(args);
    } catch (error) {
      return R.fail(error).json();
    }

    const cached = this.compileCache.get(shaderCode);
    if (cached) {
      return R.ok()
        .merge({ ...cached, _cached: true })
        .json();
    }

    const page = await requirePage('webgpu_shader_compile', this.deps);
    if (!isWebGPUPageLike(page)) return page;

    return handleSafe(async () => {
      const compileResult = await this.pageLockManager.withLock(getPageId(page), async () =>
        page.evaluate(async (code: string) => {
          const gpu = (
            navigator as Navigator & {
              gpu?: {
                requestAdapter(): Promise<{
                  requestDevice(): Promise<{
                    createShaderModule(descriptor: { code: string }): unknown;
                  }>;
                } | null>;
              };
            }
          ).gpu;
          if (!gpu) throw new Error('WebGPU not available in this browser');

          const adapter = await gpu.requestAdapter();
          if (!adapter) throw new Error('Failed to request GPU adapter');

          const device = await adapter.requestDevice();
          device.createShaderModule({ code });
          return { compiled: true };
        }, shaderCode),
      );

      const result = {
        ...(compileResult as Record<string, unknown>),
        metadata: extractShaderMetadata(shaderCode),
      };
      this.compileCache.set(shaderCode, result);
      return result;
    });
  }

  async webgpu_shader_disassemble(args: Record<string, unknown>): Promise<ToolResponse> {
    return handleSafe(async () => {
      const shaderCode = parseRequiredShaderCode(args);

      const cached = this.disassemblyCache.get(shaderCode);
      if (cached) {
        return { ...cached, _cached: true };
      }

      const meta = args['_meta'] as Record<string, unknown> | undefined;
      const progressToken = meta ? argString(meta, 'progressToken') : undefined;
      if (progressToken && shaderCode.length > 10_000) {
        this.reportProgress(progressToken, 0.1);
      }

      const result = {
        ast: extractShaderAst(shaderCode),
        disassembly: generateDisassembly(shaderCode),
      };

      if (progressToken && shaderCode.length > 10_000) {
        this.reportProgress(progressToken, 1);
      }

      this.disassemblyCache.set(shaderCode, result);
      return this.detailedData.smartHandle(result, 25_000);
    });
  }

  async webgpu_timing_analysis(args: Record<string, unknown>): Promise<ToolResponse> {
    const iterations = argNumber(args, 'iterations');
    if (!iterations || iterations <= 0) {
      return R.fail('Missing or invalid required argument: iterations (must be > 0)').json();
    }

    const page = await requirePage('webgpu_timing_analysis', this.deps);
    if (!isWebGPUPageLike(page)) return page;

    return handleSafe(async () => {
      const detectAnomalies = argBool(args, 'detectAnomalies', false);
      return await this.pageLockManager.withLock(getPageId(page), async () =>
        page.evaluate(
          async ({ sampleCount, shouldDetectAnomalies }) => {
            const gpu = (
              navigator as Navigator & {
                gpu?: {
                  requestAdapter(): Promise<{
                    requestDevice(): Promise<{
                      createBuffer(descriptor: { size: number; usage: number }): {
                        destroy(): void;
                      };
                      queue: { onSubmittedWorkDone(): Promise<void> };
                    }>;
                  } | null>;
                };
              }
            ).gpu;
            if (!gpu) throw new Error('WebGPU not available in this browser');

            const adapter = await gpu.requestAdapter();
            if (!adapter) throw new Error('Failed to request GPU adapter');

            const device = await adapter.requestDevice();
            const timings: number[] = [];
            const bufferUsage = globalThis as typeof globalThis & {
              GPUBufferUsage?: { COPY_DST?: number; MAP_READ?: number };
            };
            const usage =
              (bufferUsage.GPUBufferUsage?.COPY_DST ?? 0) |
              (bufferUsage.GPUBufferUsage?.MAP_READ ?? 0);

            for (let index = 0; index < sampleCount; index += 1) {
              const start = performance.now();
              const buffer = device.createBuffer({ size: 1024, usage });
              await device.queue.onSubmittedWorkDone();
              timings.push(performance.now() - start);
              buffer.destroy();
            }

            const mean = timings.reduce((sum, value) => sum + value, 0) / timings.length;
            const variance =
              timings.reduce((sum, value) => sum + Math.pow(value - mean, 2), 0) / timings.length;
            const stddev = Math.sqrt(variance);
            const result: Record<string, unknown> = {
              timings,
              mean,
              stddev,
              min: Math.min(...timings),
              max: Math.max(...timings),
            };

            if (shouldDetectAnomalies) {
              result['anomalies'] = timings
                .map((value, index) => ({
                  index,
                  value,
                  deviation: stddev > 0 ? Math.abs(value - mean) / stddev : 0,
                }))
                .filter((sample) => sample.deviation > 2);
            }

            return result;
          },
          { sampleCount: iterations, shouldDetectAnomalies: detectAnomalies },
        ),
      );
    });
  }

  async webgpu_memory_layout(_args: Record<string, unknown>): Promise<ToolResponse> {
    const page = await requirePage('webgpu_memory_layout', this.deps);
    if (!isWebGPUPageLike(page)) return page;

    return handleSafe(async () => {
      const memoryStats = await this.pageLockManager.withLock(getPageId(page), async () =>
        getGPUMemoryStats(page),
      );
      return {
        heapSize: memoryStats.heapSize,
        usedHeapSize: memoryStats.usedHeapSize,
        allocations: memoryStats.allocations,
      };
    });
  }

  async webgpu_capture_commands(args: Record<string, unknown>): Promise<ToolResponse> {
    const captureCount = argNumber(args, 'captureCount');
    if (!captureCount || captureCount <= 0) {
      return R.fail('Missing or invalid required argument: captureCount (must be > 0)').json();
    }

    const page = await requirePage('webgpu_capture_commands', this.deps);
    if (!isWebGPUPageLike(page)) return page;

    return handleSafe(async () => {
      return await this.pageLockManager.withLock(getPageId(page), async () => {
        const cleanup = await installGPUCommandHook(page, captureCount);
        try {
          await new Promise((resolve) => setTimeout(resolve, 5000));
          const trace = await getGPUCommandTrace(page);
          const analyzed = analyzeCommandTrace(trace);
          return this.detailedData.smartHandle(
            {
              commands: analyzed.commands,
              totalSubmissions: analyzed.totalSubmissions,
              captureWindow: {
                start: analyzed.captureStartTime,
                end: analyzed.captureEndTime,
                duration: analyzed.captureEndTime - analyzed.captureStartTime,
              },
              inferredTypes: analyzed.inferredTypes,
            },
            25_000,
          );
        } finally {
          await cleanup();
        }
      });
    });
  }

  private reportProgress(progressToken: string | undefined, progress: number): void {
    if (!progressToken) return;
    void this.ctx.eventBus.emit('tool:progress', {
      progressToken,
      progress,
      timestamp: new Date().toISOString(),
    });
  }
}

export default WebGPUHandlers;
