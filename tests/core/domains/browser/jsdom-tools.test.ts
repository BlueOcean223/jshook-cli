import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { JsdomHandlers } from '@core/domains/browser/handlers/jsdom-tools';
import type { ToolResponse } from '@core/domains/shared/ResponseBuilder';

function parseResponse(response: ToolResponse) {
  const text = response.content.find((item): item is { type: 'text'; text: string } => {
    return item.type === 'text' && typeof (item as { text?: unknown }).text === 'string';
  })?.text;
  return JSON.parse(text ?? '{}') as Record<string, unknown>;
}

describe('JsdomHandlers execute sandbox', () => {
  const handlers = new JsdomHandlers();

  afterEach(() => {
    handlers.closeAll();
  });

  async function createExecutableSession() {
    const response = await handlers.handleJsdomParse({
      html: '<!doctype html><title>Sandbox Title</title><main>Hello</main>',
      url: 'https://example.test/page',
      runScripts: 'outside-only',
    });
    return parseResponse(response).sessionId as string;
  }

  it('executes against read-only DOM globals in QuickJS', async () => {
    const sessionId = await createExecutableSession();

    const response = await handlers.handleJsdomExecute({
      sessionId,
      code: 'document.title',
    });

    expect(parseResponse(response)).toMatchObject({
      success: true,
      result: 'Sandbox Title',
    });
  });

  it('does not expose Node.js globals to executed code', async () => {
    const sessionId = await createExecutableSession();

    const response = await handlers.handleJsdomExecute({
      sessionId,
      code: 'typeof process === "undefined" && typeof require === "undefined"',
    });

    expect(parseResponse(response)).toMatchObject({
      success: true,
      result: true,
    });
  });

  it('does not call window.eval in the execute handler', () => {
    const source = readFileSync(
      resolve(process.cwd(), 'src/core/domains/browser/handlers/jsdom-tools.ts'),
      'utf8',
    );

    expect(source).not.toContain('window.eval');
  });
});
