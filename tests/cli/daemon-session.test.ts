import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';

interface CliResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

const daemonStateDirs = new Set<string>();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function runCli(args: string[], env: NodeJS.ProcessEnv = {}): Promise<CliResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--import', 'tsx', 'src/cli.ts', ...args], {
      cwd: process.cwd(),
      env: { ...process.env, NO_COLOR: '1', ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

function parseStdout(result: CliResult): Record<string, unknown> {
  expect(result.stdout.trim().length).toBeGreaterThan(0);
  return JSON.parse(result.stdout) as Record<string, unknown>;
}

afterEach(async () => {
  for (const stateDir of daemonStateDirs) {
    await runCli(['daemon', 'stop', '--json'], { JSHOOK_DAEMON_STATE_DIR: stateDir });
    await rm(stateDir, { recursive: true, force: true });
  }
  daemonStateDirs.clear();
});

describe('jshook-cli daemon session CLI', () => {
  it('starts, reports status, serves a session-backed tool request, and stops', async () => {
    const stateDir = await mkdtemp(join(tmpdir(), 'jshook-cli-daemon-'));
    daemonStateDirs.add(stateDir);
    const env = {
      JSHOOK_DAEMON_STATE_DIR: stateDir,
      JSHOOK_DAEMON_SESSION_TTL_MS: '60000',
    };

    const start = await runCli(['daemon', 'start', '--json'], env);
    expect(start.code).toBe(0);
    const startEnvelope = parseStdout(start);
    expect(startEnvelope.success).toBe(true);
    expect((startEnvelope.data as { running?: boolean }).running).toBe(true);

    const describeResult = await runCli(
      ['tools', 'describe', 'detect_obfuscation', '--session', 'work', '--json'],
      env,
    );
    expect(describeResult.code).toBe(0);
    const describeEnvelope = parseStdout(describeResult);
    expect(describeEnvelope.success).toBe(true);
    expect((describeEnvelope.data as { name?: string }).name).toBe('detect_obfuscation');

    const status = await runCli(['daemon', 'status', '--json'], env);
    expect(status.code).toBe(0);
    const statusEnvelope = parseStdout(status);
    expect(statusEnvelope.success).toBe(true);
    expect((statusEnvelope.data as { running?: boolean }).running).toBe(true);
    expect(statusEnvelope.data).toEqual(
      expect.objectContaining({
        sessionTtlMs: 60000,
        maxSessions: expect.any(Number),
        sessionCount: 1,
      }),
    );
    expect((statusEnvelope.data as { sessions?: Array<Record<string, unknown>> }).sessions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'work',
          activeToolNames: expect.any(Array),
          enabledDomainNames: expect.any(Array),
          resources: expect.any(Array),
        }),
      ]),
    );

    const stop = await runCli(['daemon', 'stop', '--json'], env);
    expect(stop.code).toBe(0);
    const stopEnvelope = parseStdout(stop);
    expect(stopEnvelope.success).toBe(true);
    expect((stopEnvelope.data as { stopped?: boolean }).stopped).toBe(true);
  }, 120_000);

  it('returns a structured error when --session is used without a daemon', async () => {
    const stateDir = await mkdtemp(join(tmpdir(), 'jshook-cli-daemon-missing-'));
    daemonStateDirs.add(stateDir);
    const result = await runCli(
      ['tools', 'describe', 'detect_obfuscation', '--session', 'missing', '--json'],
      { JSHOOK_DAEMON_STATE_DIR: stateDir },
    );

    expect(result.code).toBe(1);
    const envelope = parseStdout(result);
    expect(envelope.success).toBe(false);
    expect((envelope.error as { code?: string }).code).toBe('INTERNAL');
    expect(envelope.hint).toBe('Run: jshook-cli daemon start --json');
  }, 60_000);

  it('reports stale state and cleans it on the next start', async () => {
    const stateDir = await mkdtemp(join(tmpdir(), 'jshook-cli-daemon-stale-'));
    daemonStateDirs.add(stateDir);
    const stateFile = join(stateDir, 'daemon.json');
    const logFile = join(stateDir, 'daemon.log');
    const env = { JSHOOK_DAEMON_STATE_DIR: stateDir };
    const staleState = {
      pid: 999999,
      port: 9,
      host: '127.0.0.1',
      token: 'stale-token',
      stateDir,
      stateFile,
      logFile,
      startedAt: new Date(0).toISOString(),
    };
    await writeFile(stateFile, JSON.stringify(staleState), 'utf8');

    const status = await runCli(['daemon', 'status', '--json'], env);
    expect(status.code).toBe(0);
    const statusEnvelope = parseStdout(status);
    expect(statusEnvelope.success).toBe(true);
    expect(statusEnvelope.data).toEqual(
      expect.objectContaining({
        running: false,
        stale: true,
        stateFile,
        hint: 'Run: jshook-cli daemon start --json',
      }),
    );

    const start = await runCli(['daemon', 'start', '--json'], env);
    expect(start.code).toBe(0);
    const startEnvelope = parseStdout(start);
    expect(startEnvelope.data).toEqual(
      expect.objectContaining({
        running: true,
        alreadyRunning: false,
        stateFile,
      }),
    );
  }, 120_000);

  it('serializes concurrent daemon starts for one state directory', async () => {
    const stateDir = await mkdtemp(join(tmpdir(), 'jshook-cli-daemon-race-'));
    daemonStateDirs.add(stateDir);
    const env = { JSHOOK_DAEMON_STATE_DIR: stateDir };

    const [first, second] = await Promise.all([
      runCli(['daemon', 'start', '--json'], env),
      runCli(['daemon', 'start', '--json'], env),
    ]);

    expect(first.code).toBe(0);
    expect(second.code).toBe(0);
    const envelopes = [parseStdout(first), parseStdout(second)];
    const results = envelopes.map((envelope) => envelope.data as Record<string, unknown>);
    expect(results).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ running: true, alreadyRunning: false }),
        expect.objectContaining({ running: true, alreadyRunning: true }),
      ]),
    );
    expect(new Set(results.map((result) => result.pid)).size).toBe(1);
  }, 120_000);

  it('rejects reusing a session name with a different profile', async () => {
    const stateDir = await mkdtemp(join(tmpdir(), 'jshook-cli-daemon-profile-'));
    daemonStateDirs.add(stateDir);
    const env = { JSHOOK_DAEMON_STATE_DIR: stateDir };

    const start = await runCli(['daemon', 'start', '--json'], env);
    expect(start.code).toBe(0);

    const first = await runCli(
      [
        'tools',
        'describe',
        'detect_obfuscation',
        '--session',
        'profile-mismatch',
        '--profile',
        'search',
        '--json',
      ],
      env,
    );
    expect(first.code).toBe(0);

    const second = await runCli(
      [
        'tools',
        'describe',
        'detect_obfuscation',
        '--session',
        'profile-mismatch',
        '--profile',
        'full',
        '--json',
      ],
      env,
    );
    expect(second.code).toBe(1);
    const envelope = parseStdout(second);
    expect(envelope.success).toBe(false);
    expect((envelope.error as { message?: string }).message).toContain(
      'already uses profile "search"',
    );
  }, 120_000);

  it('removes expired sessions during status cleanup', async () => {
    const stateDir = await mkdtemp(join(tmpdir(), 'jshook-cli-daemon-ttl-'));
    daemonStateDirs.add(stateDir);
    const env = {
      JSHOOK_DAEMON_STATE_DIR: stateDir,
      JSHOOK_DAEMON_SESSION_TTL_MS: '50',
    };

    const start = await runCli(['daemon', 'start', '--json'], env);
    expect(start.code).toBe(0);

    const describeResult = await runCli(
      ['tools', 'describe', 'detect_obfuscation', '--session', 'ttl-expire', '--json'],
      env,
    );
    expect(describeResult.code).toBe(0);

    await sleep(150);

    const status = await runCli(['daemon', 'status', '--json'], env);
    expect(status.code).toBe(0);
    const statusEnvelope = parseStdout(status);
    expect((statusEnvelope.data as { sessions?: Array<{ name: string }> }).sessions).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ name: 'ttl-expire' })]),
    );
  }, 120_000);

  it('closes one named session without stopping the daemon', async () => {
    const stateDir = await mkdtemp(join(tmpdir(), 'jshook-cli-daemon-close-'));
    daemonStateDirs.add(stateDir);
    const env = { JSHOOK_DAEMON_STATE_DIR: stateDir };

    const start = await runCli(['daemon', 'start', '--json'], env);
    expect(start.code).toBe(0);

    const describeResult = await runCli(
      ['tools', 'describe', 'detect_obfuscation', '--session', 'close-me', '--json'],
      env,
    );
    expect(describeResult.code).toBe(0);

    const close = await runCli(['daemon', 'session', 'close', 'close-me', '--json'], env);
    expect(close.code).toBe(0);
    const closeEnvelope = parseStdout(close);
    expect(closeEnvelope.success).toBe(true);
    expect(closeEnvelope.data).toEqual(
      expect.objectContaining({
        running: true,
        session: 'close-me',
        closed: true,
      }),
    );

    const status = await runCli(['daemon', 'status', '--json'], env);
    expect(status.code).toBe(0);
    const statusEnvelope = parseStdout(status);
    expect((statusEnvelope.data as { running?: boolean }).running).toBe(true);
    expect((statusEnvelope.data as { sessions?: Array<{ name: string }> }).sessions).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ name: 'close-me' })]),
    );

    const closeAgain = await runCli(['daemon', 'session', 'close', 'close-me', '--json'], env);
    expect(closeAgain.code).toBe(0);
    expect((parseStdout(closeAgain).data as { closed?: boolean }).closed).toBe(false);
  }, 120_000);

  const browserSmoke = process.env.JSHOOK_DAEMON_BROWSER_SMOKE === '1' ? it : it.skip;

  browserSmoke(
    'reuses a real browser session across launch and navigation commands',
    async () => {
      const stateDir = await mkdtemp(join(tmpdir(), 'jshook-cli-daemon-browser-'));
      daemonStateDirs.add(stateDir);
      const env = {
        JSHOOK_DAEMON_STATE_DIR: stateDir,
        JSHOOK_DAEMON_SESSION_TTL_MS: '60000',
      };

      const start = await runCli(['daemon', 'start', '--json'], env);
      expect(start.code).toBe(0);

      const launch = await runCli(
        [
          'tools',
          'call',
          'browser_launch',
          '--session',
          'browser-smoke',
          '--json',
          '--args',
          JSON.stringify({
            headless: true,
            args: ['--no-sandbox', '--disable-setuid-sandbox'],
          }),
        ],
        env,
      );
      expect(launch.code).toBe(0);
      expect(parseStdout(launch).success).toBe(true);

      const html = '<!doctype html><title>daemon browser smoke</title><h1>ok</h1>';
      const navigate = await runCli(
        [
          'tools',
          'call',
          'page_navigate',
          '--session',
          'browser-smoke',
          '--json',
          '--args',
          JSON.stringify({
            url: `data:text/html,${encodeURIComponent(html)}`,
            waitUntil: 'load',
            timeout: 15000,
          }),
        ],
        env,
      );
      expect(navigate.code).toBe(0);
      const navigateEnvelope = parseStdout(navigate);
      expect(navigateEnvelope.success).toBe(true);
      expect(navigateEnvelope.data).toEqual(
        expect.objectContaining({
          title: 'daemon browser smoke',
        }),
      );

      const status = await runCli(['daemon', 'status', '--json'], env);
      const statusEnvelope = parseStdout(status);
      expect(statusEnvelope.data).toEqual(
        expect.objectContaining({
          sessions: expect.arrayContaining([
            expect.objectContaining({
              name: 'browser-smoke',
              activeTools: expect.any(Number),
              enabledDomains: expect.any(Number),
              activeToolNames: expect.any(Array),
              enabledDomainNames: expect.any(Array),
              resources: expect.any(Array),
            }),
          ]),
        }),
      );
    },
    180_000,
  );
});
