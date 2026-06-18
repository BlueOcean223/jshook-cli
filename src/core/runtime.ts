import { createCoreEventBus } from '@core/events/event-bus';
import { createDomainProxy, resolveEnabledDomains } from '@core/runtime/domain';
import { validateToolArgsAgainstSchema } from '@core/tools/validation';
import {
  getSearchEngine,
  recordRuntimeToolInvocation,
  type CoreSearchRuntimeContext,
} from '@core/search/runtime';
import { ToolExecutionRouter } from '@core/tools/execution-router';
import { routeToolRequest } from '@core/tools/router';
import { createToolHandlerMap } from '@core/tools/handler-map';
import {
  getProfileDomains,
  getToolDomain,
  getToolMinimalTier,
  getToolsForProfile,
} from '@core/tools/catalog';
import { normalizeToolName } from '@core/tools/names';
import { getLoaderMetadata } from '@core/tools/discovery';
import type { CoreDomainContext } from '@core/domains/shared/context';
import type { ToolHandlerDeps } from '@core/tools/contracts';
import type { LlmSamplingBridge } from '@modules/deobfuscator/LLMDeobfuscator';
import {
  ensureAllDomainsLoaded,
  ensureDomainLoaded,
  getAllManifests,
  getRegistrationByName,
  initRegistry,
} from '@core/tools/registry';
import type { CoreTool as Tool, ToolArgs, ToolResponse } from '@core/tools/types';
import { DetailedDataManager } from '@utils/DetailedDataManager';
import { TokenBudgetManager } from '@utils/TokenBudgetManager';
import { UnifiedCacheManager } from '@utils/UnifiedCacheManager';
import { getConfig } from '@utils/config';
import { logger } from '@utils/logger';
import { ACTIVATION_TTL_MINUTES } from '@src/constants';
import type { CoreContext, CoreLogger, CoreToolSummary, ToolProfile } from './context';

export interface CreateCoreRuntimeOptions {
  profile?: ToolProfile;
  config?: ReturnType<typeof getConfig>;
  logger?: CoreLogger;
}

export interface ToolInvocationResult {
  tool: string;
  domain: string | null;
  wasAutoActivated: boolean;
  result: unknown;
}

export interface RuntimeResourceDiagnostic {
  key: string;
  lifecycle: string[];
  status?: unknown;
}

export interface RuntimeSessionDiagnostics {
  activeToolNames: string[];
  enabledDomains: string[];
  resources: RuntimeResourceDiagnostic[];
}

const DOMAIN_INSTANCE_KEYS = [
  'activationController',
  'collector',
  'pageController',
  'domInspector',
  'scriptManager',
  'debuggerManager',
  'runtimeInspector',
  'consoleMonitor',
  'browserHandlers',
  'v8InspectorHandlers',
  'boringsslInspectorHandlers',
  'skiaCaptureHandlers',
  'binaryInstrumentHandlers',
  'binarySecretsHandlers',
  'apkPackerHandlers',
  'adbBridgeHandlers',
  'mojoIpcHandlers',
  'syscallHookHandlers',
  'protocolAnalysisHandlers',
  'extensionRegistryHandlers',
  'crossDomainHandlers',
  'dartInspectorHandlers',
  'debuggerHandlers',
  'advancedHandlers',
  'aiHookHandlers',
  'hookPresetHandlers',
  'deobfuscator',
  'advancedDeobfuscator',
  'astOptimizer',
  'obfuscationDetector',
  'analyzer',
  'cryptoDetector',
  'hookManager',
  'coreAnalysisHandlers',
  'coreMaintenanceHandlers',
  'extensionManagementHandlers',
  'sandboxHandlers',
  'processHandlers',
  'workflowHandlers',
  'macroHandlers',
  'wasmHandlers',
  'streamingHandlers',
  'encodingHandlers',
  'antidebugHandlers',
  'graphqlHandlers',
  'platformHandlers',
  'sourcemapHandlers',
  'transformHandlers',
  'coordinationHandlers',
  'sharedStateBoardHandlers',
  'traceRecorder',
  'traceHandlers',
  'evidenceHandlers',
  'instrumentationHandlers',
  'proxyHandlers',
  'browserSessionCoordinator',
  'serverRuntimeState',
  'snapshotScheduler',
  'snapshotStateDir',
  'activeToolArgs',
] as const;

const DOMAIN_INSTANCE_KEY_SET: ReadonlySet<string> = new Set(DOMAIN_INSTANCE_KEYS);

interface LocalRuntimeContext extends CoreDomainContext, CoreSearchRuntimeContext {
  config: ReturnType<typeof getConfig>;
  selectedTools: Tool[];
  enabledDomains: Set<string>;
  handlerDeps: ToolHandlerDeps;
  router: ToolExecutionRouter;
  tokenBudget: TokenBudgetManager;
  unifiedCache: UnifiedCacheManager;
  detailedData: DetailedDataManager;
  toolAutocompleteHandlers: Map<
    string,
    Record<string, (value: string) => string[] | Promise<string[]>>
  >;
  baseTier: ToolProfile;
  activatedToolNames: Set<string>;
  activatedRegisteredTools: Map<string, { remove: () => void }>;
  domainTtlEntries: Map<string, ActivationTtlEntry>;
  recentToolInvocations: Map<string, number>;
  domainInstanceMap: Map<string, unknown>;
  registerSingleTool(toolDef: Tool): { remove: () => void };
  reloadExtensions(): Promise<{
    success: boolean;
    addedTools: number;
    removedTools: number;
    warnings: string[];
    errors: string[];
  }>;
  listExtensions(): {
    pluginCount: number;
    workflowCount: number;
    toolCount: number;
    plugins: unknown[];
    workflows: unknown[];
    tools: unknown[];
  };
  server: ReturnType<typeof createServerShim>;
  elicitationBridge: ReturnType<typeof createElicitationBridgeShim>;
  clientSupportsListChanged: boolean;
  httpSockets: Set<unknown>;
  executeToolWithTracking(toolName: string, toolArgs: ToolArgs): Promise<ToolResponse>;
}

function createServerShim() {
  return {
    registerTool: () => ({ remove: () => undefined }),
    sendToolListChanged: async () => undefined,
    sendResourceUpdated: async () => undefined,
    server: {
      notification: async () => undefined,
      sendLoggingMessage: async () => undefined,
      sendResourceUpdated: async () => undefined,
      setRequestHandler: () => undefined,
      oninitialized: undefined,
    },
  };
}

function createSamplingBridgeShim(): LlmSamplingBridge {
  return {
    isSamplingSupported: () => false,
    sampleText: async () => null,
  };
}

function createElicitationBridgeShim() {
  return {
    isAvailable: () => false,
    elicit: async () => {
      throw new Error('Interactive elicitation is unavailable in local CLI runtime');
    },
  };
}

function parseTextPayload(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed) return '';
  try {
    return JSON.parse(trimmed);
  } catch {
    return text;
  }
}

export function unwrapToolResponse(response: ToolResponse): unknown {
  if (response.structuredContent !== undefined) {
    return response.structuredContent;
  }

  const content = response.content;
  if (!Array.isArray(content)) return response;

  if (content.length === 1) {
    const [item] = content;
    if (item?.type === 'text' && 'text' in item && typeof item.text === 'string') {
      return parseTextPayload(item.text);
    }
  }

  return content.map((item) => {
    if (item?.type === 'text' && 'text' in item && typeof item.text === 'string') {
      return parseTextPayload(item.text);
    }
    return item;
  });
}

function toToolSummary(tool: Tool): CoreToolSummary {
  return {
    name: tool.name,
    domain: getToolDomain(tool.name),
    description: tool.description,
    inputSchema: tool.inputSchema,
    tier: getToolMinimalTier(tool.name),
  };
}

function normalizeProfile(profile: ToolProfile | undefined): ToolProfile {
  return profile === 'search' || profile === 'workflow' || profile === 'full'
    ? profile
    : 'workflow';
}

interface SearchResultLike {
  name: string;
  domain: string | null;
  shortDescription: string;
  score: number;
  isActive: boolean;
}

interface ActivationTtlEntry {
  domain: string | null;
  expiresAtMs: number;
}

interface RuntimeClosable {
  close?: () => void | Promise<void>;
  dispose?: () => void | Promise<void>;
  shutdown?: () => void | Promise<void>;
}

interface RuntimeStatusProvider {
  getStatus?: () => unknown;
  isEnabled?: () => unknown;
}

const MAX_DIAGNOSTIC_DEPTH = 4;
const MAX_DIAGNOSTIC_ARRAY_ITEMS = 25;
const MAX_DIAGNOSTIC_OBJECT_KEYS = 50;
const MAX_DIAGNOSTIC_STRING_LENGTH = 1000;

function isRuntimeClosable(value: unknown): value is RuntimeClosable {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as RuntimeClosable;
  return (
    typeof candidate.dispose === 'function' ||
    typeof candidate.close === 'function' ||
    typeof candidate.shutdown === 'function'
  );
}

function getRuntimeLifecycleMethods(value: unknown): string[] {
  if (!value || typeof value !== 'object') return [];
  const candidate = value as RuntimeClosable;
  return (['dispose', 'close', 'shutdown'] as const).filter(
    (method) => typeof candidate[method] === 'function',
  );
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    value !== null &&
    (typeof value === 'object' || typeof value === 'function') &&
    typeof (value as { then?: unknown }).then === 'function'
  );
}

function isAsyncFunction(value: unknown): boolean {
  return typeof value === 'function' && value.constructor.name === 'AsyncFunction';
}

function normalizeStatusError(error: unknown): { error: string } {
  return { error: error instanceof Error ? error.message : String(error) };
}

function truncateDiagnosticString(value: string): string {
  if (value.length <= MAX_DIAGNOSTIC_STRING_LENGTH) return value;
  return `${value.slice(0, MAX_DIAGNOSTIC_STRING_LENGTH)}...`;
}

function toJsonSafeDiagnosticValue(
  value: unknown,
  seen = new WeakSet<object>(),
  depth = 0,
): unknown {
  if (value === null || typeof value === 'boolean' || typeof value === 'number') return value;
  if (typeof value === 'string') return truncateDiagnosticString(value);
  if (typeof value === 'bigint') return `${value.toString()}n`;
  if (typeof value === 'undefined') return null;
  if (typeof value === 'symbol')
    return value.description ? `Symbol(${value.description})` : 'Symbol';
  if (typeof value === 'function') return `[Function ${value.name || 'anonymous'}]`;

  if (seen.has(value)) return '[Circular]';
  if (depth >= MAX_DIAGNOSTIC_DEPTH) {
    const name = value.constructor?.name;
    return `[${name && name !== 'Object' ? name : 'Object'}]`;
  }

  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
    };
  }

  seen.add(value);
  if (Array.isArray(value)) {
    const result = value
      .slice(0, MAX_DIAGNOSTIC_ARRAY_ITEMS)
      .map((item) => toJsonSafeDiagnosticValue(item, seen, depth + 1));
    if (value.length > MAX_DIAGNOSTIC_ARRAY_ITEMS) {
      result.push(`... ${value.length - MAX_DIAGNOSTIC_ARRAY_ITEMS} more items`);
    }
    seen.delete(value);
    return result;
  }

  const result: Record<string, unknown> = {};
  const entries = Object.entries(value);
  for (const [key, item] of entries.slice(0, MAX_DIAGNOSTIC_OBJECT_KEYS)) {
    result[key] = toJsonSafeDiagnosticValue(item, seen, depth + 1);
  }
  if (entries.length > MAX_DIAGNOSTIC_OBJECT_KEYS) {
    result.truncated = `${entries.length - MAX_DIAGNOSTIC_OBJECT_KEYS} more keys`;
  }
  seen.delete(value);
  return result;
}

function readRuntimeResourceStatus(value: unknown): unknown | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const candidate = value as RuntimeStatusProvider;

  if (typeof candidate.getStatus === 'function') {
    if (isAsyncFunction(candidate.getStatus)) return undefined;
    try {
      const status = candidate.getStatus();
      return isPromiseLike(status) ? undefined : toJsonSafeDiagnosticValue(status);
    } catch (error) {
      return normalizeStatusError(error);
    }
  }

  if (typeof candidate.isEnabled === 'function') {
    if (isAsyncFunction(candidate.isEnabled)) return undefined;
    try {
      const enabled = candidate.isEnabled();
      return isPromiseLike(enabled)
        ? undefined
        : toJsonSafeDiagnosticValue({ enabled: Boolean(enabled) });
    } catch (error) {
      return normalizeStatusError(error);
    }
  }

  return undefined;
}

async function closeRuntimeResource(resource: RuntimeClosable): Promise<void> {
  if (typeof resource.dispose === 'function') {
    await resource.dispose();
    return;
  }
  if (typeof resource.close === 'function') {
    await resource.close();
    return;
  }
  await resource.shutdown?.();
}

function getActiveToolNamesForRuntime(ctx: LocalRuntimeContext): Set<string> {
  const names = new Set<string>(ctx.selectedTools.map((tool) => tool.name));
  for (const name of ctx.activatedToolNames) names.add(name);
  return names;
}

function getVisibleDomainsForRuntime(
  ctx: LocalRuntimeContext,
  profile: ToolProfile,
): ReadonlySet<string> {
  const visible = new Set<string>(getProfileDomains(profile));
  for (const domain of ctx.enabledDomains as Set<string>) visible.add(domain);
  for (const toolName of getActiveToolNamesForRuntime(ctx)) {
    const toolDomain = getToolDomain(toolName);
    if (toolDomain) visible.add(toolDomain);
  }
  return visible;
}

function buildSearchResultPayload(results: readonly SearchResultLike[]) {
  return results.map((result) => ({
    name: result.name,
    domain: result.domain,
    description: result.shortDescription,
    score: result.score,
    isActive: result.isActive,
    tier: getToolMinimalTier(result.name),
  }));
}

export class LocalCoreRuntime implements CoreContext {
  public readonly config: ReturnType<typeof getConfig>;
  public readonly profile: ToolProfile;
  public readonly logger: CoreLogger;
  private readonly ctx: LocalRuntimeContext;
  private closed = false;

  private constructor(options: Required<CreateCoreRuntimeOptions>) {
    this.config = options.config;
    this.profile = options.profile;
    this.logger = options.logger;
    this.ctx = this.createContext();
  }

  static async create(options: CreateCoreRuntimeOptions = {}): Promise<LocalCoreRuntime> {
    const profile = normalizeProfile(options.profile);
    await initRegistry(profile);
    return new LocalCoreRuntime({
      profile,
      config: options.config ?? getConfig(),
      logger: options.logger ?? logger,
    });
  }

  listTools(options: { domain?: string; profile?: ToolProfile } = {}): CoreToolSummary[] {
    this.sweepExpiredActivations();
    const profile = normalizeProfile(options.profile ?? this.profile);
    let tools = getToolsForProfile(profile);
    if (options.domain) {
      tools = tools.filter((tool) => getToolDomain(tool.name) === options.domain);
    }
    return tools.map(toToolSummary).toSorted((a, b) => a.name.localeCompare(b.name));
  }

  describeTool(name: string): CoreToolSummary | null {
    this.sweepExpiredActivations();
    const canonicalName = normalizeToolName(name);
    const registration = getRegistrationByName(canonicalName);
    if (!registration) return null;
    return toToolSummary(registration.tool);
  }

  async describeToolAsync(name: string): Promise<CoreToolSummary | null> {
    this.sweepExpiredActivations();
    const canonicalName = normalizeToolName(name);
    const registration = await this.ensureToolRegistration(canonicalName);
    if (!registration) return null;
    return toToolSummary(registration.tool);
  }

  async searchTools(query: string, options: { top?: number } = {}): Promise<unknown[]> {
    this.sweepExpiredActivations();
    const engine = await getSearchEngine(this.ctx);
    const results = await engine.search(
      query,
      Math.max(1, options.top ?? 10),
      getActiveToolNamesForRuntime(this.ctx),
      getVisibleDomainsForRuntime(this.ctx, this.profile),
      this.profile,
    );
    return buildSearchResultPayload(results);
  }

  async routeTools(
    task: string,
    options: { maxRecommendations?: number; preferredDomain?: string } = {},
  ): Promise<unknown> {
    this.sweepExpiredActivations();
    const engine = await getSearchEngine(this.ctx);
    const response = await routeToolRequest(
      {
        task,
        context: {
          autoActivate: false,
          maxRecommendations: options.maxRecommendations,
          preferredDomain: options.preferredDomain,
        },
      },
      this.ctx,
      engine,
    );
    return response;
  }

  async invokeTool(name: string, args: Record<string, unknown>): Promise<ToolInvocationResult> {
    this.sweepExpiredActivations();
    const canonicalName = normalizeToolName(name);
    const registration = await this.ensureToolRegistration(canonicalName);
    if (!registration) {
      throw new Error(`Tool not found: ${canonicalName}`);
    }

    const domain = getToolDomain(canonicalName);
    const wasAutoActivated = !this.ctx.router.has(canonicalName);
    if (wasAutoActivated) {
      if (domain) {
        await ensureDomainLoaded(domain);
        this.ctx.enabledDomains.add(domain);
      }
      this.ctx.activatedToolNames.add(canonicalName);
      this.ctx.activatedRegisteredTools.set(canonicalName, {
        remove: () => this.ctx.router.removeHandler(canonicalName),
      });
      this.ctx.router.addHandlers(
        createToolHandlerMap(this.ctx.handlerDeps, new Set([canonicalName])),
      );
      this.touchActivatedTool(canonicalName, domain);
    }

    const validatedArgs = validateToolArgsAgainstSchema(
      canonicalName,
      registration.tool.inputSchema,
      args,
    );
    const rawResponse = await this.executeToolWithTracking(canonicalName, validatedArgs);
    if (this.ctx.activatedToolNames.has(canonicalName)) {
      this.touchActivatedTool(canonicalName, domain);
    }
    return {
      tool: canonicalName,
      domain,
      wasAutoActivated,
      result: unwrapToolResponse(rawResponse),
    };
  }

  getSessionDiagnostics(): RuntimeSessionDiagnostics {
    this.sweepExpiredActivations();
    return {
      activeToolNames: [...this.ctx.activatedToolNames].toSorted(),
      enabledDomains: [...this.ctx.enabledDomains].toSorted(),
      resources: this.getRuntimeResourceDiagnostics(),
    };
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.sweepExpiredActivations();
    const activeToolNames = Array.from(this.ctx.activatedToolNames);
    for (const toolName of activeToolNames) {
      this.removeActivatedTool(toolName, getToolDomain(toolName));
    }

    const resources = Array.from(
      new Set(Array.from(this.ctx.domainInstanceMap.values()).toReversed()),
    );
    for (const resource of resources) {
      if (!isRuntimeClosable(resource)) continue;
      try {
        await closeRuntimeResource(resource);
      } catch (error) {
        this.logger.warn('Failed to close runtime resource', {
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    this.ctx.domainInstanceMap.clear();
    this.ctx.activatedToolNames.clear();
    this.ctx.activatedRegisteredTools.clear();
    this.ctx.domainTtlEntries.clear();
    this.ctx.enabledDomains.clear();
  }

  sweepExpiredActivations(nowMs = Date.now()): void {
    for (const [toolName, entry] of this.ctx.domainTtlEntries) {
      if (entry.expiresAtMs <= nowMs) {
        this.removeActivatedTool(toolName, entry.domain);
      }
    }
  }

  private getRuntimeResourceDiagnostics(): RuntimeResourceDiagnostic[] {
    const diagnostics: RuntimeResourceDiagnostic[] = [];
    const resources = [...this.ctx.domainInstanceMap.entries()].toSorted(([left], [right]) =>
      left.localeCompare(right),
    );

    for (const [key, value] of resources) {
      if (!value || typeof value !== 'object') continue;
      const lifecycle = getRuntimeLifecycleMethods(value);
      const status = readRuntimeResourceStatus(value);
      if (lifecycle.length === 0 && status === undefined) continue;
      diagnostics.push(status === undefined ? { key, lifecycle } : { key, lifecycle, status });
    }

    return diagnostics;
  }

  private activationTtlMs(): number {
    return Math.max(0, ACTIVATION_TTL_MINUTES) * 60_000;
  }

  private touchActivatedTool(toolName: string, domain: string | null): void {
    const ttlMs = this.activationTtlMs();
    if (ttlMs <= 0) {
      this.ctx.domainTtlEntries.delete(toolName);
      return;
    }
    this.ctx.domainTtlEntries.set(toolName, {
      domain,
      expiresAtMs: Date.now() + ttlMs,
    });
  }

  private removeActivatedTool(toolName: string, domain: string | null): void {
    if (!this.ctx.activatedToolNames.delete(toolName)) {
      this.ctx.domainTtlEntries.delete(toolName);
      return;
    }

    this.ctx.activatedRegisteredTools.get(toolName)?.remove();
    this.ctx.activatedRegisteredTools.delete(toolName);
    this.ctx.domainTtlEntries.delete(toolName);
    this.ctx.router.removeHandler(toolName);

    if (domain && !this.hasVisibleToolInDomain(domain)) {
      this.ctx.enabledDomains.delete(domain);
    }
  }

  private hasVisibleToolInDomain(domain: string): boolean {
    return (
      this.ctx.selectedTools.some((tool) => getToolDomain(tool.name) === domain) ||
      [...this.ctx.activatedToolNames].some((toolName) => getToolDomain(toolName) === domain)
    );
  }

  private async ensureToolRegistration(canonicalName: string) {
    let registration = getRegistrationByName(canonicalName);
    if (registration) return registration;

    const domain = getToolDomain(canonicalName);
    if (domain) {
      await ensureDomainLoaded(domain);
      registration = getRegistrationByName(canonicalName);
      if (registration) return registration;
    }

    await ensureAllDomainsLoaded();
    return getRegistrationByName(canonicalName);
  }

  private createContext(): LocalRuntimeContext {
    const selectedTools = getToolsForProfile(this.profile);
    const domainInstanceMap = new Map<string, unknown>();
    const eventBus = createCoreEventBus();

    const base: LocalRuntimeContext = {
      config: this.config,
      server: createServerShim(),
      tokenBudget: new TokenBudgetManager(),
      unifiedCache: new UnifiedCacheManager(),
      detailedData: new DetailedDataManager(),
      eventBus,
      samplingBridge: createSamplingBridgeShim(),
      elicitationBridge: createElicitationBridgeShim(),
      selectedTools,
      enabledDomains: resolveEnabledDomains(selectedTools),
      handlerDeps: {},
      router: new ToolExecutionRouter({}),
      toolAutocompleteHandlers: new Map(),
      baseTier: this.profile,
      activatedToolNames: new Set<string>(),
      activatedRegisteredTools: new Map<string, { remove: () => void }>(),
      domainTtlEntries: new Map<string, ActivationTtlEntry>(),
      recentToolInvocations: new Map<string, number>(),
      metaToolsByName: new Map(),
      clientSupportsListChanged: false,
      httpSockets: new Set(),
      extensionToolsByName: new Map(),
      extensionPluginsById: new Map(),
      extensionPluginRuntimeById: new Map(),
      extensionWorkflowsById: new Map(),
      extensionWorkflowRuntimeById: new Map(),
      domainInstanceMap,
      getDomainInstance: <T>(key: string): T | undefined =>
        domainInstanceMap.get(key) as T | undefined,
      setDomainInstance: (key: string, value: unknown): void => {
        if (value === undefined) domainInstanceMap.delete(key);
        else domainInstanceMap.set(key, value);
      },
      registerCaches: async () => undefined,
      resolveEnabledDomains,
      registerSingleTool: (toolDef: Tool) => {
        const builtTool = toolDef as Tool & {
          autocompleteHandlers?: Record<string, (value: string) => string[] | Promise<string[]>>;
        };
        if (builtTool.autocompleteHandlers) {
          base.toolAutocompleteHandlers.set(toolDef.name, builtTool.autocompleteHandlers);
        }
        return { remove: () => base.router.removeHandler(toolDef.name) };
      },
      reloadExtensions: async () => ({
        success: true,
        addedTools: 0,
        removedTools: 0,
        warnings: ['Extension reload is disabled in local CLI runtime'],
        errors: [],
      }),
      listExtensions: () => ({
        pluginCount: 0,
        workflowCount: 0,
        toolCount: 0,
        plugins: [],
        workflows: [],
        tools: [],
      }),
      ensureWorkflowsLoaded: async () => undefined,
      executeToolWithTracking: (toolName: string, toolArgs: ToolArgs) =>
        this.executeToolWithTracking(toolName, toolArgs),
    };

    const ctx = new Proxy<LocalRuntimeContext>(base, {
      get(target, prop, receiver) {
        if (typeof prop === 'string' && DOMAIN_INSTANCE_KEY_SET.has(prop)) {
          return domainInstanceMap.get(prop);
        }
        return Reflect.get(target, prop, receiver);
      },
      set(target, prop, value, receiver) {
        if (typeof prop === 'string' && DOMAIN_INSTANCE_KEY_SET.has(prop)) {
          if (value === undefined) domainInstanceMap.delete(prop);
          else domainInstanceMap.set(prop, value);
          return true;
        }
        return Reflect.set(target, prop, value, receiver);
      },
    });

    const depsEntries: Array<[string, unknown]> = [];
    const manifests = getAllManifests();
    const loadedByDomain = new Map(manifests.map((manifest) => [manifest.domain, manifest]));
    const allMeta = getLoaderMetadata();
    for (const meta of allMeta) {
      const loaded = loadedByDomain.get(meta.domain);
      const createProxy = (key: string) =>
        createDomainProxy(ctx, meta.domain, `${meta.domain}:${key}`, async () => {
          const manifest = loaded ?? (await ensureDomainLoaded(meta.domain));
          if (!manifest) throw new Error(`Failed to load domain ${meta.domain}`);
          const ensured = await manifest.ensure(ctx);
          if (key === manifest.depKey) return ensured as object;
          const secondary = ctx.getDomainInstance<object>(key);
          if (!secondary) throw new Error(`Domain ${meta.domain} did not initialize ${key}`);
          return secondary;
        });

      depsEntries.push([meta.depKey, createProxy(meta.depKey)]);
      for (const key of meta.secondaryDepKeys) {
        if (!depsEntries.some(([existing]) => existing === key)) {
          depsEntries.push([key, createProxy(key)]);
        }
      }
    }

    base.handlerDeps = Object.fromEntries(depsEntries);
    base.router = new ToolExecutionRouter(
      createToolHandlerMap(base.handlerDeps, new Set(selectedTools.map((tool) => tool.name))),
    );

    return ctx;
  }

  private async executeToolWithTracking(name: string, args: ToolArgs): Promise<ToolResponse> {
    this.ctx.setDomainInstance('activeToolArgs', args);
    try {
      const response = await this.ctx.router.execute(name, args);
      try {
        this.ctx.tokenBudget.recordToolCall(name, args, response);
      } catch {
        // Token-budget accounting must not break CLI calls.
      }
      recordRuntimeToolInvocation(this.ctx, name);
      return response;
    } finally {
      this.ctx.setDomainInstance('activeToolArgs', undefined);
    }
  }
}

export async function createCoreRuntime(
  options: CreateCoreRuntimeOptions = {},
): Promise<LocalCoreRuntime> {
  return LocalCoreRuntime.create(options);
}
