import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

describe('jshook workflow CLI', () => {
  it('lists built-in workflows', async () => {
    const result = await runCli(['workflows', 'list', '--json']);
    expect(result.code).toBe(0);
    const envelope = parseStdout(result);
    expect(envelope.success).toBe(true);
    expect((envelope.data as Array<{ name: string }>).map((workflow) => workflow.name)).toEqual(
      expect.arrayContaining([
        'js.analyze',
        'js.deobfuscate',
        'browser.inspect',
        'network.capture',
        'debugger.snapshot',
        'proxy.capture',
        'reverse.session',
      ]),
    );
  }, 60_000);

  it('runs js.analyze through the generic run command', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'jshook-cli-workflow-'));
    try {
      const input = join(dir, 'input.js');
      const argsFile = join(dir, 'args.json');
      await writeFile(input, 'const secret = "abc"; console.log(secret);', 'utf8');
      await writeFile(argsFile, JSON.stringify({ input }), 'utf8');

      const result = await runCli(['run', 'js.analyze', '--args-file', argsFile, '--json']);
      expect(result.code).toBe(0);
      const envelope = parseStdout(result);
      expect(envelope.success).toBe(true);
      expect((envelope.data as { workflow?: string }).workflow).toBe('js.analyze');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 90_000);

  it('deobfuscates a file and writes --out', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'jshook-cli-deob-'));
    try {
      const input = join(dir, 'input.js');
      const output = join(dir, 'clean.js');
      await writeFile(input, 'var _0x1=["log"];console[_0x1[0]](1);', 'utf8');

      const result = await runCli(['deobfuscate', input, '--out', output, '--json']);
      expect(result.code).toBe(0);
      const envelope = parseStdout(result);
      expect(envelope.success).toBe(true);
      expect(await readFile(output, 'utf8')).toContain('console.log');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 90_000);

  it('requires --session for stateful browser.inspect through run', async () => {
    const result = await runCli([
      'run',
      'browser.inspect',
      '--args',
      '{"url":"https://example.com"}',
      '--json',
    ]);
    expect(result.code).toBe(1);
    const envelope = parseStdout(result);
    expect(envelope.success).toBe(false);
    expect((envelope.error as { message?: string }).message).toContain(
      'Workflow requires daemon/session mode: browser.inspect',
    );
    expect((envelope.error as { details?: unknown }).details).toBeUndefined();
    expect(envelope.hint).toBe(
      'Run: jshook-cli daemon start --json, then retry with --session <name>.',
    );
  }, 60_000);

  it('exposes browser inspect as a stateful workflow shortcut', async () => {
    const result = await runCli(['browser', 'inspect', 'https://example.com', '--json']);
    expect(result.code).toBe(1);
    const envelope = parseStdout(result);
    expect(envelope.success).toBe(false);
    expect((envelope.error as { message?: string }).message).toContain(
      'Workflow requires daemon/session mode: browser.inspect',
    );
  }, 60_000);

  it('exposes network capture as a stateful workflow shortcut', async () => {
    const result = await runCli(['network', 'capture', 'https://example.com', '--json']);
    expect(result.code).toBe(1);
    const envelope = parseStdout(result);
    expect(envelope.success).toBe(false);
    expect((envelope.error as { message?: string }).message).toContain(
      'Workflow requires daemon/session mode: network.capture',
    );
  }, 60_000);

  it('exposes debugger snapshot as a stateful workflow shortcut', async () => {
    const result = await runCli(['debugger', 'snapshot', 'https://example.com', '--json']);
    expect(result.code).toBe(1);
    const envelope = parseStdout(result);
    expect(envelope.success).toBe(false);
    expect((envelope.error as { message?: string }).message).toContain(
      'Workflow requires daemon/session mode: debugger.snapshot',
    );
  }, 60_000);

  it('exposes proxy capture as a stateful workflow shortcut', async () => {
    const result = await runCli(['proxy', 'capture', '--json']);
    expect(result.code).toBe(1);
    const envelope = parseStdout(result);
    expect(envelope.success).toBe(false);
    expect((envelope.error as { message?: string }).message).toContain(
      'Workflow requires daemon/session mode: proxy.capture',
    );
  }, 60_000);

  it('exposes reverse session as a stateful workflow shortcut', async () => {
    const result = await runCli(['reverse', 'session', '--action', 'list', '--json']);
    expect(result.code).toBe(1);
    const envelope = parseStdout(result);
    expect(envelope.success).toBe(false);
    expect((envelope.error as { message?: string }).message).toContain(
      'Workflow requires daemon/session mode: reverse.session',
    );
  }, 60_000);
});
