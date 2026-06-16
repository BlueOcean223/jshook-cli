import { CliError } from './errors';

export interface Envelope<T = unknown> {
  success: boolean;
  command?: string;
  data?: T;
  meta?: Record<string, unknown>;
  error?: {
    code: string;
    message: string;
    details?: unknown;
  };
  hint?: string;
}

export interface OutputOptions {
  json?: boolean;
  format?: 'json' | 'pretty' | 'ndjson';
}

function colorizeJson(json: string): string {
  if (!process.stdout.isTTY || process.env.NO_COLOR) return json;
  return json.replace(
    /("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*"\s*:)|("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*")|\b(true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g,
    (match, key, str, literal) => {
      if (key) return `\x1b[36m${key}\x1b[0m`;
      if (str) return `\x1b[32m${str}\x1b[0m`;
      if (literal) return `\x1b[35m${literal}\x1b[0m`;
      return `\x1b[33m${match}\x1b[0m`;
    },
  );
}

export function writeCompactJson(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value)}\n`);
}

export function writePrettyJson(value: unknown): void {
  process.stdout.write(`${colorizeJson(JSON.stringify(value, null, 2))}\n`);
}

export function writeNdjsonEvent(value: unknown): void {
  writeCompactJson(value);
}

export function writeEnvelope<T>(envelope: Envelope<T>, options: OutputOptions = {}): void {
  if (options.json || options.format === 'json') {
    writeCompactJson(envelope);
    return;
  }
  if (options.format === 'ndjson') {
    writeNdjsonEvent(envelope);
    return;
  }
  if (options.format === 'pretty') {
    writePrettyJson(envelope);
    return;
  }
  if (!process.stdout.isTTY) {
    writeCompactJson(envelope);
    return;
  }
  writePrettyJson(envelope);
}

export function successEnvelope<T>(
  command: string,
  data: T,
  meta: Record<string, unknown> = {},
): Envelope<T> {
  return {
    success: true,
    command,
    data,
    meta,
  };
}

export function errorEnvelope(error: CliError): Envelope {
  return {
    success: false,
    error: {
      code: error.code,
      message: error.message,
      details: error.details,
    },
    hint: error.hint,
  };
}
