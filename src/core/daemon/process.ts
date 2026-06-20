import { spawn } from 'node:child_process';
import { closeSync, openSync } from 'node:fs';
import { chmod, mkdir, open, readFile, rm, stat } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import type { DaemonStartResult, DaemonState } from './protocol';
import {
  getDaemonLockFile,
  getDaemonLogFile,
  getDaemonStateFile,
  resolveDaemonStateDir,
} from './protocol';
import { pingDaemon, removeDaemonStateFile } from './client';

export interface StartDaemonOptions {
  stateDir?: string;
}

const START_LOCK_STALE_MS = 30_000;
const START_LOCK_TIMEOUT_MS = 20_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
}

async function readStateFile(stateFile: string): Promise<DaemonState | null> {
  try {
    return JSON.parse(await readFile(stateFile, 'utf8')) as DaemonState;
  } catch {
    return null;
  }
}

function resolveEntryPoint(): string {
  const entry = process.argv[1];
  if (!entry) {
    throw new Error('Unable to resolve current CLI entry point for daemon start');
  }
  return resolve(entry);
}

async function isStaleStartLock(lockFile: string): Promise<boolean> {
  try {
    const info = await stat(lockFile);
    return Date.now() - info.mtimeMs > START_LOCK_STALE_MS;
  } catch {
    return true;
  }
}

async function acquireStartLock(stateDir: string): Promise<() => Promise<void>> {
  const lockFile = getDaemonLockFile(stateDir);
  const deadline = Date.now() + START_LOCK_TIMEOUT_MS;

  while (Date.now() < deadline) {
    try {
      const handle = await open(lockFile, 'wx', 0o600);
      await handle.writeFile(
        JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }),
        'utf8',
      );
      return async () => {
        await handle.close().catch(() => undefined);
        await rm(lockFile, { force: true }).catch(() => undefined);
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
        throw error;
      }
      if (await isStaleStartLock(lockFile)) {
        await rm(lockFile, { force: true }).catch(() => undefined);
        continue;
      }
      await sleep(100);
    }
  }

  throw new Error('Another jshook-cli daemon start is already in progress. Try again shortly.');
}

export async function startDaemon(options: StartDaemonOptions = {}): Promise<DaemonStartResult> {
  const stateDir = resolveDaemonStateDir(options.stateDir);
  const stateFile = getDaemonStateFile(stateDir);
  const logFile = getDaemonLogFile(stateDir);

  await mkdir(stateDir, { recursive: true, mode: 0o700 });
  await chmod(stateDir, 0o700).catch(() => undefined);

  const releaseLock = await acquireStartLock(stateDir);
  try {
    const existing = await pingDaemon(stateDir);
    if (existing) {
      return {
        running: true,
        alreadyRunning: true,
        pid: existing.pid,
        port: existing.port,
        host: existing.host,
        stateFile: existing.stateFile,
        logFile: existing.logFile,
        startedAt: existing.startedAt,
      };
    }
    await removeDaemonStateFile(stateDir);

    const token = randomBytes(32).toString('hex');
    const logFd = openSync(logFile, 'a', 0o600);
    try {
      const child = spawn(
        process.execPath,
        [
          ...process.execArgv,
          resolveEntryPoint(),
          'daemon',
          'serve',
          '--state-dir',
          stateDir,
          '--log-file',
          logFile,
        ],
        {
          cwd: process.cwd(),
          detached: true,
          env: {
            ...process.env,
            JSHOOK_DAEMON_TOKEN: token,
          },
          stdio: ['ignore', logFd, logFd],
          windowsHide: true,
        },
      );
      child.unref();
    } finally {
      closeSync(logFd);
    }

    const deadline = Date.now() + 15_000;
    let lastState: DaemonState | null = null;
    while (Date.now() < deadline) {
      lastState = await readStateFile(stateFile);
      if (lastState) {
        const status = await pingDaemon(stateDir);
        if (status) {
          return {
            running: true,
            alreadyRunning: false,
            pid: status.pid,
            port: status.port,
            host: status.host,
            stateFile: status.stateFile,
            logFile: status.logFile,
            startedAt: status.startedAt,
          };
        }
      }
      await sleep(150);
    }

    await rm(stateFile, { force: true });
    throw new Error(
      `Timed out waiting for jshook-cli daemon to start. See log: ${lastState?.logFile ?? logFile}`,
    );
  } finally {
    await releaseLock();
  }
}
