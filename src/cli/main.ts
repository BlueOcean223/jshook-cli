import { Command } from 'commander';
import { readJsonArgs } from './args';
import { CliError, toCliError } from './errors';
import { errorEnvelope, successEnvelope, writeEnvelope, type OutputOptions } from './output';
import { createCoreRuntime } from '@core/runtime';
import {
  closeDaemonSession,
  DaemonSessionRuntime,
  getDaemonStatus,
  isDaemonSessionRuntime,
  stopDaemon,
  type CliRuntime,
} from '@core/daemon/client';
import { startDaemon } from '@core/daemon/process';
import { serveDaemon } from '@core/daemon/server';
import type { ToolProfile } from '@core/context';
import { getWorkflow, listWorkflows, runWorkflow } from '@core/workflows/registry';
import { getPackageVersion } from '@utils/packageVersion';

interface CommonOptions {
  json?: boolean;
  profile?: string;
  format?: string;
  session?: string;
}

interface ToolsListOptions extends CommonOptions {
  domain?: string;
}

interface ToolsSearchOptions extends CommonOptions {
  top?: string;
}

interface ToolsCallOptions extends CommonOptions {
  argsFile?: string;
  args?: string;
}

interface WorkflowRunOptions extends CommonOptions {
  argsFile?: string;
  args?: string;
}

interface AnalyzeOptions extends CommonOptions {
  focus?: string;
}

interface DeobfuscateOptions extends CommonOptions {
  out?: string;
  engine?: string;
  detectOnly?: boolean;
}

interface BrowserInspectOptions extends CommonOptions {
  launch?: boolean;
  headed?: boolean;
  includeSource?: boolean;
  waitUntil?: string;
  timeout?: string;
  enableNetworkMonitoring?: boolean;
}

interface NetworkCaptureOptions extends CommonOptions {
  launch?: boolean;
  headed?: boolean;
  waitUntil?: string;
  timeout?: string;
  limit?: string;
  tail?: string;
  fields?: string;
  deduplicateUrls?: boolean;
  enableExceptions?: boolean;
}

interface DebuggerSnapshotOptions extends CommonOptions {
  launch?: boolean;
  headed?: boolean;
  includeSource?: boolean;
  waitUntil?: string;
  timeout?: string;
}

interface ProxyCaptureOptions extends CommonOptions {
  port?: string;
  https?: boolean;
  start?: boolean;
  restart?: boolean;
  clearBefore?: boolean;
  passThrough?: boolean;
  includeCa?: boolean;
  stopAfter?: boolean;
}

interface ReverseSessionOptions extends CommonOptions {
  action?: string;
  reverseSessionId?: string;
  platform?: string;
  packageName?: string;
  apkPath?: string;
  pid?: string;
  artifactRoot?: string;
  maxSteps?: string;
  stopOnError?: boolean;
  includeResults?: boolean;
  runAfterCreate?: boolean;
}

interface DaemonCommandOptions extends CommonOptions {
  stateDir?: string;
  token?: string;
  logFile?: string;
}

function addCommonOptions(command: Command): Command {
  return command
    .option('--json', 'force compact JSON output')
    .option('--profile <tier>', 'tool profile: search, workflow, full')
    .option('--format <format>', 'output format: json, pretty, ndjson')
    .option('--session <name>', 'daemon session name');
}

function normalizeProfile(profile: string | undefined): ToolProfile {
  if (profile === undefined || profile === '') return 'workflow';
  if (profile === 'search' || profile === 'workflow' || profile === 'full') return profile;
  throw new CliError('VALIDATION', `Invalid --profile: ${profile}`, {
    hint: 'Use one of: search, workflow, full',
  });
}

function normalizeFormat(format: string | undefined): OutputOptions['format'] {
  if (format === undefined || format === '') return undefined;
  if (format === 'json' || format === 'pretty' || format === 'ndjson') return format;
  throw new CliError('VALIDATION', `Invalid --format: ${format}`, {
    hint: 'Use one of: json, pretty, ndjson',
  });
}

function outputOptions(options: CommonOptions): OutputOptions {
  return {
    json: options.json === true,
    format: normalizeFormat(options.format),
  };
}

function mergedOptions(command: Command, localOptions: CommonOptions): CommonOptions {
  const globals = command.optsWithGlobals() as CommonOptions;
  return {
    ...globals,
    ...localOptions,
    json: localOptions.json === true || globals.json === true,
    profile: localOptions.profile ?? globals.profile,
    format: localOptions.format ?? globals.format,
    session: localOptions.session ?? globals.session,
  };
}

async function runWithRuntime<T>(
  commandName: string,
  command: Command,
  options: CommonOptions,
  action: (runtime: CliRuntime, profile: ToolProfile) => Promise<T>,
): Promise<void> {
  const merged = mergedOptions(command, options);
  const out = outputOptions(merged);
  const started = performance.now();
  let runtime: CliRuntime | null = null;

  try {
    const profile = normalizeProfile(merged.profile);
    runtime = merged.session
      ? new DaemonSessionRuntime({ session: merged.session, profile })
      : await createCoreRuntime({ profile });
    const data = await action(runtime, profile);
    writeEnvelope(
      successEnvelope(commandName, data, {
        elapsedMs: Math.round(performance.now() - started),
        profile,
      }),
      out,
    );
    process.exitCode = 0;
  } catch (error) {
    const cliError = toCliError(error);
    process.stderr.write(`${cliError.code}: ${cliError.message}\n`);
    writeEnvelope(errorEnvelope(cliError), out);
    process.exitCode = 1;
  } finally {
    await runtime?.close().catch(() => undefined);
  }
}

async function runCliCommand<T>(
  commandName: string,
  command: Command,
  options: CommonOptions,
  action: (options: CommonOptions) => Promise<T>,
): Promise<void> {
  const merged = mergedOptions(command, options);
  const out = outputOptions(merged);
  const started = performance.now();

  try {
    const data = await action(merged);
    writeEnvelope(
      successEnvelope(commandName, data, {
        elapsedMs: Math.round(performance.now() - started),
      }),
      out,
    );
    process.exitCode = 0;
  } catch (error) {
    const cliError = toCliError(error);
    process.stderr.write(`${cliError.code}: ${cliError.message}\n`);
    writeEnvelope(errorEnvelope(cliError), out);
    process.exitCode = 1;
  }
}

async function listRuntimeTools(
  runtime: CliRuntime,
  options: { domain?: string; profile?: ToolProfile },
) {
  return isDaemonSessionRuntime(runtime)
    ? runtime.listToolsAsync(options)
    : runtime.listTools(options);
}

async function describeRuntimeTool(runtime: CliRuntime, tool: string) {
  return isDaemonSessionRuntime(runtime)
    ? runtime.describeToolAsync(tool)
    : runtime.describeToolAsync(tool);
}

function parsePositiveInteger(
  value: string | undefined,
  flagName: string,
  defaultValue: number,
): number {
  if (value === undefined) return defaultValue;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new CliError('VALIDATION', `Invalid ${flagName}: ${value}`, {
      hint: `${flagName} must be a positive integer`,
    });
  }
  return parsed;
}

function parseTop(value: string | undefined): number {
  return parsePositiveInteger(value, '--top', 10);
}

function parseOptionalPositiveInteger(
  value: string | undefined,
  flagName: string,
): number | undefined {
  return value === undefined ? undefined : parsePositiveInteger(value, flagName, 1);
}

function parseCommaList(value: string | undefined): string[] | undefined {
  if (value === undefined || value.trim().length === 0) return undefined;
  const values = value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  return values.length > 0 ? values : undefined;
}

function cliToolArg(value: string): string {
  return /^[A-Za-z0-9_.:-]+$/.test(value) ? value : JSON.stringify(value);
}

function cliDescribeCommand(toolName: string): string {
  return `jshook-cli tools describe ${cliToolArg(toolName)} --json`;
}

function cliCallCommand(toolName: string): string {
  return `jshook-cli tools call ${cliToolArg(toolName)} --args-file args.json --json`;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function writeAutoActivationNotice(result: unknown): void {
  const record = asRecord(result);
  if (record?.wasAutoActivated !== true) return;
  const tool = typeof record.tool === 'string' ? record.tool : 'unknown tool';
  const domain = typeof record.domain === 'string' ? record.domain : 'unknown domain';
  process.stderr.write(`INFO: auto-activated domain ${domain} for ${tool}\n`);
}

function adaptRouteForCli(task: string, response: unknown): unknown {
  const route = asRecord(response);
  if (!route) return response;

  const rawRecommendations = Array.isArray(route.recommendations) ? route.recommendations : [];
  const recommendations = rawRecommendations.map((item) => {
    const recommendation = asRecord(item);
    const toolName = typeof recommendation?.name === 'string' ? recommendation.name : undefined;
    if (!recommendation || !toolName) return item;

    const adapted: Record<string, unknown> = { ...recommendation };
    delete adapted.activationCommand;
    adapted.describeCommand = cliDescribeCommand(toolName);
    adapted.callCommand = cliCallCommand(toolName);
    return adapted;
  });

  const plannedToolNames = new Set<string>();
  const rawNextActions = Array.isArray(route.nextActions) ? route.nextActions : [];
  for (const item of rawNextActions) {
    const action = asRecord(item);
    if (action?.action !== 'call' || typeof action.toolName !== 'string') continue;
    plannedToolNames.add(action.toolName);
  }
  if (plannedToolNames.size === 0) {
    for (const item of recommendations.slice(0, 3)) {
      const recommendation = asRecord(item);
      if (typeof recommendation?.name === 'string') plannedToolNames.add(recommendation.name);
    }
  }

  const nextActions: Array<Record<string, unknown>> = [];
  const firstTool = plannedToolNames.values().next().value as string | undefined;
  if (firstTool) {
    nextActions.push({
      step: 1,
      action: 'describe',
      toolName: firstTool,
      command: cliDescribeCommand(firstTool),
      description: `Inspect ${firstTool} schema before preparing args.`,
    });
  }

  let step = nextActions.length + 1;
  for (const toolName of plannedToolNames) {
    const originalCallAction = rawNextActions
      .map(asRecord)
      .find((action) => action?.action === 'call' && action.toolName === toolName);
    nextActions.push({
      step: step++,
      action: 'call',
      toolName,
      command: cliCallCommand(toolName),
      exampleArgs: originalCallAction?.exampleArgs,
      description: `Call ${toolName}; tools call auto-activates its domain when needed.`,
    });
  }

  return {
    ...route,
    task,
    recommendations,
    nextActions,
    cliNote:
      'CLI does not require a separate activation step. Use describe first, then tools call; out-of-profile domains are activated on demand.',
  };
}

function registerToolsCommands(program: Command): void {
  const tools = program.command('tools').description('Tool discovery and invocation protocol');

  addCommonOptions(
    tools
      .command('list')
      .description('List tools in the current profile')
      .option('--domain <name>', 'filter by domain'),
  ).action(async (options: ToolsListOptions, command: Command) => {
    await runWithRuntime('tools list', command, options, async (runtime, profile) =>
      listRuntimeTools(runtime, { domain: options.domain, profile }),
    );
  });

  addCommonOptions(
    tools
      .command('search')
      .description('Search tools by keywords')
      .argument('<query>', '2-5 keywords')
      .option('--top <n>', 'number of results', '10'),
  ).action(async (query: string, options: ToolsSearchOptions, command: Command) => {
    await runWithRuntime('tools search', command, options, async (runtime) =>
      runtime.searchTools(query, { top: parseTop(options.top) }),
    );
  });

  addCommonOptions(
    tools
      .command('route')
      .description('Route a natural-language task to tools and next actions')
      .argument('<task>', 'task description')
      .option('--top <n>', 'maximum recommendations', '5'),
  ).action(async (task: string, options: ToolsSearchOptions, command: Command) => {
    await runWithRuntime('tools route', command, options, async (runtime) =>
      adaptRouteForCli(
        task,
        await runtime.routeTools(task, { maxRecommendations: parseTop(options.top) }),
      ),
    );
  });

  addCommonOptions(
    tools.command('describe').description('Describe a tool schema').argument('<tool>', 'tool name'),
  ).action(async (tool: string, options: CommonOptions, command: Command) => {
    await runWithRuntime('tools describe', command, options, async (runtime) => {
      const described = await describeRuntimeTool(runtime, tool);
      if (!described) {
        throw new CliError('NOT_FOUND', `Tool not found: ${tool}`, {
          hint: 'Run: jshook-cli tools search "<keywords>" --json',
        });
      }
      return described;
    });
  });

  addCommonOptions(
    tools
      .command('call')
      .description('Call any tool with JSON args')
      .argument('<tool>', 'tool name')
      .option('--args-file <path>', 'read JSON object args from file')
      .option('--args <json>', 'inline JSON object args'),
  ).action(async (tool: string, options: ToolsCallOptions, command: Command) => {
    await runWithRuntime('tools call', command, options, async (runtime) => {
      const args = await readJsonArgs(options);
      const result = await runtime.invokeTool(tool, args);
      writeAutoActivationNotice(result);
      return result;
    });
  });
}

function registerWorkflowCommands(program: Command): void {
  addCommonOptions(
    program
      .command('run')
      .description('Run a workflow')
      .argument('<workflow>', 'workflow name, e.g. js.analyze')
      .option('--args-file <path>', 'read JSON object workflow args from file')
      .option('--args <json>', 'inline JSON object workflow args'),
  ).action(async (workflow: string, options: WorkflowRunOptions, command: Command) => {
    await runWithRuntime('run', command, options, async (runtime) => {
      if (!getWorkflow(workflow)) {
        throw new CliError('NOT_FOUND', `Workflow not found: ${workflow}`, {
          hint: 'Run: jshook-cli workflows list --json',
        });
      }
      const args = await readJsonArgs(options);
      return runWorkflow(runtime, workflow, args);
    });
  });

  const workflows = program.command('workflows').description('Workflow discovery commands');
  addCommonOptions(workflows.command('list').description('List built-in workflows')).action(
    async (options: CommonOptions, command: Command) => {
      await runWithRuntime('workflows list', command, options, async () =>
        listWorkflows().map((workflow) => ({
          name: workflow.name,
          description: workflow.description,
          stateless: workflow.stateless,
          inputSchema: workflow.inputSchema,
        })),
      );
    },
  );

  addCommonOptions(
    program
      .command('analyze')
      .description('Analyze JavaScript from a file or URL')
      .argument('<file-or-url>', 'JavaScript file path or URL')
      .option('--focus <mode>', 'structure, business, security, all', 'all'),
  ).action(async (input: string, options: AnalyzeOptions, command: Command) => {
    await runWithRuntime('analyze', command, options, async (runtime) =>
      runWorkflow(runtime, 'js.analyze', { input, focus: options.focus ?? 'all' }),
    );
  });

  addCommonOptions(
    program
      .command('deobfuscate')
      .description('Deobfuscate JavaScript from a file or URL')
      .argument('<file-or-url>', 'JavaScript file path or URL')
      .option('--out <path>', 'write deobfuscated code to this path')
      .option('--engine <engine>', 'auto or webcrack', 'auto')
      .option('--detect-only', 'detect obfuscation without transformation'),
  ).action(async (input: string, options: DeobfuscateOptions, command: Command) => {
    await runWithRuntime('deobfuscate', command, options, async (runtime) =>
      runWorkflow(runtime, 'js.deobfuscate', {
        input,
        outputPath: options.out,
        engine: options.engine ?? 'auto',
        detectOnly: options.detectOnly === true,
      }),
    );
  });

  const browser = program.command('browser').description('Stateful browser workflow commands');
  addCommonOptions(
    browser
      .command('inspect')
      .description('Inspect a page through a daemon-held browser session')
      .argument('<url>', 'page URL to inspect')
      .option('--no-launch', 'reuse an existing browser in the session')
      .option('--headed', 'launch browser with a visible window')
      .option('--include-source', 'include script source in the result')
      .option('--wait-until <mode>', 'navigation wait mode', 'networkidle')
      .option('--timeout <ms>', 'navigation timeout in milliseconds', '30000')
      .option('--enable-network-monitoring', 'enable network monitoring before navigation'),
  ).action(async (url: string, options: BrowserInspectOptions, command: Command) => {
    await runWithRuntime('browser inspect', command, options, async (runtime) =>
      runWorkflow(runtime, 'browser.inspect', {
        url,
        launch: options.launch !== false,
        headless: options.headed !== true,
        includeSource: options.includeSource === true,
        waitUntil: options.waitUntil ?? 'networkidle',
        timeout: parsePositiveInteger(options.timeout, '--timeout', 30000),
        enableNetworkMonitoring: options.enableNetworkMonitoring === true,
      }),
    );
  });

  const network = program.command('network').description('Stateful network workflow commands');
  addCommonOptions(
    network
      .command('capture')
      .description('Capture page network traffic through a daemon-held browser session')
      .argument('<url>', 'page URL to capture')
      .option('--no-launch', 'reuse an existing browser in the session')
      .option('--headed', 'launch browser with a visible window')
      .option('--wait-until <mode>', 'navigation wait mode', 'networkidle')
      .option('--timeout <ms>', 'navigation timeout in milliseconds', '30000')
      .option('--limit <n>', 'maximum captured requests to return', '100')
      .option('--tail <n>', 'return only the last N captured requests')
      .option('--fields <list>', 'comma-separated request fields to include')
      .option('--deduplicate-urls', 'return normalized endpoint patterns instead of requests')
      .option('--no-enable-exceptions', 'disable uncaught exception monitoring'),
  ).action(async (url: string, options: NetworkCaptureOptions, command: Command) => {
    await runWithRuntime('network capture', command, options, async (runtime) =>
      runWorkflow(runtime, 'network.capture', {
        url,
        launch: options.launch !== false,
        headless: options.headed !== true,
        waitUntil: options.waitUntil ?? 'networkidle',
        timeout: parsePositiveInteger(options.timeout, '--timeout', 30000),
        limit: parsePositiveInteger(options.limit, '--limit', 100),
        tail: parseOptionalPositiveInteger(options.tail, '--tail'),
        fields: parseCommaList(options.fields),
        deduplicateUrls: options.deduplicateUrls === true,
        enableExceptions: options.enableExceptions !== false,
      }),
    );
  });

  const debuggerCommand = program
    .command('debugger')
    .description('Stateful debugger workflow commands');
  addCommonOptions(
    debuggerCommand
      .command('snapshot')
      .description('Collect debugger state through a daemon-held browser session')
      .argument('<url>', 'page URL to inspect with the debugger')
      .option('--no-launch', 'reuse an existing browser in the session')
      .option('--headed', 'launch browser with a visible window')
      .option('--include-source', 'include script source in the result')
      .option('--wait-until <mode>', 'navigation wait mode', 'networkidle')
      .option('--timeout <ms>', 'navigation timeout in milliseconds', '30000'),
  ).action(async (url: string, options: DebuggerSnapshotOptions, command: Command) => {
    await runWithRuntime('debugger snapshot', command, options, async (runtime) =>
      runWorkflow(runtime, 'debugger.snapshot', {
        url,
        launch: options.launch !== false,
        headless: options.headed !== true,
        includeSource: options.includeSource === true,
        waitUntil: options.waitUntil ?? 'networkidle',
        timeout: parsePositiveInteger(options.timeout, '--timeout', 30000),
      }),
    );
  });

  const proxy = program.command('proxy').description('Stateful proxy workflow commands');
  addCommonOptions(
    proxy
      .command('capture')
      .description('Start or reuse an interception proxy and read captured requests')
      .argument('[url-filter]', 'optional captured URL substring filter')
      .option('--port <port>', 'local proxy listen port', '8080')
      .option('--no-https', 'disable HTTPS interception CA')
      .option('--no-start', 'do not start the proxy if it is stopped')
      .option('--restart', 'stop an existing proxy before starting')
      .option('--clear-before', 'clear captured logs before reading')
      .option('--no-pass-through', 'do not add a catch-all pass-through rule')
      .option('--include-ca', 'include the proxy CA certificate in the result')
      .option('--stop-after', 'stop the proxy after reading logs'),
  ).action(
    async (urlFilter: string | undefined, options: ProxyCaptureOptions, command: Command) => {
      await runWithRuntime('proxy capture', command, options, async (runtime) =>
        runWorkflow(runtime, 'proxy.capture', {
          urlFilter,
          port: parsePositiveInteger(options.port, '--port', 8080),
          useHttps: options.https !== false,
          start: options.start !== false,
          restart: options.restart === true,
          clearBefore: options.clearBefore === true,
          addPassThroughRule: options.passThrough !== false,
          includeCa: options.includeCa === true,
          stopAfter: options.stopAfter === true,
        }),
      );
    },
  );

  const reverse = program
    .command('reverse')
    .description('Stateful reverse-engineering workflow commands');
  addCommonOptions(
    reverse
      .command('session')
      .description('Create, inspect, plan, list, or run a reverse workflow session')
      .option('--action <action>', 'create, plan, list, status, run', 'create')
      .option('--reverse-session-id <id>', 'reverse workflow session ID for status/run')
      .option('--platform <platform>', 'target platform: android, native, web, unknown')
      .option('--package-name <name>', 'Android package name')
      .option('--apk-path <path>', 'APK path for Android analysis')
      .option('--pid <pid>', 'native process ID')
      .option('--artifact-root <path>', 'artifact root for session output')
      .option('--max-steps <n>', 'maximum steps for run action')
      .option('--no-stop-on-error', 'continue running after a failed step')
      .option('--include-results', 'embed per-step results in run output')
      .option('--run-after-create', 'immediately run a newly created session'),
  ).action(async (options: ReverseSessionOptions, command: Command) => {
    await runWithRuntime('reverse session', command, options, async (runtime) =>
      runWorkflow(runtime, 'reverse.session', {
        action: options.action ?? 'create',
        reverseSessionId: options.reverseSessionId,
        platform: options.platform,
        packageName: options.packageName,
        apkPath: options.apkPath,
        pid: parseOptionalPositiveInteger(options.pid, '--pid'),
        artifactRoot: options.artifactRoot,
        maxSteps: parseOptionalPositiveInteger(options.maxSteps, '--max-steps'),
        stopOnError: options.stopOnError !== false,
        includeResults: options.includeResults === true,
        runAfterCreate: options.runAfterCreate === true,
      }),
    );
  });
}

function registerAliases(program: Command): void {
  addCommonOptions(
    program
      .command('list')
      .description('Alias for tools list')
      .option('--domain <name>', 'filter by domain'),
  ).action(async (options: ToolsListOptions, command: Command) => {
    await runWithRuntime('tools list', command, options, async (runtime, profile) =>
      listRuntimeTools(runtime, { domain: options.domain, profile }),
    );
  });

  addCommonOptions(
    program
      .command('search')
      .description('Alias for tools search')
      .argument('<query>', '2-5 keywords')
      .option('--top <n>', 'number of results', '10'),
  ).action(async (query: string, options: ToolsSearchOptions, command: Command) => {
    await runWithRuntime('tools search', command, options, async (runtime) =>
      runtime.searchTools(query, { top: parseTop(options.top) }),
    );
  });

  addCommonOptions(
    program
      .command('route')
      .description('Alias for tools route')
      .argument('<task>', 'task description')
      .option('--top <n>', 'maximum recommendations', '5'),
  ).action(async (task: string, options: ToolsSearchOptions, command: Command) => {
    await runWithRuntime('tools route', command, options, async (runtime) =>
      adaptRouteForCli(
        task,
        await runtime.routeTools(task, { maxRecommendations: parseTop(options.top) }),
      ),
    );
  });

  addCommonOptions(
    program
      .command('describe')
      .description('Alias for tools describe')
      .argument('<tool>', 'tool name'),
  ).action(async (tool: string, options: CommonOptions, command: Command) => {
    await runWithRuntime('tools describe', command, options, async (runtime) => {
      const described = await describeRuntimeTool(runtime, tool);
      if (!described) {
        throw new CliError('NOT_FOUND', `Tool not found: ${tool}`, {
          hint: 'Run: jshook-cli tools search "<keywords>" --json',
        });
      }
      return described;
    });
  });

  addCommonOptions(
    program
      .command('call')
      .description('Alias for tools call')
      .argument('<tool>', 'tool name')
      .option('--args-file <path>', 'read JSON object args from file')
      .option('--args <json>', 'inline JSON object args'),
  ).action(async (tool: string, options: ToolsCallOptions, command: Command) => {
    await runWithRuntime('tools call', command, options, async (runtime) => {
      const args = await readJsonArgs(options);
      const result = await runtime.invokeTool(tool, args);
      writeAutoActivationNotice(result);
      return result;
    });
  });
}

function registerDaemonCommands(program: Command): void {
  const daemon = program.command('daemon').description('Daemon/session process commands');

  addCommonOptions(
    daemon
      .command('start')
      .description('Start the local jshook-cli daemon')
      .option('--state-dir <path>', 'daemon state directory'),
  ).action(async (options: DaemonCommandOptions, command: Command) => {
    await runCliCommand('daemon start', command, options, async () =>
      startDaemon({ stateDir: options.stateDir }),
    );
  });

  addCommonOptions(
    daemon
      .command('status')
      .description('Show local daemon status')
      .option('--state-dir <path>', 'daemon state directory'),
  ).action(async (options: DaemonCommandOptions, command: Command) => {
    await runCliCommand('daemon status', command, options, async () =>
      getDaemonStatus(options.stateDir),
    );
  });

  addCommonOptions(
    daemon
      .command('stop')
      .description('Stop the local jshook-cli daemon')
      .option('--state-dir <path>', 'daemon state directory'),
  ).action(async (options: DaemonCommandOptions, command: Command) => {
    await runCliCommand('daemon stop', command, options, async () => stopDaemon(options.stateDir));
  });

  const session = daemon.command('session').description('Manage daemon sessions');

  addCommonOptions(
    session
      .command('close')
      .description('Close one named daemon session')
      .argument('<name>', 'daemon session name')
      .option('--state-dir <path>', 'daemon state directory'),
  ).action(async (name: string, options: DaemonCommandOptions, command: Command) => {
    await runCliCommand('daemon session close', command, options, async () =>
      closeDaemonSession(name, options.stateDir),
    );
  });

  daemon
    .command('serve', { hidden: true })
    .option('--token <token>', 'daemon authorization token')
    .option('--state-dir <path>', 'daemon state directory')
    .option('--log-file <path>', 'daemon log file')
    .action(async (options: DaemonCommandOptions) => {
      const token = options.token ?? process.env.JSHOOK_DAEMON_TOKEN;
      if (!token) {
        throw new CliError('VALIDATION', 'Missing daemon token');
      }
      await serveDaemon({
        stateDir: options.stateDir,
        token,
        logFile: options.logFile,
      });
    });
}

export function createProgram(): Command {
  const program = new Command();
  program
    .name('jshook-cli')
    .description('CLI for jshook JavaScript security analysis tools')
    .version(getPackageVersion(import.meta.url))
    .showHelpAfterError()
    .exitOverride();

  addCommonOptions(program);
  registerToolsCommands(program);
  registerWorkflowCommands(program);
  registerAliases(program);
  registerDaemonCommands(program);

  return program;
}

export async function main(argv = process.argv): Promise<void> {
  const program = createProgram();
  try {
    await program.parseAsync(argv);
  } catch (error) {
    const anyError = error as { code?: string; exitCode?: number; message?: string };
    if (anyError.code === 'commander.helpDisplayed' || anyError.code === 'commander.version') {
      process.exitCode = anyError.exitCode ?? 0;
      return;
    }

    const cliError = toCliError(error);
    process.stderr.write(`${cliError.code}: ${cliError.message}\n`);
    writeEnvelope(errorEnvelope(cliError), { json: true });
    process.exitCode = 1;
  }
}
