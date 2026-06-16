/**
 * MCP-server compatibility adapter for core router probe helpers.
 */
import {
  getAllToolsByName as getCoreAllToolsByName,
  getToolInputSchema as getCoreToolInputSchema,
  getToolDescription as getCoreToolDescription,
  isToolActive as isCoreToolActive,
  getAvailableToolNames as getCoreAvailableToolNames,
  getToolDomainFromContext as getCoreToolDomainFromContext,
  probeActivePage as probeCoreActivePage,
  probeNetworkEnabled as probeCoreNetworkEnabled,
  probeCapturedRequests as probeCoreCapturedRequests,
  getRoutingState as getCoreRoutingState,
} from '@core/tools/router.probe';
import type { RoutingState } from '@core/tools/router.probe';
import type { CoreRouterContext } from '@core/tools/router.types';
import type { CoreTool } from '@core/tools/types';
import type { MCPServerContext } from '@server/MCPServer.context';

export type { RoutingState };
export const getAllToolsByName = getCoreAllToolsByName;

function asCoreRouterContext(ctx: MCPServerContext): CoreRouterContext {
  return {
    ...ctx,
    selectedTools: ctx.selectedTools ?? [],
    activatedToolNames: ctx.activatedToolNames ?? new Set<string>(),
    enabledDomains: ctx.enabledDomains ?? new Set<string>(),
    baseTier: ctx.baseTier ?? 'workflow',
    config: (ctx.config ?? {}) as unknown as Record<string, unknown>,
    extensionToolsByName: ctx.extensionToolsByName ?? new Map(),
    metaToolsByName: ctx.metaToolsByName ?? new Map(),
    extensionWorkflowsById: ctx.extensionWorkflowsById ?? new Map(),
    extensionWorkflowRuntimeById: ctx.extensionWorkflowRuntimeById ?? new Map(),
    pageController: ctx.pageController,
    consoleMonitor: ctx.consoleMonitor,
    ensureWorkflowsLoaded: ctx.ensureWorkflowsLoaded?.bind(ctx),
  };
}

export function getToolInputSchema(
  toolName: string,
  ctx: MCPServerContext,
): CoreTool['inputSchema'] | undefined {
  return getCoreToolInputSchema(toolName, asCoreRouterContext(ctx));
}

export function getToolDescription(toolName: string, ctx: MCPServerContext): string {
  return getCoreToolDescription(toolName, asCoreRouterContext(ctx));
}

export function isToolActive(toolName: string, ctx: MCPServerContext): boolean {
  return isCoreToolActive(toolName, asCoreRouterContext(ctx));
}

export function getAvailableToolNames(ctx: MCPServerContext): Set<string> {
  return getCoreAvailableToolNames(asCoreRouterContext(ctx));
}

export function getToolDomainFromContext(toolName: string, ctx: MCPServerContext): string | null {
  return getCoreToolDomainFromContext(toolName, asCoreRouterContext(ctx));
}

export async function probeActivePage(ctx: MCPServerContext): Promise<boolean> {
  return probeCoreActivePage(asCoreRouterContext(ctx));
}

export function probeNetworkEnabled(ctx: MCPServerContext): boolean {
  return probeCoreNetworkEnabled(asCoreRouterContext(ctx));
}

export function probeCapturedRequests(ctx: MCPServerContext): number {
  return probeCoreCapturedRequests(asCoreRouterContext(ctx));
}

export async function getRoutingState(ctx: MCPServerContext): Promise<RoutingState> {
  return getCoreRoutingState(asCoreRouterContext(ctx));
}
