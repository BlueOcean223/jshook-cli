import { readFile } from 'node:fs/promises';
import { CliError } from './errors';

export interface JsonArgOptions {
  argsFile?: string;
  args?: string;
}

async function readStdinIfPiped(): Promise<string | null> {
  if (process.stdin.isTTY) return null;
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return text.trim().length > 0 ? text : null;
}

function parseJsonObject(source: string, label: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(source) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new CliError('VALIDATION', `${label} must be a JSON object`);
    }
    return parsed as Record<string, unknown>;
  } catch (error) {
    if (error instanceof CliError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    throw new CliError('VALIDATION', `Invalid JSON in ${label}: ${message}`);
  }
}

export async function readJsonArgs(options: JsonArgOptions): Promise<Record<string, unknown>> {
  if (options.argsFile) {
    const text = await readFile(options.argsFile, 'utf8');
    return parseJsonObject(text, `--args-file ${options.argsFile}`);
  }

  if (options.args) {
    return parseJsonObject(options.args, '--args');
  }

  const stdin = await readStdinIfPiped();
  if (stdin !== null) {
    return parseJsonObject(stdin, 'stdin');
  }

  return {};
}
