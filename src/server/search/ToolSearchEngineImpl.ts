/**
 * Backward-compatible server import path for the core ToolSearchEngine.
 *
 * The search implementation lives in `src/core/search/ToolSearchEngineImpl.ts`.
 * This wrapper only preserves the legacy constructor defaults that read the
 * server ToolCatalog import path (useful for older tests and adapters).
 */
import {
  ToolSearchEngine as CoreToolSearchEngine,
  type ToolSearchResult,
} from '@core/search/ToolSearchEngineImpl';
import type { CoreTool, ToolProfileId } from '@core/tools/types';
import type { SearchConfig } from '@internal-types/config';
import { allTools, getToolDomain } from '@server/ToolCatalog';

export type { ToolSearchResult };
export type ToolProfile = ToolProfileId;

function buildDomainOverrides(tools: readonly CoreTool[]): ReadonlyMap<string, string> {
  const overrides = new Map<string, string>();
  for (const tool of tools) {
    try {
      overrides.set(tool.name, getToolDomain(tool.name) ?? '');
    } catch {
      // Legacy tests may instantiate the deprecated server wrapper before the
      // core registry is initialised. An empty override means "no domain" and
      // prevents the core engine from falling back to registry lookup.
      overrides.set(tool.name, '');
    }
  }
  return overrides;
}

export class ToolSearchEngine extends CoreToolSearchEngine {
  constructor(
    tools?: CoreTool[],
    domainOverrides?: ReadonlyMap<string, string>,
    domainScoreMultipliers?: ReadonlyMap<string, number>,
    toolScoreMultipliers?: ReadonlyMap<string, number>,
    searchConfig?: SearchConfig,
    sceneKeywords?: ReadonlyMap<string, readonly string[]>,
  ) {
    const source = tools ?? (allTools as CoreTool[]);
    super(
      source,
      domainOverrides ?? buildDomainOverrides(source),
      domainScoreMultipliers,
      toolScoreMultipliers,
      searchConfig,
      sceneKeywords,
    );
  }
}
