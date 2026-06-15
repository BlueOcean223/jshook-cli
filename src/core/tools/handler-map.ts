import type { ToolHandler } from './types';
import { buildHandlerMapFromRegistry, getAllToolNames } from './registry';
import type { ToolHandlerDeps } from './contracts';

export type ToolHandlerMapDependencies = ToolHandlerDeps;

/** Set of all tool names that have handler bindings, derived from registry. */
export function getHandledToolNames(): ReadonlySet<string> {
  return getAllToolNames();
}

/**
 * Create a handler map from registry registrations.
 * If selectedToolNames is provided, only those tools get handler entries.
 */
export function createToolHandlerMap(
  deps: ToolHandlerDeps,
  selectedToolNames?: ReadonlySet<string>,
): Record<string, ToolHandler> {
  return buildHandlerMapFromRegistry(deps, selectedToolNames);
}
