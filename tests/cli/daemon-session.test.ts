import { mkdtemp, rm } from 'node:fs/promises';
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

describe('jshook daemon session CLI', () => {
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
    expect((statusEnvelope.data as { sessions?: Array<{ name: string }> }).sessions).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: 'work' })]),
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
    expect(envelope.hint).toBe('Run: jshook daemon start --json');
  }, 60_000);
});
