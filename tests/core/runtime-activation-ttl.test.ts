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

  it('reports sorted session diagnostics without invoking async status methods', async () => {
    const runtime = await createCoreRuntime({ profile: 'search' });
    const { ctx } = internals(runtime);
    const close = vi.fn();
    const getStatus = vi.fn(() => ({ pages: 1 }));
    const isEnabled = vi.fn(() => true);
    const circularStatus: Record<string, unknown> = { count: 1n };
    circularStatus.self = circularStatus;
    const getCircularStatus = vi.fn(() => circularStatus);
    const getBrokenStatus = vi.fn(() => {
      throw new Error('status failed');
    });
    let asyncStatusCalled = false;
    const getAsyncStatus = async () => {
      asyncStatusCalled = true;
      return { pending: true };
    };

    ctx.activatedToolNames.add('z_tool');
    ctx.activatedToolNames.add('a_tool');
    ctx.enabledDomains.clear();
    ctx.enabledDomains.add('z-domain');
    ctx.enabledDomains.add('a-domain');
    ctx.setDomainInstance('statusResource', { getStatus });
    ctx.setDomainInstance('closableResource', { close });
    ctx.setDomainInstance('enabledResource', { isEnabled });
    ctx.setDomainInstance('circularResource', { getStatus: getCircularStatus });
    ctx.setDomainInstance('brokenResource', { getStatus: getBrokenStatus });
    ctx.setDomainInstance('asyncStatusResource', { getStatus: getAsyncStatus });
    ctx.setDomainInstance('plainResource', { value: true });

    const diagnostics = runtime.getSessionDiagnostics();

    expect(diagnostics.activeToolNames).toEqual(['a_tool', 'z_tool']);
    expect(diagnostics.enabledDomains).toEqual(['a-domain', 'z-domain']);
    expect(diagnostics.resources).toEqual([
      {
        key: 'brokenResource',
        lifecycle: [],
        status: { error: 'status failed' },
      },
      {
        key: 'circularResource',
        lifecycle: [],
        status: {
          count: '1n',
          self: '[Circular]',
        },
      },
      {
        key: 'closableResource',
        lifecycle: ['close'],
      },
      {
        key: 'enabledResource',
        lifecycle: [],
        status: { enabled: true },
      },
      {
        key: 'statusResource',
        lifecycle: [],
        status: { pages: 1 },
      },
    ]);
    expect(getStatus).toHaveBeenCalledOnce();
    expect(isEnabled).toHaveBeenCalledOnce();
    expect(getCircularStatus).toHaveBeenCalledOnce();
    expect(getBrokenStatus).toHaveBeenCalledOnce();
    expect(asyncStatusCalled).toBe(false);
    expect(() => JSON.stringify(diagnostics)).not.toThrow();

    await runtime.close();
    expect(close).toHaveBeenCalledOnce();
  });

  it('reports proxy lifecycle diagnostics after lazy full-tier activation', async () => {
    const runtime = await createCoreRuntime({ profile: 'workflow' });

    try {
      const result = await runtime.invokeTool('proxy_status', {});
      expect(result.wasAutoActivated).toBe(true);
      expect(result.result).toMatchObject({
        success: true,
        running: false,
        capturedEntries: 0,
      });

      const diagnostics = runtime.getSessionDiagnostics();
      expect(diagnostics.activeToolNames).toContain('proxy_status');
      expect(diagnostics.enabledDomains).toContain('proxy');
      expect(diagnostics.resources).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            key: 'proxyHandlers',
            lifecycle: ['close'],
            status: expect.objectContaining({
              running: false,
              capturedEntries: 0,
            }),
          }),
        ]),
      );
    } finally {
      await runtime.close();
    }
  });

  it('degrades LLM naming when local runtime sampling is unavailable', async () => {
    const runtime = await createCoreRuntime({ profile: 'workflow' });

    try {
      const result = await runtime.invokeTool('llm_suggest_names', {
        code: 'var _0x1a = 42;',
        identifiers: ['_0x1a'],
      });

      expect(result.result).toMatchObject({
        success: false,
        error: 'Sampling not supported by this client',
      });
    } finally {
      await runtime.close();
    }
  });
});
