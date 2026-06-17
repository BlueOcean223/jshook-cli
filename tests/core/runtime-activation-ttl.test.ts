import { describe, expect, it, vi } from 'vitest';

import { createCoreRuntime, type LocalCoreRuntime } from '@core/runtime';
import type { ToolArgs, ToolResponse } from '@core/tools/types';

interface RuntimeInternals {
  ctx: {
    activatedToolNames: Set<string>;
    activatedRegisteredTools: Map<string, { remove: () => void }>;
    domainTtlEntries: Map<string, { domain: string | null; expiresAtMs: number }>;
    domainInstanceMap: Map<string, unknown>;
    enabledDomains: Set<string>;
    setDomainInstance(key: string, value: unknown): void;
    router: {
      addHandlers(handlers: Record<string, (args: ToolArgs) => Promise<ToolResponse>>): void;
      has(toolName: string): boolean;
    };
  };
}

function internals(runtime: LocalCoreRuntime): RuntimeInternals {
  return runtime as unknown as RuntimeInternals;
}

describe('LocalCoreRuntime activation TTL', () => {
  it('prunes expired auto-activated tools before runtime operations', async () => {
    const runtime = await createCoreRuntime({ profile: 'search' });
    const { ctx } = internals(runtime);
    const remove = vi.fn();

    ctx.activatedToolNames.add('adb_device_list');
    ctx.activatedRegisteredTools.set('adb_device_list', { remove });
    ctx.domainTtlEntries.set('adb_device_list', {
      domain: 'adb-bridge',
      expiresAtMs: Date.now() - 1,
    });
    ctx.enabledDomains.add('adb-bridge');
    ctx.router.addHandlers({
      adb_device_list: async () => ({ content: [{ type: 'text', text: '{}' }] }),
    });

    expect(ctx.router.has('adb_device_list')).toBe(true);
    expect(ctx.enabledDomains.has('adb-bridge')).toBe(true);

    runtime.listTools();

    expect(ctx.activatedToolNames.has('adb_device_list')).toBe(false);
    expect(ctx.activatedRegisteredTools.has('adb_device_list')).toBe(false);
    expect(ctx.domainTtlEntries.has('adb_device_list')).toBe(false);
    expect(ctx.router.has('adb_device_list')).toBe(false);
    expect(ctx.enabledDomains.has('adb-bridge')).toBe(false);
    expect(remove).toHaveBeenCalledOnce();
  });

  it('keeps non-expired auto-activated tools active', async () => {
    const runtime = await createCoreRuntime({ profile: 'search' });
    const { ctx } = internals(runtime);
    const remove = vi.fn();

    ctx.activatedToolNames.add('adb_device_list');
    ctx.activatedRegisteredTools.set('adb_device_list', { remove });
    ctx.domainTtlEntries.set('adb_device_list', {
      domain: 'adb-bridge',
      expiresAtMs: Date.now() + 60_000,
    });
    ctx.enabledDomains.add('adb-bridge');
    ctx.router.addHandlers({
      adb_device_list: async () => ({ content: [{ type: 'text', text: '{}' }] }),
    });

    runtime.listTools();

    expect(ctx.activatedToolNames.has('adb_device_list')).toBe(true);
    expect(ctx.domainTtlEntries.has('adb_device_list')).toBe(true);
    expect(ctx.router.has('adb_device_list')).toBe(true);
    expect(ctx.enabledDomains.has('adb-bridge')).toBe(true);
    expect(remove).not.toHaveBeenCalled();
  });

  it('closes runtime domain resources once and releases references', async () => {
    const runtime = await createCoreRuntime({ profile: 'search' });
    const { ctx } = internals(runtime);
    const disposable = { dispose: vi.fn().mockResolvedValue(undefined) };
    const closable = { close: vi.fn().mockResolvedValue(undefined) };
    const shutdownable = { shutdown: vi.fn().mockResolvedValue(undefined) };

    ctx.setDomainInstance('snapshotScheduler', disposable);
    ctx.setDomainInstance('duplicateSchedulerRef', disposable);
    ctx.setDomainInstance('collector', closable);
    ctx.setDomainInstance('workerPool', shutdownable);

    await runtime.close();
    await runtime.close();

    expect(disposable.dispose).toHaveBeenCalledOnce();
    expect(closable.close).toHaveBeenCalledOnce();
    expect(shutdownable.shutdown).toHaveBeenCalledOnce();
    expect(ctx.domainInstanceMap.size).toBe(0);
  });
});
