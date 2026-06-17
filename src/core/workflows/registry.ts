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

class WorkflowValidationError extends Error {
  readonly code = 'VALIDATION';
  readonly hint?: string;

  constructor(message: string, options: { hint?: string } = {}) {
    super(message);
    this.name = 'WorkflowValidationError';
    this.hint = options.hint;
  }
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

function asBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function asStringArray(value: unknown): string[] | undefined {
  if (Array.isArray(value)) {
    const values = value.filter(
      (item): item is string => typeof item === 'string' && item.length > 0,
    );
    return values.length > 0 ? values : undefined;
  }
  if (typeof value !== 'string' || value.trim().length === 0) return undefined;
  const values = value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  return values.length > 0 ? values : undefined;
}

function isSessionBackedContext(ctx: CoreContext): boolean {
  const session = ctx.session;
  return typeof session === 'string' && session.length > 0;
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

function pickDefined(record: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined));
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
  {
    name: 'browser.inspect',
    description:
      'Launch or reuse a daemon-held browser session, navigate to a URL, and collect page status/scripts.',
    stateless: false,
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Target page URL' },
        launch: {
          type: 'boolean',
          default: true,
          description: 'Launch or reuse a browser before navigation',
        },
        headless: {
          type: 'boolean',
          default: true,
          description: 'Launch Chrome headless when launch is enabled',
        },
        waitUntil: {
          type: 'string',
          enum: ['load', 'domcontentloaded', 'networkidle', 'networkidle0', 'networkidle2'],
          default: 'networkidle',
          description: 'When navigation should be considered complete',
        },
        timeout: {
          type: 'number',
          default: 30000,
          description: 'Navigation timeout in milliseconds',
        },
        includeSource: {
          type: 'boolean',
          default: false,
          description: 'Include script source in get_all_scripts output',
        },
        enableNetworkMonitoring: {
          type: 'boolean',
          default: false,
          description: 'Enable browser network monitoring before navigation',
        },
      },
      required: ['url'],
    },
    async run(ctx, args) {
      const url = asString(args.url) ?? asString(args.input);
      if (!url) {
        throw new Error('Workflow input must include url');
      }

      const shouldLaunch = asBoolean(args.launch) ?? true;
      const launch = shouldLaunch
        ? unwrapInvocation(
            await ctx.invokeTool(
              'browser_launch',
              pickDefined({
                headless: asBoolean(args.headless) ?? true,
                driver: asString(args.driver),
                mode: asString(args.mode),
                browserURL: asString(args.browserURL),
                wsEndpoint: asString(args.wsEndpoint),
                autoConnect: asBoolean(args.autoConnect),
                channel: asString(args.channel),
                userDataDir: asString(args.userDataDir),
              }),
            ),
          )
        : null;

      const navigation = unwrapInvocation(
        await ctx.invokeTool(
          'page_navigate',
          pickDefined({
            url,
            waitUntil: asString(args.waitUntil) ?? 'networkidle',
            timeout: asNumber(args.timeout),
            enableNetworkMonitoring: asBoolean(args.enableNetworkMonitoring),
          }),
        ),
      );
      const [status, scripts] = await Promise.all([
        ctx.invokeTool('browser_status', {}).then(unwrapInvocation),
        ctx
          .invokeTool('get_all_scripts', {
            includeSource: asBoolean(args.includeSource) ?? false,
          })
          .then(unwrapInvocation),
      ]);

      return {
        success: true,
        workflow: 'browser.inspect',
        url,
        launch,
        navigation,
        status,
        scripts,
      };
    },
  },
  {
    name: 'network.capture',
    description:
      'Launch or reuse a daemon-held browser session, capture page network traffic, and return requests/stats.',
    stateless: false,
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Target page URL' },
        launch: {
          type: 'boolean',
          default: true,
          description: 'Launch or reuse a browser before enabling network capture',
        },
        headless: {
          type: 'boolean',
          default: true,
          description: 'Launch Chrome headless when launch is enabled',
        },
        waitUntil: {
          type: 'string',
          enum: ['load', 'domcontentloaded', 'networkidle', 'networkidle0', 'networkidle2'],
          default: 'networkidle',
          description: 'When navigation should be considered complete',
        },
        timeout: {
          type: 'number',
          default: 30000,
          description: 'Navigation timeout in milliseconds',
        },
        limit: {
          type: 'number',
          default: 100,
          description: 'Maximum captured requests to return',
        },
        tail: {
          type: 'number',
          description: 'Return only the last N captured requests',
        },
        fields: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional request fields to include',
        },
        deduplicateUrls: {
          type: 'boolean',
          default: false,
          description: 'Return normalized endpoint patterns instead of individual requests',
        },
        enableExceptions: {
          type: 'boolean',
          default: true,
          description: 'Also capture uncaught exceptions while enabling monitoring',
        },
      },
      required: ['url'],
    },
    async run(ctx, args) {
      const url = asString(args.url) ?? asString(args.input);
      if (!url) {
        throw new Error('Workflow input must include url');
      }

      const shouldLaunch = asBoolean(args.launch) ?? true;
      const launch = shouldLaunch
        ? unwrapInvocation(
            await ctx.invokeTool(
              'browser_launch',
              pickDefined({
                headless: asBoolean(args.headless) ?? true,
                driver: asString(args.driver),
                mode: asString(args.mode),
                browserURL: asString(args.browserURL),
                wsEndpoint: asString(args.wsEndpoint),
                autoConnect: asBoolean(args.autoConnect),
                channel: asString(args.channel),
                userDataDir: asString(args.userDataDir),
              }),
            ),
          )
        : null;

      const enabled = unwrapInvocation(
        await ctx.invokeTool(
          'network_monitor',
          pickDefined({
            action: 'enable',
            enableExceptions: asBoolean(args.enableExceptions) ?? true,
          }),
        ),
      );
      const navigation = unwrapInvocation(
        await ctx.invokeTool(
          'page_navigate',
          pickDefined({
            url,
            waitUntil: asString(args.waitUntil) ?? 'networkidle',
            timeout: asNumber(args.timeout),
            enableNetworkMonitoring: true,
          }),
        ),
      );
      const [status, requests, stats] = await Promise.all([
        ctx.invokeTool('network_get_status', {}).then(unwrapInvocation),
        ctx
          .invokeTool(
            'network_get_requests',
            pickDefined({
              limit: asNumber(args.limit),
              tail: asNumber(args.tail),
              fields: asStringArray(args.fields),
              deduplicateUrls: asBoolean(args.deduplicateUrls),
              autoEnable: false,
            }),
          )
          .then(unwrapInvocation),
        ctx.invokeTool('network_get_stats', {}).then(unwrapInvocation),
      ]);

      return {
        success: true,
        workflow: 'network.capture',
        url,
        launch,
        enabled,
        navigation,
        status,
        requests,
        stats,
      };
    },
  },
  {
    name: 'debugger.snapshot',
    description:
      'Launch or reuse a daemon-held browser session, enable the debugger, navigate, and collect debugger/page state.',
    stateless: false,
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Target page URL' },
        launch: {
          type: 'boolean',
          default: true,
          description: 'Launch or reuse a browser before enabling the debugger',
        },
        headless: {
          type: 'boolean',
          default: true,
          description: 'Launch Chrome headless when launch is enabled',
        },
        waitUntil: {
          type: 'string',
          enum: ['load', 'domcontentloaded', 'networkidle', 'networkidle0', 'networkidle2'],
          default: 'networkidle',
          description: 'When navigation should be considered complete',
        },
        timeout: {
          type: 'number',
          default: 30000,
          description: 'Navigation timeout in milliseconds',
        },
        includeSource: {
          type: 'boolean',
          default: false,
          description: 'Include script source in get_all_scripts output',
        },
      },
      required: ['url'],
    },
    async run(ctx, args) {
      const url = asString(args.url) ?? asString(args.input);
      if (!url) {
        throw new Error('Workflow input must include url');
      }

      const shouldLaunch = asBoolean(args.launch) ?? true;
      const launch = shouldLaunch
        ? unwrapInvocation(
            await ctx.invokeTool(
              'browser_launch',
              pickDefined({
                headless: asBoolean(args.headless) ?? true,
                driver: asString(args.driver),
                mode: asString(args.mode),
                browserURL: asString(args.browserURL),
                wsEndpoint: asString(args.wsEndpoint),
                autoConnect: asBoolean(args.autoConnect),
                channel: asString(args.channel),
                userDataDir: asString(args.userDataDir),
              }),
            ),
          )
        : null;

      const debuggerState = unwrapInvocation(
        await ctx.invokeTool('debugger_lifecycle', { action: 'enable' }),
      );
      const navigation = unwrapInvocation(
        await ctx.invokeTool(
          'page_navigate',
          pickDefined({
            url,
            waitUntil: asString(args.waitUntil) ?? 'networkidle',
            timeout: asNumber(args.timeout),
          }),
        ),
      );
      const [status, scripts, pausedState, breakpoints, blackbox] = await Promise.all([
        ctx.invokeTool('browser_status', {}).then(unwrapInvocation),
        ctx
          .invokeTool('get_all_scripts', {
            includeSource: asBoolean(args.includeSource) ?? false,
          })
          .then(unwrapInvocation),
        ctx.invokeTool('debugger_get_paused_state', {}).then(unwrapInvocation),
        ctx.invokeTool('breakpoint', { action: 'list' }).then(unwrapInvocation),
        ctx.invokeTool('blackbox_list', {}).then(unwrapInvocation),
      ]);

      return {
        success: true,
        workflow: 'debugger.snapshot',
        url,
        launch,
        debugger: debuggerState,
        navigation,
        status,
        scripts,
        pausedState,
        breakpoints,
        blackbox,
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
  if (!workflow.stateless && !isSessionBackedContext(ctx)) {
    throw new WorkflowValidationError(`Workflow requires daemon/session mode: ${name}`, {
      hint: 'Run: jshook daemon start --json, then retry with --session <name>.',
    });
  }
  return workflow.run(ctx, args);
}
