import { chmod, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createCoreRuntime, type LocalCoreRuntime } from '@core/runtime';
import type { ToolProfile } from '@core/context';
import type {
  DaemonEnvelope,
  DaemonOperation,
  DaemonRpcRequest,
  DaemonSessionCloseResult,
  DaemonSessionSummary,
  DaemonState,
  DaemonStatus,
  DaemonStopResult,
} from './protocol';
import { getDaemonLogFile, getDaemonStateFile, resolveDaemonStateDir } from './protocol';

interface ServeDaemonOptions {
  stateDir?: string;
  token?: string;
  logFile?: string;
  sessionTtlMs?: number;
  maxSessions?: number;
}

interface RuntimeSession {
  name: string;
  profile: ToolProfile;
  runtime: LocalCoreRuntime;
  createdAtMs: number;
  lastAccessedAtMs: number;
}

const DEFAULT_SESSION_TTL_MS = 30 * 60 * 1000;
const DEFAULT_MAX_SESSIONS = 32;
const DEFAULT_MAX_BODY_BYTES = 64 * 1024 * 1024;

function success<T>(data: T): DaemonEnvelope<T> {
  return { success: true, data };
}

function failure(
  code: DaemonEnvelope['error'] extends infer E ? (E extends { code: infer C } ? C : never) : never,
  message: string,
  options: { details?: unknown; hint?: string } = {},
): DaemonEnvelope {
  return {
    success: false,
    error: { code, message, details: options.details },
    hint: options.hint,
  };
}

function writeJson<T>(res: ServerResponse, statusCode: number, envelope: DaemonEnvelope<T>): void {
  res.writeHead(statusCode, { 'content-type': 'application/json; charset=utf-8' });
  res.end(`${JSON.stringify(envelope)}\n`);
}

function isAuthorized(req: IncomingMessage, token: string): boolean {
  return req.headers.authorization === `Bearer ${token}`;
}

async function readJsonBody(req: IncomingMessage, maxBodyBytes: number): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buffer.byteLength;
    if (total > maxBodyBytes) {
      throw new Error(`Request body exceeds ${maxBodyBytes} bytes`);
    }
    chunks.push(buffer);
  }
  if (chunks.length === 0) return {};
  const text = Buffer.concat(chunks).toString('utf8');
  return text.trim().length === 0 ? {} : JSON.parse(text);
}

function getEnvPositiveInt(name: string): number | undefined {
  const value = process.env[name];
  if (!value) return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function sessionSummary(session: RuntimeSession): DaemonSessionSummary {
  const diagnostics = session.runtime.getSessionDiagnostics();
  return {
    name: session.name,
    profile: session.profile,
    createdAt: new Date(session.createdAtMs).toISOString(),
    lastAccessedAt: new Date(session.lastAccessedAtMs).toISOString(),
    activeTools: diagnostics.activeToolNames.length,
    enabledDomains: diagnostics.enabledDomains.length,
    activeToolNames: diagnostics.activeToolNames,
    enabledDomainNames: diagnostics.enabledDomains,
    resources: diagnostics.resources,
  };
}

async function executeOperation(
  session: RuntimeSession,
  operation: DaemonOperation,
): Promise<unknown> {
  switch (operation.type) {
    case 'tools.list':
      return session.runtime.listTools({ domain: operation.domain, profile: session.profile });
    case 'tools.search':
      return session.runtime.searchTools(operation.query, { top: operation.top });
    case 'tools.route':
      return session.runtime.routeTools(operation.task, {
        maxRecommendations: operation.maxRecommendations,
        preferredDomain: operation.preferredDomain,
      });
    case 'tools.describe': {
      const described = await session.runtime.describeToolAsync(operation.tool);
      if (!described) throw new Error(`Tool not found: ${operation.tool}`);
      return described;
    }
    case 'tools.call':
      return session.runtime.invokeTool(operation.tool, operation.args);
  }
}

export async function serveDaemon(options: ServeDaemonOptions): Promise<void> {
  const token = options.token ?? process.env.JSHOOK_DAEMON_TOKEN;
  if (!token) {
    throw new Error('Missing daemon token');
  }

  const stateDir = resolveDaemonStateDir(options.stateDir);
  const stateFile = getDaemonStateFile(stateDir);
  const logFile = options.logFile ?? getDaemonLogFile(stateDir);
  const sessionTtlMs =
    options.sessionTtlMs ??
    getEnvPositiveInt('JSHOOK_DAEMON_SESSION_TTL_MS') ??
    DEFAULT_SESSION_TTL_MS;
  const maxSessions =
    options.maxSessions ?? getEnvPositiveInt('JSHOOK_DAEMON_MAX_SESSIONS') ?? DEFAULT_MAX_SESSIONS;
  const maxBodyBytes = getEnvPositiveInt('JSHOOK_DAEMON_MAX_BODY_BYTES') ?? DEFAULT_MAX_BODY_BYTES;
  const sessions = new Map<string, RuntimeSession>();

  await mkdir(stateDir, { recursive: true, mode: 0o700 });
  await chmod(stateDir, 0o700).catch(() => undefined);

  async function closeSession(session: RuntimeSession): Promise<void> {
    sessions.delete(session.name);
    await session.runtime.close().catch(() => undefined);
  }

  async function cleanupExpiredSessions(now = Date.now()): Promise<void> {
    for (const session of sessions.values()) {
      if (now - session.lastAccessedAtMs > sessionTtlMs) {
        await closeSession(session);
      }
    }
    while (sessions.size > maxSessions) {
      const oldest = [...sessions.values()].toSorted(
        (a, b) => a.lastAccessedAtMs - b.lastAccessedAtMs,
      )[0];
      if (!oldest) break;
      await closeSession(oldest);
    }
  }

  async function getSession(name: string, profile: ToolProfile): Promise<RuntimeSession> {
    const existing = sessions.get(name);
    if (existing) {
      if (existing.profile !== profile) {
        throw new Error(`Session "${name}" already uses profile "${existing.profile}"`);
      }
      existing.lastAccessedAtMs = Date.now();
      return existing;
    }

    const now = Date.now();
    const runtime = await createCoreRuntime({ profile });
    const session: RuntimeSession = {
      name,
      profile,
      runtime,
      createdAtMs: now,
      lastAccessedAtMs: now,
    };
    sessions.set(name, session);
    await cleanupExpiredSessions(now);
    return session;
  }

  function buildStatus(serverPort: number): DaemonStatus {
    return {
      running: true,
      pid: process.pid,
      port: serverPort,
      host: '127.0.0.1',
      startedAt,
      stateFile,
      logFile,
      sessionTtlMs,
      maxSessions,
      sessionCount: sessions.size,
      sessions: [...sessions.values()].map(sessionSummary),
    };
  }

  let resolveShutdown: (() => void) | undefined;
  const shutdownPromise = new Promise<void>((resolve) => {
    resolveShutdown = resolve;
  });
  const startedAt = new Date().toISOString();

  const server = createServer((req, res) => {
    void (async () => {
      if (!isAuthorized(req, token)) {
        writeJson(res, 401, failure('VALIDATION', 'Unauthorized daemon request'));
        return;
      }

      if (req.method === 'GET' && req.url === '/status') {
        await cleanupExpiredSessions();
        const address = server.address();
        const port = typeof address === 'object' && address ? address.port : 0;
        writeJson(res, 200, success(buildStatus(port)));
        return;
      }

      if (req.method === 'POST' && req.url === '/rpc') {
        try {
          const body = (await readJsonBody(req, maxBodyBytes)) as Partial<DaemonRpcRequest>;
          if (!body.session || typeof body.session !== 'string') {
            writeJson(res, 400, failure('VALIDATION', 'Missing daemon session name'));
            return;
          }
          if (body.profile !== 'search' && body.profile !== 'workflow' && body.profile !== 'full') {
            writeJson(res, 400, failure('VALIDATION', 'Invalid daemon profile'));
            return;
          }
          if (!body.operation || typeof body.operation !== 'object') {
            writeJson(res, 400, failure('VALIDATION', 'Missing daemon operation'));
            return;
          }

          const session = await getSession(body.session, body.profile);
          const data = await executeOperation(session, body.operation as DaemonOperation);
          writeJson(res, 200, success(data));
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          const code = /not found|unknown tool/i.test(message)
            ? 'NOT_FOUND'
            : /invalid|missing|required|json|parse|profile/i.test(message)
              ? 'VALIDATION'
              : 'INVOKE_FAILED';
          writeJson(res, code === 'NOT_FOUND' ? 404 : 500, failure(code, message));
        }
        return;
      }

      if (req.method === 'POST' && req.url === '/shutdown') {
        const data: DaemonStopResult = { running: false, stopped: true, stateFile };
        writeJson(res, 200, success(data));
        resolveShutdown?.();
        return;
      }

      if (req.method === 'POST' && req.url === '/sessions/close') {
        const body = (await readJsonBody(req, maxBodyBytes)) as { session?: unknown };
        if (typeof body.session !== 'string' || body.session.length === 0) {
          writeJson(res, 400, failure('VALIDATION', 'Missing daemon session name'));
          return;
        }

        await cleanupExpiredSessions();
        const session = sessions.get(body.session);
        if (session) {
          await closeSession(session);
        }

        const data: DaemonSessionCloseResult = {
          running: true,
          session: body.session,
          closed: session !== undefined,
          stateFile,
        };
        writeJson(res, 200, success(data));
        return;
      }

      writeJson(
        res,
        404,
        failure('NOT_FOUND', `Unknown daemon endpoint: ${req.method} ${req.url}`),
      );
    })().catch((error) => {
      const message = error instanceof Error ? error.message : String(error);
      writeJson(res, 500, failure('INTERNAL', message));
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });

  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const state: DaemonState = {
    pid: process.pid,
    port,
    host: '127.0.0.1',
    token,
    stateDir,
    stateFile,
    logFile,
    startedAt,
  };
  const tempStateFile = `${stateFile}.${process.pid}.tmp`;
  await writeFile(tempStateFile, JSON.stringify(state, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
  await rename(tempStateFile, stateFile);
  await chmod(stateFile, 0o600).catch(() => undefined);

  const sweep = setInterval(
    () => {
      void cleanupExpiredSessions();
    },
    Math.min(60_000, sessionTtlMs),
  );
  sweep.unref();

  await shutdownPromise;
  clearInterval(sweep);
  await Promise.all([...sessions.values()].map((session) => closeSession(session)));
  await rm(stateFile, { force: true });
  await new Promise<void>((resolve) => server.close(() => resolve()));
}
