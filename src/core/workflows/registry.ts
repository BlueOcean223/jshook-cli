import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { CoreContext } from '@core/context';

export interface WorkflowDefinition {
  name: string;
  description: string;
  stateless: boolean;
  inputSchema: Record<string, unknown>;
  run(ctx: CoreContext, args: Record<string, unknown>): Promise<unknown>;
}

interface SourcePayload {
  code: string;
  source: {
    kind: 'inline' | 'file' | 'url';
    value: string;
  };
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function isUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

async function readSource(args: Record<string, unknown>): Promise<SourcePayload> {
  const inlineCode = asString(args.code);
  if (inlineCode !== undefined) {
    return { code: inlineCode, source: { kind: 'inline', value: 'code' } };
  }

  const explicitUrl = asString(args.url);
  const explicitFile = asString(args.file);
  const input = asString(args.input) ?? asString(args.source) ?? asString(args.path);
  const source = explicitUrl ?? explicitFile ?? input;

  if (!source) {
    throw new Error('Workflow input must include one of: code, input, file, url');
  }

  if (explicitUrl || isUrl(source)) {
    const response = await fetch(source);
    if (!response.ok) {
      throw new Error(`Failed to fetch ${source}: HTTP ${response.status}`);
    }
    return {
      code: await response.text(),
      source: { kind: 'url', value: source },
    };
  }

  const filePath = resolve(source);
  return {
    code: await readFile(filePath, 'utf8'),
    source: { kind: 'file', value: filePath },
  };
}

function unwrapInvocation(value: unknown): unknown {
  if (value && typeof value === 'object' && 'result' in value) {
    return (value as { result: unknown }).result;
  }
  return value;
}

function findCode(value: unknown): string | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  for (const key of ['code', 'deobfuscatedCode', 'output', 'result']) {
    const candidate = record[key];
    if (typeof candidate === 'string' && candidate.length > 0) return candidate;
  }
  for (const nestedKey of ['data', 'result', 'artifact']) {
    const nested = record[nestedKey];
    const candidate = findCode(nested);
    if (candidate) return candidate;
  }
  return undefined;
}

const sourceInputSchema = {
  type: 'object',
  properties: {
    input: { type: 'string', description: 'File path or URL to read JavaScript from' },
    file: { type: 'string', description: 'Local JavaScript file path' },
    url: { type: 'string', description: 'Remote JavaScript URL' },
    code: { type: 'string', description: 'Inline JavaScript source' },
  },
} satisfies Record<string, unknown>;

const workflows: WorkflowDefinition[] = [
  {
    name: 'js.analyze',
    description:
      'Analyze JavaScript for obfuscation, crypto usage, structure, behavior, and risks.',
    stateless: true,
    inputSchema: {
      ...sourceInputSchema,
      properties: {
        ...(sourceInputSchema.properties as Record<string, unknown>),
        focus: {
          type: 'string',
          enum: ['structure', 'business', 'security', 'all'],
          default: 'all',
          description: 'Analysis focus passed to understand_code',
        },
      },
    },
    async run(ctx, args) {
      const { code, source } = await readSource(args);
      const focus = asString(args.focus) ?? 'all';
      const [obfuscation, crypto, understanding] = await Promise.all([
        ctx
          .invokeTool('detect_obfuscation', { code, generateReport: false })
          .then(unwrapInvocation),
        ctx.invokeTool('detect_crypto', { code }).then(unwrapInvocation),
        ctx.invokeTool('understand_code', { code, focus }).then(unwrapInvocation),
      ]);

      return {
        success: true,
        workflow: 'js.analyze',
        source,
        codeBytes: Buffer.byteLength(code, 'utf8'),
        results: {
          obfuscation,
          crypto,
          understanding,
        },
      };
    },
  },
  {
    name: 'js.deobfuscate',
    description: 'Deobfuscate JavaScript and optionally write the cleaned code to a file.',
    stateless: true,
    inputSchema: {
      ...sourceInputSchema,
      properties: {
        ...(sourceInputSchema.properties as Record<string, unknown>),
        outputPath: { type: 'string', description: 'Optional file path for deobfuscated code' },
        engine: { type: 'string', enum: ['auto', 'webcrack'], default: 'auto' },
        detectOnly: { type: 'boolean', default: false },
        unpack: { type: 'boolean', default: true },
        unminify: { type: 'boolean', default: true },
        mangle: { type: 'boolean', default: false },
      },
    },
    async run(ctx, args) {
      const { code, source } = await readSource(args);
      const invocationArgs: Record<string, unknown> = {
        code,
        engine: asString(args.engine) ?? 'auto',
      };
      for (const key of [
        'detectOnly',
        'unpack',
        'unminify',
        'jsx',
        'mangle',
        'outputDir',
        'forceOutput',
      ]) {
        if (key in args) invocationArgs[key] = args[key];
      }

      const result = unwrapInvocation(await ctx.invokeTool('deobfuscate', invocationArgs));
      const outputPath = asString(args.outputPath) ?? asString(args.out);
      let written: { path: string; bytes: number } | undefined;
      if (outputPath) {
        const outputCode = findCode(result);
        if (!outputCode) {
          throw new Error('Deobfuscation result did not contain output code to write');
        }
        const abs = resolve(outputPath);
        await writeFile(abs, outputCode, 'utf8');
        written = { path: abs, bytes: Buffer.byteLength(outputCode, 'utf8') };
      }

      return {
        success: true,
        workflow: 'js.deobfuscate',
        source,
        codeBytes: Buffer.byteLength(code, 'utf8'),
        written,
        result,
      };
    },
  },
];

const workflowMap = new Map(workflows.map((workflow) => [workflow.name, workflow]));

export function listWorkflows(): WorkflowDefinition[] {
  return [...workflows];
}

export function getWorkflow(name: string): WorkflowDefinition | undefined {
  return workflowMap.get(name);
}

export async function runWorkflow(
  ctx: CoreContext,
  name: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  const workflow = getWorkflow(name);
  if (!workflow) {
    throw new Error(`Workflow not found: ${name}`);
  }
  if (!workflow.stateless) {
    throw new Error(`Workflow requires daemon/session mode: ${name}`);
  }
  return workflow.run(ctx, args);
}
