import type { GPUCommand, GPUMemoryAllocation, WebGPUPageLike } from '@core/domains/webgpu/types';

export interface GPUMemoryStats {
  heapSize: number;
  usedHeapSize: number;
  allocations: GPUMemoryAllocation[];
}

export interface GPUCommandTrace {
  commands: GPUCommand[];
  totalSubmissions: number;
  captureStartTime: number;
  captureEndTime: number;
}

interface PerformanceMetric {
  name: string;
  value: number;
}

interface PerformanceMetricsPayload {
  metrics?: PerformanceMetric[];
}

function isPerformanceMetricsPayload(value: unknown): value is PerformanceMetricsPayload {
  return (
    typeof value === 'object' &&
    value !== null &&
    Array.isArray((value as { metrics?: unknown }).metrics)
  );
}

export async function getGPUMemoryStats(page: WebGPUPageLike): Promise<GPUMemoryStats> {
  let usedHeapSize = 0;
  const cdp = await page.createCDPSession?.();

  try {
    if (cdp) {
      await cdp.send('Memory.getDOMCounters').catch(() => undefined);
      const metrics = await cdp.send('Performance.getMetrics').catch(() => null);
      if (isPerformanceMetricsPayload(metrics)) {
        const gpuMemoryMetric = metrics.metrics?.find(
          (metric) => metric.name === 'GPUMemoryUsedKB',
        );
        usedHeapSize = gpuMemoryMetric ? gpuMemoryMetric.value * 1024 : 0;
      }
    }

    await ensureAllocationTracker(page);
    const allocations = await page.evaluate<GPUMemoryAllocation[]>(() => {
      const state = (globalThis as { webgpuHookState?: { allocations?: unknown[] } })
        .webgpuHookState;
      if (!state || !Array.isArray(state.allocations)) {
        return [];
      }

      const usageNames: Record<number, string> = {
        0x01: 'MAP_READ',
        0x02: 'MAP_WRITE',
        0x04: 'COPY_SRC',
        0x08: 'COPY_DST',
        0x10: 'INDEX',
        0x20: 'VERTEX',
        0x40: 'UNIFORM',
        0x80: 'STORAGE',
        0x100: 'INDIRECT',
        0x200: 'QUERY_RESOLVE',
      };

      const decodeBufferUsage = (usage: number): string => {
        const parts: string[] = [];
        for (const [bit, name] of Object.entries(usageNames)) {
          if (usage & Number(bit)) {
            parts.push(name);
          }
        }
        return parts.length > 0 ? parts.join(' | ') : String(usage);
      };

      const alive: GPUMemoryAllocation[] = [];
      for (const rawRecord of state.allocations) {
        const record = rawRecord as {
          size?: number;
          usage?: number;
          label?: string;
          type?: 'buffer' | 'texture';
          ref?: { deref?: () => unknown };
        };
        const object = record.ref?.deref?.();
        if (!object) continue;

        alive.push({
          size: record.size ?? 0,
          usage:
            record.type === 'buffer'
              ? decodeBufferUsage(record.usage ?? 0)
              : `textureUsage:${String(record.usage ?? 0)}`,
          label: record.label,
          type: record.type,
          alive: true,
        });
      }

      return alive;
    });

    return {
      heapSize: Math.max(usedHeapSize * 2, 256 * 1024 * 1024),
      usedHeapSize,
      allocations,
    };
  } finally {
    await cdp?.detach().catch(() => undefined);
  }
}

async function ensureAllocationTracker(page: WebGPUPageLike): Promise<void> {
  const hookScript = () => {
    const scope = globalThis as Record<string, unknown>;
    if (scope['webgpuHookState']) return;

    const gpuDevice = scope['GPUDevice'] as { prototype?: Record<string, unknown> } | undefined;
    const gpuQueue = scope['GPUQueue'] as { prototype?: Record<string, unknown> } | undefined;

    const state = {
      originalSubmit: gpuQueue?.prototype?.['submit'],
      originalCreateCommandEncoder: gpuDevice?.prototype?.['createCommandEncoder'],
      hooksInstalled: false,
      commandTrace: null as null | {
        commands: unknown[];
        totalSubmissions: number;
        startTime: number;
      },
      allocations: [] as Array<{
        size: number;
        usage: number;
        label?: string;
        type: 'buffer' | 'texture';
        ref: WeakRef<object>;
      }>,
    };

    scope['webgpuHookState'] = state;
    if (!gpuDevice?.prototype) return;

    const originalCreateBuffer = gpuDevice.prototype['createBuffer'];
    if (typeof originalCreateBuffer === 'function') {
      gpuDevice.prototype['createBuffer'] = function (descriptor: {
        size?: number;
        usage?: number;
        label?: string;
      }) {
        const buffer = originalCreateBuffer.call(this, descriptor);
        if (typeof buffer !== 'object' || buffer === null) {
          return buffer;
        }
        state.allocations.push({
          size: descriptor?.size ?? 0,
          usage: descriptor?.usage ?? 0,
          label: descriptor?.label,
          type: 'buffer',
          ref: new WeakRef(buffer),
        });
        return buffer;
      };
    }

    const originalCreateTexture = gpuDevice.prototype['createTexture'];
    if (typeof originalCreateTexture === 'function') {
      gpuDevice.prototype['createTexture'] = function (descriptor: {
        size?: number | number[];
        usage?: number;
        label?: string;
      }) {
        const texture = originalCreateTexture.call(this, descriptor);
        if (typeof texture !== 'object' || texture === null) {
          return texture;
        }
        const size = Array.isArray(descriptor?.size)
          ? descriptor.size.reduce((product, value) => product * value, 1)
          : typeof descriptor?.size === 'number'
            ? descriptor.size
            : 0;
        state.allocations.push({
          size,
          usage: descriptor?.usage ?? 0,
          label: descriptor?.label,
          type: 'texture',
          ref: new WeakRef(texture),
        });
        return texture;
      };
    }
  };

  await page.evaluateOnNewDocument?.(hookScript).catch(() => undefined);
  await page.evaluate(hookScript);
}

async function ensureHookState(page: WebGPUPageLike): Promise<void> {
  const hookScript = () => {
    const scope = globalThis as Record<string, unknown>;
    if (scope['webgpuHookState']) return;

    const gpuDevice = scope['GPUDevice'] as { prototype?: Record<string, unknown> } | undefined;
    const gpuQueue = scope['GPUQueue'] as { prototype?: Record<string, unknown> } | undefined;

    scope['webgpuHookState'] = {
      originalSubmit: gpuQueue?.prototype?.['submit'],
      originalCreateCommandEncoder: gpuDevice?.prototype?.['createCommandEncoder'],
      hooksInstalled: false,
      commandTrace: null,
      allocations: [],
    };
  };

  await page.evaluateOnNewDocument?.(hookScript).catch(() => undefined);
  await page.evaluate(hookScript);
}

export async function installGPUCommandHook(
  page: WebGPUPageLike,
  captureCount: number,
): Promise<() => Promise<void>> {
  await ensureHookState(page);

  await page.evaluate((maxCommands: number) => {
    const scope = globalThis as Record<string, unknown>;
    const state = scope['webgpuHookState'] as {
      originalSubmit?: (...args: unknown[]) => unknown;
      originalCreateCommandEncoder?: (...args: unknown[]) => unknown;
      hooksInstalled?: boolean;
      commandTrace: {
        commands: unknown[];
        totalSubmissions: number;
        startTime: number;
      } | null;
    };
    const gpuDevice = scope['GPUDevice'] as { prototype?: Record<string, unknown> } | undefined;
    const gpuQueue = scope['GPUQueue'] as { prototype?: Record<string, unknown> } | undefined;

    state.commandTrace = {
      commands: [],
      totalSubmissions: 0,
      startTime: performance.now(),
    };

    if (state.hooksInstalled || !gpuDevice?.prototype || !gpuQueue?.prototype) {
      return;
    }

    const savedCreateCommandEncoder = gpuDevice.prototype['createCommandEncoder'];
    const savedSubmit = gpuQueue.prototype['submit'];
    if (!state.originalCreateCommandEncoder && typeof savedCreateCommandEncoder === 'function') {
      state.originalCreateCommandEncoder = savedCreateCommandEncoder as (
        ...args: unknown[]
      ) => unknown;
    }
    if (!state.originalSubmit && typeof savedSubmit === 'function') {
      state.originalSubmit = savedSubmit as (...args: unknown[]) => unknown;
    }

    const wrapRenderPassEncoder = (encoder: Record<string, unknown>, passLabel: unknown) => {
      let drawCalls = 0;
      for (const method of ['draw', 'drawIndexed', 'drawIndirect', 'drawIndexedIndirect']) {
        const original = encoder[method];
        if (typeof original !== 'function') continue;
        encoder[method] = function (...args: unknown[]) {
          drawCalls += 1;
          return original.apply(this, args);
        };
      }

      const originalEnd = encoder['end'];
      if (typeof originalEnd === 'function') {
        encoder['end'] = function () {
          const trace = state.commandTrace;
          if (trace && trace.commands.length < maxCommands && drawCalls > 0) {
            trace.commands.push({
              type: 'render',
              drawCalls,
              passLabel,
              timestamp: performance.now(),
            });
          }
          return originalEnd.call(this);
        };
      }
      return encoder;
    };

    const wrapComputePassEncoder = (encoder: Record<string, unknown>, passLabel: unknown) => {
      let dispatches = { x: 0, y: 0, z: 0 };
      const originalDispatch = encoder['dispatchWorkgroups'];
      if (typeof originalDispatch === 'function') {
        encoder['dispatchWorkgroups'] = function (x: number, y?: number, z?: number) {
          dispatches = { x, y: y ?? 1, z: z ?? 1 };
          return originalDispatch.call(this, x, y, z);
        };
      }

      const originalEnd = encoder['end'];
      if (typeof originalEnd === 'function') {
        encoder['end'] = function () {
          const trace = state.commandTrace;
          if (trace && trace.commands.length < maxCommands && dispatches.x > 0) {
            trace.commands.push({
              type: 'compute',
              dispatches,
              passLabel,
              timestamp: performance.now(),
            });
          }
          return originalEnd.call(this);
        };
      }
      return encoder;
    };

    const originalCreateCommandEncoder = gpuDevice.prototype['createCommandEncoder'];
    if (typeof originalCreateCommandEncoder === 'function') {
      gpuDevice.prototype['createCommandEncoder'] = function (descriptor?: { label?: string }) {
        const encoder = originalCreateCommandEncoder.call(this, descriptor) as Record<
          string,
          unknown
        >;
        const passLabel = descriptor?.label;

        const originalBeginRenderPass = encoder['beginRenderPass'];
        if (typeof originalBeginRenderPass === 'function') {
          encoder['beginRenderPass'] = function (desc?: { label?: string }) {
            return wrapRenderPassEncoder(
              originalBeginRenderPass.call(this, desc) as Record<string, unknown>,
              desc?.label ?? passLabel,
            );
          };
        }

        const originalBeginComputePass = encoder['beginComputePass'];
        if (typeof originalBeginComputePass === 'function') {
          encoder['beginComputePass'] = function (desc?: { label?: string }) {
            return wrapComputePassEncoder(
              originalBeginComputePass.call(this, desc) as Record<string, unknown>,
              desc?.label ?? passLabel,
            );
          };
        }

        return encoder;
      };
    }

    const originalSubmit = gpuQueue.prototype['submit'];
    if (typeof originalSubmit === 'function') {
      gpuQueue.prototype['submit'] = function (...args: unknown[]) {
        const trace = state.commandTrace;
        if (trace) {
          trace.totalSubmissions += 1;
        }
        return originalSubmit.apply(this, args);
      };
    }

    state.hooksInstalled = true;
  }, captureCount);

  return async () => {
    await uninstallGPUCommandHook(page);
  };
}

export async function uninstallGPUCommandHook(page: WebGPUPageLike): Promise<void> {
  await page.evaluate(() => {
    const scope = globalThis as Record<string, unknown>;
    const state = scope['webgpuHookState'] as
      | {
          originalSubmit?: (...args: unknown[]) => unknown;
          originalCreateCommandEncoder?: (...args: unknown[]) => unknown;
          hooksInstalled?: boolean;
          commandTrace: unknown;
        }
      | undefined;
    const gpuDevice = scope['GPUDevice'] as { prototype?: Record<string, unknown> } | undefined;
    const gpuQueue = scope['GPUQueue'] as { prototype?: Record<string, unknown> } | undefined;

    if (!state?.hooksInstalled) return;

    if (gpuQueue?.prototype && state.originalSubmit) {
      gpuQueue.prototype['submit'] = state.originalSubmit;
    }
    if (gpuDevice?.prototype && state.originalCreateCommandEncoder) {
      gpuDevice.prototype['createCommandEncoder'] = state.originalCreateCommandEncoder;
    }
    state.commandTrace = null;
    state.hooksInstalled = false;
  });
}

export async function getGPUCommandTrace(page: WebGPUPageLike): Promise<GPUCommandTrace> {
  const trace = await page.evaluate<GPUCommandTrace | null>(() => {
    const state = (globalThis as { webgpuHookState?: { commandTrace?: unknown } }).webgpuHookState;
    const commandTrace = state?.commandTrace as
      | {
          commands?: GPUCommand[];
          totalSubmissions?: number;
          startTime?: number;
        }
      | undefined;

    if (!commandTrace) return null;

    return {
      commands: commandTrace.commands ?? [],
      totalSubmissions: commandTrace.totalSubmissions ?? 0,
      captureStartTime: commandTrace.startTime ?? 0,
      captureEndTime: performance.now(),
    };
  });

  return (
    trace ?? {
      commands: [],
      totalSubmissions: 0,
      captureStartTime: 0,
      captureEndTime: 0,
    }
  );
}

export function analyzeCommandTrace(trace: GPUCommandTrace): GPUCommandTrace & {
  inferredTypes: Array<{ command: GPUCommand; inferredType: 'render' | 'compute' | 'copy' }>;
} {
  const inferredTypes: Array<{ command: GPUCommand; inferredType: 'render' | 'compute' | 'copy' }> =
    [];

  for (let index = 0; index < trace.commands.length; index += 1) {
    const command = trace.commands[index]!;
    const nextCommand = trace.commands[index + 1];
    const gap = nextCommand ? nextCommand.timestamp - command.timestamp : 0;

    let inferredType: 'render' | 'compute' | 'copy' = 'render';
    if (gap > 50) {
      inferredType = 'compute';
    } else if (gap < 5) {
      inferredType = 'copy';
    }

    inferredTypes.push({ command, inferredType });
  }

  return { ...trace, inferredTypes };
}
