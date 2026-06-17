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
      ]),
    );
  });

  it('requires daemon/session mode for browser.inspect', async () => {
    await expect(
      runWorkflow(makeRuntime(), 'browser.inspect', { url: 'https://example.com' }),
    ).rejects.toThrow('Workflow requires daemon/session mode: browser.inspect');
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
});
