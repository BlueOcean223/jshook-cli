/**
 * MCP-server compatibility adapter for protocol-neutral core search helpers.
 *
 * Search engine construction/caching and domain visibility logic live in
 * `src/core/search/runtime.ts`. This module only preserves the legacy
 * `@server/MCPServer.search.helpers` API for MCP meta-tool handlers.
 */
import {
  buildDomainDescription as buildCoreDomainDescription,
  buildSearchSignature as buildCoreSearchSignature,
  getActiveToolNames as getCoreActiveToolNames,
  getBaseTier as getCoreBaseTier,
  getCombinedTools as getCoreCombinedTools,
  getExtensionDomainMap as getCoreExtensionDomainMap,
  getSearchEngine as getCoreSearchEngine,
  getToolByName as getCoreToolByName,
  getVisibleDomainsForTier as getCoreVisibleDomainsForTier,
  getVisibleToolNamesForTier as getCoreVisibleToolNamesForTier,
} from '@core/search/runtime';
import type { CoreSearchRuntimeContext } from '@core/search/runtime';
import type { ToolSearchEngine } from '@core/search/ToolSearchEngineImpl';
import type { MCPServerContext } from '@server/MCPServer.context';
import { allTools, getToolDomain } from '@core/tools/catalog';
import { getAllRegistrations } from '@core/tools/registry';
import { SEARCH_WORKFLOW_DOMAIN_BOOST_MULTIPLIER } from '@src/constants';

const coreSearchContextCache = new WeakMap<object, CoreSearchRuntimeContext>();

function asCoreSearchContext(ctx: MCPServerContext): CoreSearchRuntimeContext {
  const current = {
    ...ctx,
    selectedTools: ctx.selectedTools ?? [],
    activatedToolNames: ctx.activatedToolNames ?? new Set<string>(),
    enabledDomains: ctx.enabledDomains ?? new Set<string>(),
    baseTier: ctx.baseTier ?? 'workflow',
    config: ctx.config ?? {},
    extensionToolsByName: ctx.extensionToolsByName ?? new Map(),
    extensionWorkflowRuntimeById: ctx.extensionWorkflowRuntimeById ?? new Map(),
  } as CoreSearchRuntimeContext;

  const cached = coreSearchContextCache.get(ctx);
  if (cached) {
    Object.assign(cached, current);
    return cached;
  }

  coreSearchContextCache.set(ctx, current);
  return current;
}

export function getActiveToolNames(ctx: MCPServerContext): Set<string> {
  return getCoreActiveToolNames(asCoreSearchContext(ctx));
}

export function getVisibleDomainsForTier(ctx: MCPServerContext): ReadonlySet<string> {
  try {
    return getCoreVisibleDomainsForTier(asCoreSearchContext(ctx));
  } catch {
    const visible = new Set<string>(ctx.enabledDomains ?? []);
    for (const record of ctx.extensionToolsByName?.values?.() ?? []) visible.add(record.domain);
    for (const toolName of getActiveToolNames(ctx)) {
      const domain = ctx.extensionToolsByName?.get(toolName)?.domain ?? getToolDomain(toolName);
      if (domain) visible.add(domain);
    }
    return visible;
  }
}

export function getVisibleToolNamesForTier(ctx: MCPServerContext): ReadonlySet<string> {
  try {
    return getCoreVisibleToolNamesForTier(asCoreSearchContext(ctx));
  } catch {
    return new Set([
      ...(ctx.selectedTools ?? []).map((tool) => tool.name),
      ...(ctx.activatedToolNames ?? new Set<string>()),
      ...Array.from(ctx.extensionToolsByName?.keys?.() ?? []),
    ]);
  }
}

export function getBaseTier(ctx: MCPServerContext): MCPServerContext['baseTier'] {
  return getCoreBaseTier(asCoreSearchContext(ctx));
}

export function getExtensionDomainMap(ctx: MCPServerContext): Map<string, string> {
  return getCoreExtensionDomainMap(asCoreSearchContext(ctx));
}

export async function getCombinedTools(ctx: MCPServerContext): Promise<typeof allTools> {
  try {
    return (await getCoreCombinedTools(asCoreSearchContext(ctx))) as typeof allTools;
  } catch {
    const tools = new Map((allTools as typeof allTools).map((tool) => [tool.name, tool]));
    for (const record of ctx.extensionToolsByName?.values?.() ?? []) {
      tools.set(record.name, record.tool as (typeof allTools)[number]);
    }
    return [...tools.values()] as typeof allTools;
  }
}

export async function getToolByName(
  ctx: MCPServerContext,
): Promise<Map<string, (typeof allTools)[number]>> {
  try {
    return (await getCoreToolByName(asCoreSearchContext(ctx))) as Map<
      string,
      (typeof allTools)[number]
    >;
  } catch {
    return new Map((await getCombinedTools(ctx)).map((tool) => [tool.name, tool]));
  }
}

export function buildSearchSignature(ctx: MCPServerContext): string {
  return buildCoreSearchSignature(asCoreSearchContext(ctx));
}

interface CachedFallbackSearchEngine {
  signature: string;
  engine: ToolSearchEngine;
}

const fallbackSearchEngineCache = new WeakMap<object, CachedFallbackSearchEngine>();

export async function getSearchEngine(ctx: MCPServerContext): Promise<ToolSearchEngine> {
  try {
    return await getCoreSearchEngine(asCoreSearchContext(ctx));
  } catch {
    const signature = buildSearchSignature(ctx);
    const cached = fallbackSearchEngineCache.get(ctx);
    if (cached?.signature === signature) return cached.engine;

    const { ToolSearchEngine: CoreToolSearchEngine } =
      await import('@core/search/ToolSearchEngineImpl');
    const extensionDomains = getExtensionDomainMap(ctx);
    const domainScoreMultipliers = new Map<string, number>();
    const toolScoreMultipliers = new Map<string, number>();
    for (const record of ctx.extensionToolsByName?.values?.() ?? []) {
      toolScoreMultipliers.set(record.name, 1.12);
    }
    if ((ctx.extensionWorkflowRuntimeById?.size ?? 0) > 0) {
      domainScoreMultipliers.set('workflow', SEARCH_WORKFLOW_DOMAIN_BOOST_MULTIPLIER);
      toolScoreMultipliers.set('run_extension_workflow', 1.35);
      toolScoreMultipliers.set('list_extension_workflows', 1.25);
    }

    const engine = new CoreToolSearchEngine(
      await getCombinedTools(ctx),
      extensionDomains,
      domainScoreMultipliers,
      toolScoreMultipliers,
      ctx.config.search,
    ) as unknown as ToolSearchEngine;
    engine.extensionEtag = signature;
    fallbackSearchEngineCache.set(ctx, { signature, engine });
    return engine;
  }
}

export function buildDomainDescription(ctx: MCPServerContext): string {
  try {
    return buildCoreDomainDescription(asCoreSearchContext(ctx)).replace(
      'Use tools describe for exact matches, or tools list --domain <domain> for a capability domain.',
      'Use activate_tools for exact matches, activate_domain for an entire domain.',
    );
  } catch {
    const groups: Record<string, number> = {};
    try {
      for (const registration of getAllRegistrations()) {
        const domain = registration.domain ?? getToolDomain(registration.tool.name) ?? 'unknown';
        groups[domain] = (groups[domain] ?? 0) + 1;
      }
    } catch {
      for (const tool of ctx.selectedTools ?? []) {
        const domain = getToolDomain(tool.name) ?? 'unknown';
        groups[domain] = (groups[domain] ?? 0) + 1;
      }
    }
    for (const record of ctx.extensionToolsByName?.values?.() ?? []) {
      groups[record.domain] = (groups[record.domain] ?? 0) + 1;
    }

    const builtInCount = Object.values(groups).reduce((sum, count) => sum + count, 0);
    const extensionCount = ctx.extensionToolsByName?.size ?? 0;
    const totalTools = builtInCount;
    const domainCount = Object.keys(groups).length;
    const parts = Object.entries(groups)
      .toSorted((a, b) => b[1] - a[1])
      .map(([domain, count]) => `${domain} (${count})`)
      .join(' | ');

    return (
      `Search ${totalTools} tools across ${domainCount} capability domains. ` +
      `This includes built-in tools plus any loaded plugin/workflow tools (${extensionCount} currently loaded). ` +
      `In search-tier sessions, call this before assuming a capability is unavailable. ` +
      `Use activate_tools for exact matches, activate_domain for an entire domain. ` +
      `Domains: ${parts}. ` +
      `Query tip: before searching, distill your intent into key concepts (action verb + target + domain). ` +
      `Pass distilled keywords, not full sentences — the search engine works on token matching, not semantic understanding.`
    );
  }
}
