/**
 * ToolRouter.renderer - Recommendation text rendering, command building,
 * and example argument generation.
 */

import type { CoreTool } from './types';
import type { CoreRouterContext } from './router.types';
import { normalizeToolName } from './names';
import { getToolInputSchema, getToolDescription } from './router.probe';

// ── Example Args Generator ──

export function generateExampleArgs(schema: CoreTool['inputSchema']): Record<string, unknown> {
  if (schema?.type !== 'object' || !schema.properties) {
    return {};
  }

  const example: Record<string, unknown> = {};
  const required = new Set<string>(
    Array.isArray(schema.required) ? (schema.required as string[]) : [],
  );

  for (const [key, prop] of Object.entries(schema.properties as Record<string, unknown>)) {
    const propSchema = prop as Record<string, unknown>;
    if (!required.has(key) && propSchema.default === undefined) {
      continue;
    }

    if (propSchema.default !== undefined) {
      example[key] = propSchema.default;
    } else if (propSchema.enum && Array.isArray(propSchema.enum) && propSchema.enum.length > 0) {
      example[key] = propSchema.enum[0];
    } else if (propSchema.type === 'string') {
      example[key] = `<${key}>`;
    } else if (propSchema.type === 'number' || propSchema.type === 'integer') {
      example[key] = 0;
    } else if (propSchema.type === 'boolean') {
      example[key] = false;
    } else if (propSchema.type === 'array') {
      example[key] = [];
    } else if (propSchema.type === 'object') {
      example[key] = {};
    }
  }

  return example;
}

// ── CLI Call Command Builder ──

export function buildCallToolCommand(toolName: string, schema: CoreTool['inputSchema']): string {
  void schema;
  return `jshook-cli tools call ${formatCliToolArg(toolName)} --args-file args.json --json`;
}

export function buildDescribeToolCommand(toolName: string): string {
  return `jshook-cli tools describe ${formatCliToolArg(toolName)} --json`;
}

function formatCliToolArg(value: string): string {
  return /^[A-Za-z0-9_.:-]+$/.test(value) ? value : JSON.stringify(value);
}

// ── Describe Tool Utility ──

export function describeTool(
  toolName: string,
  ctx: CoreRouterContext,
): { name: string; description: string; inputSchema: CoreTool['inputSchema'] } | null {
  const canonicalName = normalizeToolName(toolName);
  const schema = getToolInputSchema(canonicalName, ctx);
  if (!schema) {
    return null;
  }

  return {
    name: canonicalName,
    description: getToolDescription(canonicalName, ctx),
    inputSchema: schema,
  };
}
