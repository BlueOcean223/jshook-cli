import type { CoreTool } from '@core/tools/types';

export type { CoreDomainContext } from './context';
export type { DomainManifest, ToolHandlerDeps, ToolRegistration } from '@core/tools/contracts';
export {
  bindByDepKey,
  bindMethodByDepKey,
  defineMethodRegistrations,
  getDep,
} from '@core/tools/bind-helpers';
export { ensureBrowserCore } from './ensure-browser-core';

export function toolLookup<TTool extends CoreTool>(
  tools: readonly TTool[],
): (name: string) => TTool {
  const map = new Map(tools.map((tool) => [tool.name, tool]));
  return (name: string): TTool => {
    const tool = map.get(name);
    if (!tool) throw new Error(`[registry] Tool definition not found: "${name}"`);
    return tool;
  };
}
