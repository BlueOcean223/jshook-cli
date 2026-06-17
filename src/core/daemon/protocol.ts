import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import type { ToolProfile } from '@core/context';

export type DaemonErrorCode =
  | 'VALIDATION'
  | 'NOT_FOUND'
  | 'ACTIVATION_FAILED'
  | 'INVOKE_FAILED'
  | 'INTERNAL';

export interface DaemonError {
  code: DaemonErrorCode;
  message: string;
  details?: unknown;
}

export interface DaemonEnvelope<T = unknown> {
  success: boolean;
  data?: T;
  error?: DaemonError;
  hint?: string;
}

export interface DaemonState {
  pid: number;
  port: number;
  host: '127.0.0.1';
  token: string;
  stateDir: string;
  stateFile: string;
  logFile: string;
  startedAt: string;
}

export type DaemonOperation =
  | {
      type: 'tools.list';
      domain?: string;
    }
  | {
      type: 'tools.search';
      query: string;
      top?: number;
    }
  | {
      type: 'tools.route';
      task: string;
      maxRecommendations?: number;
      preferredDomain?: string;
    }
  | {
      type: 'tools.describe';
      tool: string;
    }
  | {
      type: 'tools.call';
      tool: string;
      args: Record<string, unknown>;
    };

export interface DaemonRpcRequest {
  session: string;
  profile: ToolProfile;
  operation: DaemonOperation;
}

export interface DaemonRuntimeResourceSummary {
  key: string;
  lifecycle: string[];
  status?: unknown;
}

export interface DaemonSessionSummary {
  name: string;
  profile: ToolProfile;
  createdAt: string;
  lastAccessedAt: string;
  activeTools: number;
  enabledDomains: number;
  activeToolNames: string[];
  enabledDomainNames: string[];
  resources: DaemonRuntimeResourceSummary[];
}

export interface DaemonStatus {
  running: boolean;
  pid: number;
  port: number;
  host: '127.0.0.1';
  startedAt: string;
  stateFile: string;
  logFile: string;
  sessionTtlMs: number;
  maxSessions: number;
  sessionCount: number;
  sessions: DaemonSessionSummary[];
}

export interface DaemonStoppedStatus {
  running: false;
  stateDir: string;
  stateFile: string;
  logFile: string;
  stale?: boolean;
  pid?: number;
  port?: number;
  host?: '127.0.0.1';
  startedAt?: string;
  hint: string;
  details?: unknown;
}

export type DaemonStatusResult = DaemonStatus | DaemonStoppedStatus;

export interface DaemonStartResult {
  running: boolean;
  alreadyRunning: boolean;
  pid: number;
  port: number;
  host: '127.0.0.1';
  stateFile: string;
  logFile: string;
  startedAt: string;
}

export interface DaemonStopResult {
  running: boolean;
  stopped: boolean;
  stateFile: string;
}

export interface DaemonSessionCloseResult {
  running: boolean;
  session: string;
  closed: boolean;
  stateFile: string;
}

export function resolveDaemonStateDir(explicit?: string): string {
  const configured = explicit ?? process.env.JSHOOK_DAEMON_STATE_DIR;
  if (configured && configured.trim().length > 0) {
    return resolve(configured);
  }
  return join(homedir(), '.jshook-cli', 'daemon');
}

export function getDaemonStateFile(stateDir: string): string {
  return join(stateDir, 'daemon.json');
}

export function getDaemonLogFile(stateDir: string): string {
  return join(stateDir, 'daemon.log');
}

export function getDaemonLockFile(stateDir: string): string {
  return join(stateDir, 'daemon.lock');
}
