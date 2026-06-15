import { spawn } from 'node:child_process';
import { describe, expect, it } from 'vitest';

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

describe('jshook tools protocol CLI', () => {
  it('lists tools as a JSON envelope', async () => {
    const result = await runCli(['tools', 'list', '--json']);
    expect(result.code).toBe(0);
    const envelope = parseStdout(result);
    expect(envelope.success).toBe(true);
    expect(envelope.command).toBe('tools list');
    expect(Array.isArray(envelope.data)).toBe(true);
  }, 60_000);

  it('describes a tool schema as a JSON envelope', async () => {
    const result = await runCli(['tools', 'describe', 'detect_obfuscation', '--json']);
    expect(result.code).toBe(0);
    const envelope = parseStdout(result);
    expect(envelope.success).toBe(true);
    expect(envelope.command).toBe('tools describe');
    expect((envelope.data as { name?: string }).name).toBe('detect_obfuscation');
  }, 60_000);

  it('returns JSON error envelopes without polluting stdout', async () => {
    const result = await runCli(['tools', 'describe', 'not_a_tool', '--json']);
    expect(result.code).toBe(1);
    const envelope = parseStdout(result);
    expect(envelope.success).toBe(false);
    expect((envelope.error as { code?: string }).code).toBe('NOT_FOUND');
    expect(() => JSON.parse(result.stdout)).not.toThrow();
  }, 60_000);
});
