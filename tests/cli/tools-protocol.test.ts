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

describe('jshook-cli tools protocol CLI', () => {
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

  it('searches full discovery results with domain and tier metadata', async () => {
    const result = await runCli(['tools', 'search', 'adb', '--top', '3', '--json']);
    expect(result.code).toBe(0);
    const envelope = parseStdout(result);
    expect(envelope.success).toBe(true);
    const results = envelope.data as Array<{ domain?: string; tier?: string }>;
    expect(results.length).toBeGreaterThan(0);
    expect(results.every((item) => typeof item.domain === 'string')).toBe(true);
    expect(results.every((item) => typeof item.tier === 'string')).toBe(true);
  }, 60_000);

  it('routes tasks with CLI-native next actions', async () => {
    const result = await runCli([
      'tools',
      'route',
      'collect scripts from a page and detect obfuscation',
      '--top',
      '2',
      '--json',
    ]);
    expect(result.code).toBe(0);
    const envelope = parseStdout(result);
    expect(envelope.success).toBe(true);
    const data = envelope.data as { task?: string; nextActions?: Array<{ command?: string }> };
    expect(data.task).toContain('collect scripts');
    expect(data.nextActions?.[0]?.command).toContain('jshook-cli tools describe');
    expect(data.nextActions?.[1]?.command).toContain('jshook-cli tools call');
    expect(JSON.stringify(data)).not.toContain('activate_tools');
    expect(JSON.stringify(data)).not.toContain('call_tool');
  }, 60_000);

  it('describes full-profile tools on demand from the default workflow profile', async () => {
    const result = await runCli(['tools', 'describe', 'adb_device_list', '--json']);
    expect(result.code).toBe(0);
    const envelope = parseStdout(result);
    expect(envelope.success).toBe(true);
    expect((envelope.data as { name?: string; domain?: string; tier?: string }).name).toBe(
      'adb_device_list',
    );
    expect((envelope.data as { domain?: string }).domain).toBe('adb-bridge');
    expect((envelope.data as { tier?: string }).tier).toBe('full');
  }, 60_000);

  it('calls tools with inline JSON args', async () => {
    const result = await runCli([
      'tools',
      'call',
      'detect_obfuscation',
      '--args',
      '{"code":"console.log(1)"}',
      '--json',
    ]);
    expect(result.code).toBe(0);
    const envelope = parseStdout(result);
    expect(envelope.success).toBe(true);
    expect((envelope.data as { tool?: string }).tool).toBe('detect_obfuscation');
    expect(result.stderr).not.toContain('remaining domains');
  }, 60_000);

  it('returns validation hints without leaking stacks in JSON details', async () => {
    const result = await runCli(['tools', 'call', 'detect_obfuscation', '--args', '{}', '--json']);
    expect(result.code).toBe(1);
    const envelope = parseStdout(result);
    expect(envelope.success).toBe(false);
    expect((envelope.error as { code?: string }).code).toBe('VALIDATION');
    expect(envelope.hint).toBe('Run: jshook-cli tools describe detect_obfuscation --json');
    expect(JSON.stringify((envelope.error as { details?: unknown }).details)).not.toContain(
      'Error:',
    );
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
