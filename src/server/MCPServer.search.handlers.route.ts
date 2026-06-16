/**
 * Handlers for route_tool and describe_tool meta-tools.
 */
import { asTextResponse } from '@server/domains/shared/response';
import type { MCPServerContext } from '@server/MCPServer.context';
import type { ToolResponse } from '@server/types';
import { routeToolRequest, describeTool, generateExampleArgs } from '@core/tools/router';
import type { RouterResponse } from '@core/tools/router';
import { activateToolNames } from '@server/MCPServer.search.handlers.activate';
import { handleActivateDomain } from '@server/MCPServer.search.handlers.domain';
import { getSearchEngine } from '@server/MCPServer.search.helpers';
import { ACTIVATION_TTL_MINUTES } from '@src/constants';

function buildMcpCallToolCommand(
  name: string,
  schema: RouterResponse['recommendations'][number]['inputSchema'],
): string {
  return `call_tool({ name: ${JSON.stringify(name)}, args: ${JSON.stringify(generateExampleArgs(schema))} })`;
}

function extractDescribeCommandToolNames(command: string): string[] {
  const names: string[] = [];
  for (const match of command.matchAll(
    /jshook tools describe\s+("(?:\\.|[^"\\])*"|[^\s]+)\s+--json/g,
  )) {
    const raw = match[1];
    if (!raw) continue;
    if (raw.startsWith('"')) {
      try {
        names.push(JSON.parse(raw) as string);
        continue;
      } catch {
        /* fall through with raw token */
      }
    }
    names.push(raw);
  }
  return names;
}

function populateProtocolCommands(response: RouterResponse): RouterResponse {
  const inactiveRecommendationNames = response.recommendations
    .filter((recommendation) => !recommendation.isActive)
    .map((recommendation) => recommendation.name);

  return {
    ...response,
    recommendations: response.recommendations.map((recommendation) => ({
      ...recommendation,
      activationCommand: recommendation.isActive
        ? recommendation.activationCommand
        : `activate_tools with names: [${JSON.stringify(recommendation.name)}]`,
      callCommand: buildMcpCallToolCommand(recommendation.name, recommendation.inputSchema),
    })),
    nextActions: response.nextActions.map((action) => {
      if (action.action !== 'activate') return action;
      const names = action.toolName
        ? [action.toolName]
        : extractDescribeCommandToolNames(action.command);
      const activationNames = names.length > 0 ? names : inactiveRecommendationNames;
      return {
        ...action,
        command: `activate_tools with names: [${activationNames.map((name) => JSON.stringify(name)).join(', ')}]`,
        description: action.description
          .replace(/^Inspect /, 'Activate ')
          .replace(' workflow runner schema for ', ' workflow runner for '),
      };
    }),
  };
}

// ── route_tool handler ──

export async function handleRouteTool(
  ctx: MCPServerContext,
  args: Record<string, unknown>,
): Promise<ToolResponse> {
  const task = args.task as string;
  // Defensively parse context: accept stringified JSON objects from MCP clients that
  // serialize arguments as JSON strings.
  let rawContext = args.context;
  if (typeof rawContext === 'string' && rawContext.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(rawContext);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        rawContext = parsed;
      }
    } catch {
      /* malformed JSON — fall through with original value */
    }
  }
  const context = rawContext as
    | {
        preferredDomain?: string;
        autoActivate?: boolean;
        maxRecommendations?: number;
      }
    | undefined;

  if (!task || typeof task !== 'string') {
    return asTextResponse(
      JSON.stringify({ success: false, error: 'task must be a non-empty string' }),
    );
  }

  const engine = await getSearchEngine(ctx);
  // SECURITY: Default autoActivate to false to prevent privilege escalation.
  // Previously defaulted to true, allowing prompt injection to activate powerful tools.
  const autoActivate = context?.autoActivate === true;
  let response = populateProtocolCommands(await routeToolRequest({ task, context }, ctx, engine));

  if (autoActivate) {
    const inactiveRecs = response.recommendations.filter(
      (recommendation) => !recommendation.isActive,
    );

    if (inactiveRecs.length > 0) {
      // Collect unique domains from inactive recommendations
      const domainsToActivate = new Set<string>();
      const toolsWithoutDomain: string[] = [];

      for (const rec of inactiveRecs) {
        if (rec.domain && !ctx.enabledDomains.has(rec.domain)) {
          domainsToActivate.add(rec.domain);
        } else if (!rec.domain) {
          toolsWithoutDomain.push(rec.name);
        }
      }

      let activated = false;

      // Activate entire domains with TTL
      for (const domain of domainsToActivate) {
        try {
          await handleActivateDomain(ctx, {
            domain,
            ttlMinutes: ACTIVATION_TTL_MINUTES,
          });
          activated = true;
        } catch {
          // Fall through to individual activation
        }
      }

      // For tools without a domain or already-enabled domains, activate individually
      const remainingInactive = inactiveRecs
        .filter((rec) => !domainsToActivate.has(rec.domain ?? ''))
        .map((rec) => rec.name);

      if (remainingInactive.length > 0 || toolsWithoutDomain.length > 0) {
        const names = [...new Set([...remainingInactive, ...toolsWithoutDomain])];
        const activation = await activateToolNames(ctx, names);
        if (activation.activated.length > 0) {
          activated = true;
        }
      }

      if (activated) {
        response = populateProtocolCommands(
          await routeToolRequest(
            { task, context: { ...context, autoActivate: false } },
            ctx,
            engine,
          ),
        );
        response.autoActivated = true;
        response.activatedNames = inactiveRecs
          .map((r) => r.name)
          .filter((name) => ctx.activatedToolNames.has(name));
        // Append call_tool fallback hint for clients that do not support tools/list_changed
        response.callToolHint =
          'Tools were auto-activated but may not appear in your tool list. ' +
          'Use call_tool({ name: "<tool_name>", args: {...} }) to invoke them directly.';
      }
    }
  }

  return asTextResponse(JSON.stringify(response, null, 2));
}

// ── describe_tool handler ──

export async function handleDescribeTool(
  ctx: MCPServerContext,
  args: Record<string, unknown>,
): Promise<ToolResponse> {
  const name = args.name as string;

  if (!name || typeof name !== 'string') {
    return asTextResponse(
      JSON.stringify({ success: false, error: 'name must be a non-empty string' }),
    );
  }

  const toolInfo = describeTool(name, ctx);

  if (!toolInfo) {
    return asTextResponse(JSON.stringify({ success: false, error: `Tool not found: ${name}` }));
  }

  return asTextResponse(JSON.stringify({ success: true, tool: toolInfo }, null, 2));
}
