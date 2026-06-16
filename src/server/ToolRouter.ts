/**
 * MCP-server compatibility adapter for the protocol-neutral core tool router.
 *
 * Business routing logic lives in `src/core/tools/router.ts`; this module only
 * preserves the legacy `@server/ToolRouter` import path and MCPServerContext
 * parameter types used by the server protocol layer and older tests.
 */
import {
  routeToolRequest as routeCoreToolRequest,
  describeTool as describeCoreTool,
  buildCallToolCommand,
  generateExampleArgs,
} from '@core/tools/router';
import type {
  RouterRequest,
  RouterResponse,
  WorkflowRule,
  RoutedWorkflowMatch,
  RoutingState,
} from '@core/tools/router';
import type { CoreRouterContext } from '@core/tools/router.types';
import type { ToolSearchEngine } from '@core/search/ToolSearchEngineImpl';
import type { MCPServerContext } from '@server/MCPServer.context';
import { ensureWorkflowsLoaded } from '@server/extensions/ExtensionManager';

export type { RouterRequest, RouterResponse, WorkflowRule, RoutedWorkflowMatch, RoutingState };
export { buildCallToolCommand, generateExampleArgs };

export async function routeToolRequest(
  request: RouterRequest,
  ctx: MCPServerContext,
  searchEngine: ToolSearchEngine,
): Promise<RouterResponse> {
  return routeCoreToolRequest(request, asCoreRouterContext(ctx), searchEngine);
}

export function asCoreRouterContext(ctx: MCPServerContext): CoreRouterContext {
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
    ensureWorkflowsLoaded: ctx.ensureWorkflowsLoaded
      ? ctx.ensureWorkflowsLoaded.bind(ctx)
      : () => ensureWorkflowsLoaded(ctx),
  };
}

export function describeTool(
  toolName: string,
  ctx: MCPServerContext,
): ReturnType<typeof describeCoreTool> {
  return describeCoreTool(toolName, asCoreRouterContext(ctx));
}
