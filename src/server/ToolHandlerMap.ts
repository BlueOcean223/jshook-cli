import type { ToolHandler } from '@server/types';
import type { ToolHandlerDeps } from '@core/tools/contracts';
import {
  createToolHandlerMap as createCoreToolHandlerMap,
  getHandledToolNames,
} from '@core/tools/handler-map';

export type ToolHandlerMapDependencies = ToolHandlerDeps;
export { getHandledToolNames };

export function createToolHandlerMap(
  deps: ToolHandlerDeps,
  selectedToolNames?: ReadonlySet<string>,
): Record<string, ToolHandler> {
  return createCoreToolHandlerMap(deps, selectedToolNames) as unknown as Record<
    string,
    ToolHandler
  >;
}
