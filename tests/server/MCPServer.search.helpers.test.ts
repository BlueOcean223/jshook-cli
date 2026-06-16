import { beforeEach, describe, expect, it, vi } from 'vitest';

function tool(name: string, description = `desc_${name}`) {
  return {
    name,
    description,
    inputSchema: { type: 'object', properties: {} },
  };
}

const coreMocks = vi.hoisted(() => ({
  getActiveToolNames: vi.fn((ctx: any) => new Set(ctx.mockActive ?? [])),
  getVisibleDomainsForTier: vi.fn((ctx: any) => new Set(ctx.mockVisible ?? [])),
  getVisibleToolNamesForTier: vi.fn((ctx: any) => new Set(ctx.mockVisibleTools ?? [])),
  getBaseTier: vi.fn((ctx: any) => ctx.baseTier),
  getExtensionDomainMap: vi.fn((ctx: any) => new Map(ctx.mockExtensionDomains ?? [])),
  getCombinedTools: vi.fn(async (ctx: any) => ctx.mockCombinedTools ?? []),
  getToolByName: vi.fn(async (ctx: any) => new Map(ctx.mockToolByName ?? [])),
  buildSearchSignature: vi.fn((ctx: any) => ctx.mockSignature ?? 'signature'),
  getSearchEngine: vi.fn(async (ctx: any) => ctx.mockEngine ?? { kind: 'engine' }),
  buildDomainDescription: vi.fn((ctx: any) => ctx.mockDescription ?? 'description'),
}));

vi.mock('@core/search/runtime', () => coreMocks);

import {
  buildDomainDescription,
  buildSearchSignature,
  getActiveToolNames,
  getBaseTier,
  getCombinedTools,
  getExtensionDomainMap,
  getSearchEngine,
  getToolByName,
  getVisibleDomainsForTier,
  getVisibleToolNamesForTier,
} from '@server/MCPServer.search.helpers';

function createCtx(overrides: Record<string, unknown> = {}) {
  return {
    selectedTools: [tool('browser_launch')],
    activatedToolNames: new Set<string>(['network_get_requests']),
    extensionToolsByName: new Map(),
    extensionWorkflowRuntimeById: new Map(),
    enabledDomains: new Set<string>(),
    baseTier: 'search',
    config: { search: { vectorEnabled: false } },
    ...overrides,
  } as any;
}

describe('MCPServer.search.helpers adapter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('forwards active/visible/base-tier helpers to core search runtime', () => {
    const ctx = createCtx({
      mockActive: ['browser_launch', 'network_get_requests'],
      mockVisible: ['browser', 'network'],
      mockVisibleTools: ['browser_launch'],
    });

    expect(getActiveToolNames(ctx)).toEqual(new Set(['browser_launch', 'network_get_requests']));
    expect(getVisibleDomainsForTier(ctx)).toEqual(new Set(['browser', 'network']));
    expect(getVisibleToolNamesForTier(ctx)).toEqual(new Set(['browser_launch']));
    expect(getBaseTier(ctx)).toBe('search');
    expect(coreMocks.getActiveToolNames).toHaveBeenCalledWith(
      expect.objectContaining({ baseTier: 'search' }),
    );
  });

  it('forwards extension and tool lookup helpers to core search runtime', async () => {
    const extensionTool = tool('custom_tool', 'Custom workflow tool');
    const ctx = createCtx({
      mockExtensionDomains: [['custom_tool', 'workflow']],
      mockCombinedTools: [extensionTool],
      mockToolByName: [['custom_tool', extensionTool]],
    });

    expect(getExtensionDomainMap(ctx)).toEqual(new Map([['custom_tool', 'workflow']]));
    expect(await getCombinedTools(ctx)).toEqual([extensionTool]);
    expect(await getToolByName(ctx)).toEqual(new Map([['custom_tool', extensionTool]]));
  });

  it('forwards signature, engine, and domain description helpers', async () => {
    const engine = { kind: 'engine' };
    const ctx = createCtx({
      mockSignature: '2::a_tool:browser|z_tool:workflow',
      mockEngine: engine,
      mockDescription: 'Search 5 tools across 3 capability domains.',
    });

    expect(buildSearchSignature(ctx)).toBe('2::a_tool:browser|z_tool:workflow');
    expect(await getSearchEngine(ctx)).toBe(engine);
    expect(buildDomainDescription(ctx)).toBe('Search 5 tools across 3 capability domains.');
  });
});
