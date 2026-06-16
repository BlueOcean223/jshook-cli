import { spawn } from 'node:child_process';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { successEnvelope, writeEnvelope } from '../../src/cli/output';

interface CliResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

function runCli(args: string[]): Promise<CliResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--import', 'tsx', 'src/cli.ts', ...args], {
      cwd: process.cwd(),
      env: { ...process.env, NO_COLOR: '1' },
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

function stdoutLineCount(result: CliResult): number {
  return result.stdout.trimEnd().split(/\r?\n/u).length;
}

describe('CLI output contract', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('emits compact JSON for --json', async () => {
    const result = await runCli(['tools', 'describe', 'detect_obfuscation', '--json']);
    expect(result.code).toBe(0);
    expect(stdoutLineCount(result)).toBe(1);
    expect(parseStdout(result).success).toBe(true);
  }, 60_000);

  it('emits compact JSON for --format json', async () => {
    const result = await runCli(['tools', 'describe', 'detect_obfuscation', '--format', 'json']);
    expect(result.code).toBe(0);
    expect(stdoutLineCount(result)).toBe(1);
    expect(parseStdout(result).success).toBe(true);
  }, 60_000);

  it('lets --json override --format pretty', async () => {
    const result = await runCli([
      'tools',
      'describe',
      'detect_obfuscation',
      '--json',
      '--format',
      'pretty',
    ]);
    expect(result.code).toBe(0);
    expect(stdoutLineCount(result)).toBe(1);
    expect(parseStdout(result).success).toBe(true);
  }, 60_000);

  it('emits pretty JSON for --format pretty even when stdout is piped', async () => {
    const result = await runCli(['tools', 'describe', 'detect_obfuscation', '--format', 'pretty']);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('\n  "success": true');
    expect(parseStdout(result).success).toBe(true);
  }, 60_000);

  it('emits JSON Lines for --format ndjson', async () => {
    const result = await runCli(['tools', 'describe', 'detect_obfuscation', '--format', 'ndjson']);
    expect(result.code).toBe(0);
    expect(stdoutLineCount(result)).toBe(1);
    expect(parseStdout(result).success).toBe(true);
  }, 60_000);

  it('emits compact JSON by default when stdout is not a TTY', async () => {
    const result = await runCli(['tools', 'describe', 'detect_obfuscation']);
    expect(result.code).toBe(0);
    expect(stdoutLineCount(result)).toBe(1);
    expect(parseStdout(result).success).toBe(true);
  }, 60_000);

  it('emits pretty JSON by default when stdout is a TTY', () => {
    const previousNoColor = process.env.NO_COLOR;
    process.env.NO_COLOR = '1';
    const isTtyDescriptor = Object.getOwnPropertyDescriptor(process.stdout, 'isTTY');
    Object.defineProperty(process.stdout, 'isTTY', { configurable: true, value: true });

    let written = '';
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array): boolean => {
      written += String(chunk);
      return true;
    });

    try {
      writeEnvelope(successEnvelope('unit', { value: 1 }), {});
    } finally {
      if (isTtyDescriptor) {
        Object.defineProperty(process.stdout, 'isTTY', isTtyDescriptor);
      } else {
        delete (process.stdout as { isTTY?: boolean }).isTTY;
      }
      if (previousNoColor === undefined) {
        delete process.env.NO_COLOR;
      } else {
        process.env.NO_COLOR = previousNoColor;
      }
    }

    expect(written).toContain('\n  "success": true');
    expect(JSON.parse(written)).toMatchObject({ success: true, command: 'unit' });
  });

  it('emits parseable JSON error envelopes on stdout', async () => {
    const result = await runCli(['tools', 'describe', 'not_a_tool', '--json']);
    expect(result.code).toBe(1);
    const envelope = parseStdout(result);
    expect(envelope.success).toBe(false);
    expect((envelope.error as { code?: string }).code).toBe('NOT_FOUND');
    expect(result.stderr).toContain('NOT_FOUND');
  }, 60_000);
});
