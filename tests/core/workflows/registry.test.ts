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
        expect.objectContaining({
          name: 'proxy.capture',
          stateless: false,
        }),
        expect.objectContaining({
          name: 'reverse.session',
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

  it('requires daemon/session mode for proxy.capture', async () => {
    await expect(runWorkflow(makeRuntime(), 'proxy.capture', {})).rejects.toThrow(
      'Workflow requires daemon/session mode: proxy.capture',
    );
  });

  it('requires daemon/session mode for reverse.session', async () => {
    await expect(runWorkflow(makeRuntime(), 'reverse.session', { action: 'list' })).rejects.toThrow(
      'Workflow requires daemon/session mode: reverse.session',
    );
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

  it('composes proxy.capture from daemon-backed proxy tools', async () => {
    const runtime = makeRuntime({ session: 'proxy' }) as CoreContext & {
      calls: Array<{ tool: string; args: Record<string, unknown> }>;
    };

    const result = await runWorkflow(runtime, 'proxy.capture', {
      port: 9090,
      useHttps: false,
      clearBefore: true,
      urlFilter: 'api',
      includeCa: true,
      stopAfter: true,
    });

    expect(runtime.calls).toEqual([
      { tool: 'proxy_status', args: {} },
      { tool: 'proxy_start', args: { port: 9090, useHttps: false } },
      { tool: 'proxy_clear_logs', args: {} },
      {
        tool: 'proxy_add_rule',
        args: { action: 'forward', method: 'ANY', urlPattern: '.*' },
      },
      { tool: 'proxy_status', args: {} },
      { tool: 'proxy_get_requests', args: { urlFilter: 'api' } },
      { tool: 'proxy_export_ca', args: {} },
      { tool: 'proxy_stop', args: {} },
    ]);
    expect(result).toEqual(
      expect.objectContaining({
        success: true,
        workflow: 'proxy.capture',
        port: 9090,
      }),
    );
  });

  it('composes reverse.session create and run through the reverse_session tool', async () => {
    const runtime = makeRuntime({ session: 'reverse' }) as CoreContext & {
      calls: Array<{ tool: string; args: Record<string, unknown> }>;
    };
    runtime.invokeTool = async (tool: string, args: Record<string, unknown>) => {
      runtime.calls.push({ tool, args });
      if (args.action === 'create') {
        return { result: { success: true, session: { sessionId: 'rev_1' } } };
      }
      return { result: { success: true, action: args.action } };
    };

    const result = await runWorkflow(runtime, 'reverse.session', {
      action: 'create',
      platform: 'android',
      packageName: 'com.example.app',
      maxSteps: 2,
      includeResults: true,
      runAfterCreate: true,
    });

    expect(runtime.calls).toEqual([
      {
        tool: 'reverse_session',
        args: {
          action: 'create',
          platform: 'android',
          packageName: 'com.example.app',
        },
      },
      {
        tool: 'reverse_session',
        args: {
          action: 'run',
          sessionId: 'rev_1',
          maxSteps: 2,
          includeResults: true,
        },
      },
    ]);
    expect(result).toEqual(
      expect.objectContaining({
        success: true,
        workflow: 'reverse.session',
        action: 'create+run',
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
