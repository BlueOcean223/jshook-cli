import { describe, expect, it, vi } from 'vitest';

import type { CoreContext, CoreLogger, CoreToolSummary } from '@core/context';
import { listWorkflows, runWorkflow } from '@core/workflows/registry';
import { getConfig } from '@utils/config';

function makeRuntime(options: { session?: string } = {}): CoreContext {
  const calls: Array<{ tool: string; args: Record<string, unknown> }> = [];
  const logger: CoreLogger = {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };
  return {
    config: getConfig(),
    profile: 'workflow',
    logger,
    ...(options.session ? { session: options.session } : {}),
    listTools: () => [],
    describeTool: () => null,
    describeToolAsync: async (): Promise<CoreToolSummary | null> => null,
    searchTools: async () => [],
    routeTools: async () => ({}),
    invokeTool: async (tool: string, args: Record<string, unknown>) => {
      calls.push({ tool, args });
      return { result: { tool, args } };
    },
    close: async () => undefined,
    calls,
  } as CoreContext & { calls: Array<{ tool: string; args: Record<string, unknown> }> };
}

describe('workflow registry', () => {
  it('lists browser.inspect as a stateful workflow', () => {
    expect(listWorkflows()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'browser.inspect',
          stateless: false,
        }),
        expect.objectContaining({
          name: 'network.capture',
          stateless: false,
        }),
        expect.objectContaining({
          name: 'debugger.snapshot',
          stateless: false,
        }),
      ]),
    );
  });

  it('requires daemon/session mode for browser.inspect', async () => {
    await expect(
      runWorkflow(makeRuntime(), 'browser.inspect', { url: 'https://example.com' }),
    ).rejects.toThrow('Workflow requires daemon/session mode: browser.inspect');
  });

  it('requires daemon/session mode for network.capture', async () => {
    await expect(
      runWorkflow(makeRuntime(), 'network.capture', { url: 'https://example.com' }),
    ).rejects.toThrow('Workflow requires daemon/session mode: network.capture');
  });

  it('requires daemon/session mode for debugger.snapshot', async () => {
    await expect(
      runWorkflow(makeRuntime(), 'debugger.snapshot', { url: 'https://example.com' }),
    ).rejects.toThrow('Workflow requires daemon/session mode: debugger.snapshot');
  });

  it('composes browser.inspect from daemon-backed browser tools', async () => {
    const runtime = makeRuntime({ session: 'inspect' }) as CoreContext & {
      calls: Array<{ tool: string; args: Record<string, unknown> }>;
    };

    const result = await runWorkflow(runtime, 'browser.inspect', {
      url: 'https://example.com',
      includeSource: true,
      timeout: 1500,
      waitUntil: 'domcontentloaded',
    });

    expect(runtime.calls).toEqual([
      {
        tool: 'browser_launch',
        args: { headless: true },
      },
      {
        tool: 'page_navigate',
        args: {
          url: 'https://example.com',
          waitUntil: 'domcontentloaded',
          timeout: 1500,
        },
      },
      { tool: 'browser_status', args: {} },
      { tool: 'get_all_scripts', args: { includeSource: true } },
    ]);
    expect(result).toEqual(
      expect.objectContaining({
        success: true,
        workflow: 'browser.inspect',
        url: 'https://example.com',
      }),
    );
  });

  it('composes network.capture from daemon-backed browser and network tools', async () => {
    const runtime = makeRuntime({ session: 'capture' }) as CoreContext & {
      calls: Array<{ tool: string; args: Record<string, unknown> }>;
    };

    const result = await runWorkflow(runtime, 'network.capture', {
      url: 'https://example.com',
      timeout: 2500,
      waitUntil: 'load',
      limit: 25,
      tail: 5,
      fields: ['url', 'method', 'status'],
      deduplicateUrls: true,
      enableExceptions: false,
    });

    expect(runtime.calls).toEqual([
      {
        tool: 'browser_launch',
        args: { headless: true },
      },
      {
        tool: 'network_monitor',
        args: { action: 'enable', enableExceptions: false },
      },
      {
        tool: 'page_navigate',
        args: {
          url: 'https://example.com',
          waitUntil: 'load',
          timeout: 2500,
          enableNetworkMonitoring: true,
        },
      },
      { tool: 'network_get_status', args: {} },
      {
        tool: 'network_get_requests',
        args: {
          limit: 25,
          tail: 5,
          fields: ['url', 'method', 'status'],
          deduplicateUrls: true,
          autoEnable: false,
        },
      },
      { tool: 'network_get_stats', args: {} },
    ]);
    expect(result).toEqual(
      expect.objectContaining({
        success: true,
        workflow: 'network.capture',
        url: 'https://example.com',
      }),
    );
  });

  it('composes debugger.snapshot from daemon-backed browser and debugger tools', async () => {
    const runtime = makeRuntime({ session: 'debugger' }) as CoreContext & {
      calls: Array<{ tool: string; args: Record<string, unknown> }>;
    };

    const result = await runWorkflow(runtime, 'debugger.snapshot', {
      url: 'https://example.com',
      includeSource: true,
      timeout: 3500,
      waitUntil: 'domcontentloaded',
    });

    expect(runtime.calls).toEqual([
      {
        tool: 'browser_launch',
        args: { headless: true },
      },
      {
        tool: 'debugger_lifecycle',
        args: { action: 'enable' },
      },
      {
        tool: 'page_navigate',
        args: {
          url: 'https://example.com',
          waitUntil: 'domcontentloaded',
          timeout: 3500,
        },
      },
      { tool: 'browser_status', args: {} },
      { tool: 'get_all_scripts', args: { includeSource: true } },
      { tool: 'debugger_get_paused_state', args: {} },
      { tool: 'breakpoint', args: { action: 'list' } },
      { tool: 'blackbox_list', args: {} },
    ]);
    expect(result).toEqual(
      expect.objectContaining({
        success: true,
        workflow: 'debugger.snapshot',
        url: 'https://example.com',
      }),
    );
  });
});
