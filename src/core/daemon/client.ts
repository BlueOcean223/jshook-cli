import { readFile, rm } from 'node:fs/promises';
import { createCoreRuntime } from '@core/runtime';
import { getConfig } from '@utils/config';
import { logger } from '@utils/logger';
import type { CoreContext, CoreLogger, CoreToolSummary, ToolProfile } from '@core/context';
import type {
  DaemonEnvelope,
  DaemonOperation,
  DaemonRpcRequest,
  DaemonSessionCloseResult,
  DaemonStartResult,
  DaemonState,
  DaemonStatus,
  DaemonStatusResult,
  DaemonStopResult,
} from './protocol';
import { getDaemonLogFile, getDaemonStateFile, resolveDaemonStateDir } from './protocol';

export class DaemonClientError extends Error {
  readonly code: string;
  readonly details?: unknown;
  readonly hint?: string;

  constructor(code: string, message: string, options: { details?: unknown; hint?: string } = {}) {
    super(message);
    this.name = 'DaemonClientError';
    this.code = code;
    this.details = options.details;
    this.hint = options.hint;
  }
}

export interface DaemonClientOptions {
  stateDir?: string;
}

export interface DaemonSessionRuntimeOptions extends DaemonClientOptions {
  session: string;
  profile: ToolProfile;
}

async function readDaemonState(stateDir?: string): Promise<DaemonState> {
  const resolvedStateDir = resolveDaemonStateDir(stateDir);
  const stateFile = getDaemonStateFile(resolvedStateDir);
  try {
    return JSON.parse(await readFile(stateFile, 'utf8')) as DaemonState;
  } catch (error) {
    throw new DaemonClientError('INTERNAL', 'jshook-cli daemon is not running', {
      details: error instanceof Error ? error.message : String(error),
      hint: 'Run: jshook-cli daemon start --json',
    });
  }
}

async function requestDaemon<T>(
  state: DaemonState,
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`http://${state.host}:${state.port}${path}`, {
      method: options.method ?? 'GET',
      headers: {
        authorization: `Bearer ${state.token}`,
        ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch (error) {
    throw new DaemonClientError('INTERNAL', 'Failed to reach jshook-cli daemon', {
      details: error instanceof Error ? error.message : String(error),
      hint: 'Run: jshook-cli daemon status --json',
    });
  }

  const text = await response.text();
  let envelope: DaemonEnvelope<T>;
  try {
    envelope = JSON.parse(text) as DaemonEnvelope<T>;
  } catch {
    throw new DaemonClientError('INTERNAL', `Invalid daemon response: HTTP ${response.status}`, {
      details: text.slice(0, 500),
    });
  }

  if (!response.ok || !envelope.success) {
    const error = envelope.error;
    throw new DaemonClientError(
      error?.code ?? 'INTERNAL',
      error?.message ?? 'Daemon request failed',
      {
        details: error?.details,
        hint: envelope.hint,
      },
    );
  }

  return envelope.data as T;
}

export async function pingDaemon(stateDir?: string): Promise<DaemonStatus | null> {
  try {
    const state = await readDaemonState(stateDir);
    return await requestDaemon<DaemonStatus>(state, '/status');
  } catch {
    return null;
  }
}

export async function getDaemonStatus(stateDir?: string): Promise<DaemonStatusResult> {
  const resolvedStateDir = resolveDaemonStateDir(stateDir);
  const stateFile = getDaemonStateFile(resolvedStateDir);
  const logFile = getDaemonLogFile(resolvedStateDir);
  let state: DaemonState | null = null;

  try {
    state = JSON.parse(await readFile(stateFile, 'utf8')) as DaemonState;
  } catch (error) {
    return {
      running: false,
      stateDir: resolvedStateDir,
      stateFile,
      logFile,
      hint: 'Run: jshook-cli daemon start --json',
      details: error instanceof Error ? error.message : String(error),
    };
  }

  try {
    return await requestDaemon<DaemonStatus>(state, '/status');
  } catch (error) {
    return {
      running: false,
      stateDir: resolvedStateDir,
      stateFile,
      logFile: state.logFile || logFile,
      stale: true,
      pid: state.pid,
      port: state.port,
      host: state.host,
      startedAt: state.startedAt,
      hint: 'Run: jshook-cli daemon start --json',
      details: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function removeDaemonStateFile(stateDir?: string): Promise<void> {
  const resolvedStateDir = resolveDaemonStateDir(stateDir);
  await rm(getDaemonStateFile(resolvedStateDir), { force: true });
}

export async function stopDaemon(stateDir?: string): Promise<DaemonStopResult> {
  const resolvedStateDir = resolveDaemonStateDir(stateDir);
  const stateFile = getDaemonStateFile(resolvedStateDir);
  let state: DaemonState;
  try {
    state = await readDaemonState(resolvedStateDir);
  } catch {
    await rm(stateFile, { force: true });
    return { running: false, stopped: false, stateFile };
  }

  try {
    const result = await requestDaemon<DaemonStopResult>(state, '/shutdown', { method: 'POST' });
    await rm(stateFile, { force: true });
    return result;
  } catch (error) {
    await rm(stateFile, { force: true });
    if (error instanceof DaemonClientError) {
      return { running: false, stopped: false, stateFile };
    }
    throw error;
  }
}

export async function closeDaemonSession(
  session: string,
  stateDir?: string,
): Promise<DaemonSessionCloseResult> {
  const state = await readDaemonState(stateDir);
  return requestDaemon<DaemonSessionCloseResult>(state, '/sessions/close', {
    method: 'POST',
    body: { session },
  });
}

async function callRpc<T>(
  stateDir: string | undefined,
  session: string,
  profile: ToolProfile,
  operation: DaemonOperation,
): Promise<T> {
  const state = await readDaemonState(stateDir);
  const request: DaemonRpcRequest = { session, profile, operation };
  return requestDaemon<T>(state, '/rpc', { method: 'POST', body: request });
}

export class DaemonSessionRuntime implements CoreContext {
  readonly config = getConfig();
  readonly logger: CoreLogger = logger;
  readonly session: string;
  readonly profile: ToolProfile;
  private readonly stateDir?: string;

  constructor(options: DaemonSessionRuntimeOptions) {
    this.session = options.session;
    this.profile = options.profile;
    this.stateDir = options.stateDir;
  }

  listTools(options: { domain?: string; profile?: ToolProfile } = {}): CoreToolSummary[] {
    throw new DaemonClientError('INTERNAL', 'Use listToolsAsync for daemon-backed sessions', {
      details: options,
    });
  }

  async listToolsAsync(
    options: { domain?: string; profile?: ToolProfile } = {},
  ): Promise<CoreToolSummary[]> {
    return callRpc<CoreToolSummary[]>(
      this.stateDir,
      this.session,
      options.profile ?? this.profile,
      {
        type: 'tools.list',
        domain: options.domain,
      },
    );
  }

  describeTool(_name: string): CoreToolSummary | null {
    throw new DaemonClientError('INTERNAL', 'Use describeToolAsync for daemon-backed sessions');
  }

  async describeToolAsync(name: string): Promise<CoreToolSummary | null> {
    return callRpc<CoreToolSummary | null>(this.stateDir, this.session, this.profile, {
      type: 'tools.describe',
      tool: name,
    });
  }

  async searchTools(query: string, options: { top?: number } = {}): Promise<unknown[]> {
    return callRpc<unknown[]>(this.stateDir, this.session, this.profile, {
      type: 'tools.search',
      query,
      top: options.top,
    });
  }

  async routeTools(
    task: string,
    options: { maxRecommendations?: number; preferredDomain?: string } = {},
  ): Promise<unknown> {
    return callRpc<unknown>(this.stateDir, this.session, this.profile, {
      type: 'tools.route',
      task,
      maxRecommendations: options.maxRecommendations,
      preferredDomain: options.preferredDomain,
    });
  }

  async invokeTool(name: string, args: Record<string, unknown>): Promise<unknown> {
    return callRpc<unknown>(this.stateDir, this.session, this.profile, {
      type: 'tools.call',
      tool: name,
      args,
    });
  }

  async close(): Promise<void> {
    return undefined;
  }
}

export type CliRuntime = Awaited<ReturnType<typeof createCoreRuntime>> | DaemonSessionRuntime;

export function isDaemonSessionRuntime(runtime: CliRuntime): runtime is DaemonSessionRuntime {
  return runtime instanceof DaemonSessionRuntime;
}

export type {
  DaemonSessionCloseResult,
  DaemonStartResult,
  DaemonStatus,
  DaemonStatusResult,
  DaemonStopResult,
};
