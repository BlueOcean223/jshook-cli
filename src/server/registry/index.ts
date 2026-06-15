export {
  buildAllTools,
  buildProfileDomains,
  buildToolDomainMap,
  buildToolGroups,
  ensureAllDomainsLoaded,
  ensureDomainLoaded,
  getAllDomains,
  getAllKnownDomains,
  getAllManifests,
  getAllRegistrations,
  getAllToolNames,
  getRegistrationByName,
  initRegistry,
} from '@core/tools/registry';
export type { DomainManifest, ToolHandlerDeps, ToolRegistration } from '@core/tools/contracts';
export type { ToolProfileId } from '@core/tools/types';

import type { ToolHandler } from '@server/types';
import type { ToolHandlerDeps } from '@core/tools/contracts';
import { buildHandlerMapFromRegistry as buildCoreHandlerMapFromRegistry } from '@core/tools/registry';

export function buildHandlerMapFromRegistry(
  deps: ToolHandlerDeps,
  selectedToolNames?: ReadonlySet<string>,
): Record<string, ToolHandler> {
  return buildCoreHandlerMapFromRegistry(deps, selectedToolNames) as unknown as Record<
    string,
    ToolHandler
  >;
}
