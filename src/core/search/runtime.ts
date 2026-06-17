/**
 * Protocol-neutral search runtime helpers.
 *
 * Builds and caches the tool search engine from core registry/catalog state plus
 * optional extension/workflow records exposed by the current runtime context.
 */
import {
  allTools,
  getProfileDomains,
  getToolDomain,
  getToolsForProfile,
} from '@core/tools/catalog';
import type { CoreWorkflowRuntimeRecord } from '@core/tools/router.types';
import type { CoreTool, ToolProfileId } from '@core/tools/types';
import { ensureAllDomainsLoaded, getAllManifests, getAllRegistrations } from '@core/tools/registry';
import {
  SEARCH_RECENCY_TRACKER_MAX,
  SEARCH_RECENCY_WINDOW_MS,
  SEARCH_WORKFLOW_DOMAIN_BOOST_MULTIPLIER,
} from '@src/constants';
import { ToolSearchEngine } from './ToolSearchEngineImpl';

export interface CoreExtensionToolRecord {
  name: string;
  domain: string;
  tool: CoreTool;
}

export interface CoreSearchRuntimeContext {
  selectedTools: CoreTool[];
  activatedToolNames: Set<string>;
  enabledDomains: Set<string>;
  baseTier: ToolProfileId;
  config?: {
    search?: ConstructorParameters<typeof ToolSearchEngine>[4];
  };
  extensionToolsByName: Map<string, CoreExtensionToolRecord>;
  extensionWorkflowRuntimeById: Map<string, CoreWorkflowRuntimeRecord>;
  recentToolInvocations?: Map<string, number>;
}

// ── active-tool helpers ──

export function getActiveToolNames(ctx: CoreSearchRuntimeContext): Set<string> {
  const names = new Set(ctx.selectedTools.map((tool) => tool.name));
  for (const name of ctx.activatedToolNames) names.add(name);
  return names;
}

/**
 * Resolve domains visible to the caller under the current profile tier,
 * unioned with activated domains/tools and extension domains.
 */
export function getVisibleDomainsForTier(ctx: CoreSearchRuntimeContext): ReadonlySet<string> {
  const visible = new Set<string>(getProfileDomains(ctx.baseTier));
  for (const domain of ctx.enabledDomains) visible.add(domain);
  for (const record of ctx.extensionToolsByName.values()) {
    visible.add(record.domain);
  }
  for (const toolName of getActiveToolNames(ctx)) {
    const extensionDomain = ctx.extensionToolsByName.get(toolName)?.domain;
    if (extensionDomain) {
      visible.add(extensionDomain);
      continue;
    }
    const toolDomain = getToolDomain(toolName);
    if (toolDomain) visible.add(toolDomain);
  }
  return visible;
}

export function getVisibleToolNamesForTier(ctx: CoreSearchRuntimeContext): ReadonlySet<string> {
  const visible = new Set(getToolsForProfile(ctx.baseTier).map((tool) => tool.name));
  for (const name of ctx.activatedToolNames) visible.add(name);
  for (const tool of ctx.selectedTools) visible.add(tool.name);
  for (const record of ctx.extensionToolsByName.values()) {
    visible.add(record.name);
  }
  return visible;
}

export function getBaseTier(ctx: CoreSearchRuntimeContext): ToolProfileId {
  return ctx.baseTier;
}

export function getExtensionDomainMap(ctx: CoreSearchRuntimeContext): Map<string, string> {
  const map = new Map<string, string>();
  for (const record of ctx.extensionToolsByName.values()) {
    map.set(record.name, record.domain);
  }
  return map;
}

export async function getCombinedTools(ctx: CoreSearchRuntimeContext): Promise<typeof allTools> {
  await ensureAllDomainsLoaded();
  const tools = new Map(allTools.map((tool) => [tool.name, tool]));
  for (const record of ctx.extensionToolsByName.values()) {
    tools.set(record.name, record.tool);
  }
  return [...tools.values()];
}

export async function getToolByName(
  ctx: CoreSearchRuntimeContext,
): Promise<Map<string, (typeof allTools)[number]>> {
  return new Map((await getCombinedTools(ctx)).map((tool) => [tool.name, tool]));
}

// ── ToolSearchEngine build cache ──

interface CachedSearchEngine {
  signature: string;
  engine: ToolSearchEngine;
}

const searchEngineCache = new WeakMap<object, CachedSearchEngine>();

/** Collect per-tool scene keywords from all loaded domain manifests. */
function buildSceneKeywordsFromManifests(): ReadonlyMap<string, readonly string[]> {
  const map = new Map<string, readonly string[]>();
  for (const manifest of getAllManifests()) {
    if (!manifest.sceneKeywords) continue;
    for (const [toolName, keywords] of Object.entries(manifest.sceneKeywords)) {
      if (keywords.length > 0) {
        map.set(toolName, keywords);
      }
    }
  }
  return map;
}

/** Build a cache signature from inputs that affect ToolSearchEngine construction. */
export function buildSearchSignature(ctx: CoreSearchRuntimeContext): string {
  const extParts: string[] = [];
  for (const [name, record] of ctx.extensionToolsByName) {
    extParts.push(`${name}:${record.domain}`);
  }
  extParts.sort();

  return [ctx.extensionWorkflowRuntimeById.size, extParts.join('|')].join('::');
}

function pruneRecentToolInvocations(invocations: Map<string, number>, nowMs = Date.now()): void {
  if (SEARCH_RECENCY_WINDOW_MS > 0) {
    for (const [toolName, usedAtMs] of invocations) {
      if (nowMs - usedAtMs > SEARCH_RECENCY_WINDOW_MS) {
        invocations.delete(toolName);
      }
    }
  }

  while (invocations.size > SEARCH_RECENCY_TRACKER_MAX) {
    const oldest = invocations.keys().next().value;
    if (oldest === undefined) break;
    invocations.delete(oldest);
  }
}

function replayRecentToolInvocations(
  engine: ToolSearchEngine,
  invocations: ReadonlyMap<string, number>,
): void {
  for (const [toolName, usedAtMs] of invocations) {
    engine.recordRecentToolInvocation(toolName, usedAtMs);
  }
}

export function recordRuntimeToolInvocation(
  ctx: CoreSearchRuntimeContext & { recentToolInvocations: Map<string, number> },
  toolName: string,
  usedAtMs = Date.now(),
): void {
  ctx.recentToolInvocations.delete(toolName);
  ctx.recentToolInvocations.set(toolName, usedAtMs);
  pruneRecentToolInvocations(ctx.recentToolInvocations, usedAtMs);

  const cached = searchEngineCache.get(ctx);
  if (cached?.signature === buildSearchSignature(ctx)) {
    cached.engine.recordRecentToolInvocation(toolName, usedAtMs);
  }
}

export async function getSearchEngine(ctx: CoreSearchRuntimeContext): Promise<ToolSearchEngine> {
  await ensureAllDomainsLoaded();

  const signature = buildSearchSignature(ctx);
  const cached = searchEngineCache.get(ctx);
  if (cached?.signature === signature) return cached.engine;

  const tools = await getCombinedTools(ctx);
  const extensionDomains = getExtensionDomainMap(ctx);
  const domainScoreMultipliers = new Map<string, number>();
  const toolScoreMultipliers = new Map<string, number>();
  for (const record of ctx.extensionToolsByName.values()) {
    toolScoreMultipliers.set(record.name, 1.12);
  }
  if (ctx.extensionWorkflowRuntimeById.size > 0) {
    domainScoreMultipliers.set('workflow', SEARCH_WORKFLOW_DOMAIN_BOOST_MULTIPLIER);
    toolScoreMultipliers.set('run_extension_workflow', 1.35);
    toolScoreMultipliers.set('list_extension_workflows', 1.25);
  }

  const engine = new ToolSearchEngine(
    tools,
    extensionDomains,
    domainScoreMultipliers,
    toolScoreMultipliers,
    ctx.config?.search,
    buildSceneKeywordsFromManifests(),
  );
  if (ctx.recentToolInvocations) {
    pruneRecentToolInvocations(ctx.recentToolInvocations);
    replayRecentToolInvocations(engine, ctx.recentToolInvocations);
  }
  engine.extensionEtag = signature;
  searchEngineCache.set(ctx, { signature, engine });
  return engine;
}

// ── domain description ──

/** Generate domain summary description. */
export function buildDomainDescription(ctx: CoreSearchRuntimeContext): string {
  const groups: Record<string, number> = {};
  for (const r of getAllRegistrations()) {
    groups[r.domain!] = (groups[r.domain!] ?? 0) + 1;
  }
  for (const record of ctx.extensionToolsByName.values()) {
    groups[record.domain] = (groups[record.domain] ?? 0) + 1;
  }
  const loadedCount = getAllRegistrations().length;
  const extensionCount = ctx.extensionToolsByName.size;
  const totalTools = loadedCount + extensionCount;
  const domainCount = Object.keys(groups).length;

  const parts = Object.entries(groups)
    .toSorted((a, b) => b[1] - a[1])
    .map(([domain, count]) => `${domain} (${count})`)
    .join(' | ');

  return (
    `Search ${totalTools} tools across ${domainCount} capability domains. ` +
    `This includes built-in tools plus any loaded plugin/workflow tools (${extensionCount} currently loaded). ` +
    `In search-tier sessions, call this before assuming a capability is unavailable. ` +
    `Use tools describe for exact matches, or tools list --domain <domain> for a capability domain. ` +
    `Domains: ${parts}. ` +
    `Query tip: before searching, distill your intent into key concepts (action verb + target + domain). ` +
    `Pass distilled keywords, not full sentences — the search engine works on token matching, not semantic ` +
    `understanding.`
  );
}
