import { describe, expect, it } from 'vitest';

import {
  getSearchEngine,
  recordRuntimeToolInvocation,
  type CoreSearchRuntimeContext,
} from '@core/search/runtime';
import { initRegistry } from '@core/tools/registry';
import type { CoreTool } from '@core/tools/types';

type RecencyRuntimeContext = CoreSearchRuntimeContext & {
  recentToolInvocations: Map<string, number>;
};

function tool(name: string): CoreTool {
  return {
    name,
    description: 'zzrecency marker probe',
    inputSchema: { type: 'object', properties: {} },
  };
}

function createCtx(): RecencyRuntimeContext {
  const alpha = tool('alpha_recent_probe');
  const beta = tool('beta_recent_probe');
  return {
    selectedTools: [],
    activatedToolNames: new Set<string>(),
    enabledDomains: new Set<string>(),
    baseTier: 'full',
    config: {
      search: {
        queryCategoryProfiles: [],
        cjkQueryAliases: [],
        intentToolBoostRules: [],
        vectorEnabled: false,
      },
    },
    extensionToolsByName: new Map([
      [alpha.name, { name: alpha.name, domain: 'extension-test', tool: alpha }],
      [beta.name, { name: beta.name, domain: 'extension-test', tool: beta }],
    ]),
    extensionWorkflowRuntimeById: new Map(),
    recentToolInvocations: new Map<string, number>(),
  };
}

async function searchProbeNames(ctx: CoreSearchRuntimeContext): Promise<string[]> {
  const engine = await getSearchEngine(ctx);
  return (
    await engine.search(
      'zzrecency marker',
      2,
      new Set<string>(),
      new Set<string>(['extension-test']),
      'full',
    )
  ).map((result) => result.name);
}

describe('search runtime recency', () => {
  it('replays runtime invocation recency when creating the search engine', async () => {
    await initRegistry('search');
    const ctx = createCtx();

    recordRuntimeToolInvocation(ctx, 'beta_recent_probe');

    await expect(searchProbeNames(ctx)).resolves.toEqual([
      'beta_recent_probe',
      'alpha_recent_probe',
    ]);
  });

  it('updates an already cached search engine after a runtime tool call', async () => {
    await initRegistry('search');
    const ctx = createCtx();

    await expect(searchProbeNames(ctx)).resolves.toEqual([
      'alpha_recent_probe',
      'beta_recent_probe',
    ]);

    recordRuntimeToolInvocation(ctx, 'beta_recent_probe');

    await expect(searchProbeNames(ctx)).resolves.toEqual([
      'beta_recent_probe',
      'alpha_recent_probe',
    ]);
  });
});
