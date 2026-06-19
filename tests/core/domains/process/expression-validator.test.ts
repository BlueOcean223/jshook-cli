import { describe, expect, it, vi } from 'vitest';

import {
  sanitizeErrorMessage,
  validateExpression,
} from '@core/domains/process/handlers/expression-validator';
import { InjectionHandlers } from '@core/domains/process/handlers/injection-handlers';
import type { ProcessHandlerDeps } from '@core/domains/process/handlers/shared-types';
import type { ProcessManagementHandlers } from '@core/domains/process/handlers/process-management';

function parseResponseText(response: { content: Array<{ text: string }> }) {
  return JSON.parse(response.content[0]?.text ?? '{}') as Record<string, unknown>;
}

function createInjectionHandlers() {
  return new InjectionHandlers(
    {
      memoryManager: {},
      processManager: {},
      auditTrail: {},
      platform: process.platform,
    } as ProcessHandlerDeps,
    {
      recordMemoryAudit: vi.fn(),
    } as unknown as ProcessManagementHandlers,
  );
}

describe('validateExpression', () => {
  it.each(['require("fs")', 'process.env', 'Function("return 1")()', '({}).constructor'])(
    'blocks dangerous expression %s',
    (expression) => {
      expect(validateExpression(expression)).toMatchObject({ valid: false });
    },
  );

  it('blocks prototype access through computed properties', () => {
    expect(validateExpression('window["__proto__"]')).toMatchObject({ valid: false });
  });

  it('allows ordinary browser expressions', () => {
    expect(validateExpression('document.title || location.href')).toEqual({ valid: true });
  });

  it('keeps evaluate expression-only', () => {
    expect(validateExpression('const value = 1; value')).toMatchObject({ valid: false });
  });
});

describe('sanitizeErrorMessage', () => {
  it('removes absolute local paths and common usernames', () => {
    expect(sanitizeErrorMessage('Error at /Users/alice/project/app.js by Administrator')).toBe(
      'Error at [PATH] by [USER]',
    );
  });
});

describe('InjectionHandlers electron_attach validation', () => {
  it('rejects unsafe evaluate expressions before connecting to CDP', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const handler = createInjectionHandlers();

    const response = await handler.handleElectronAttach({
      port: 9229,
      evaluate: 'process.env',
    });

    expect(parseResponseText(response)).toMatchObject({
      success: false,
      error: "Access to 'process' is blocked for security reasons",
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('rejects non-string evaluate values before connecting to CDP', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const handler = createInjectionHandlers();

    const response = await handler.handleElectronAttach({
      port: 9229,
      evaluate: 123,
    });

    expect(parseResponseText(response)).toMatchObject({
      success: false,
      error: 'evaluate must be a string expression',
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
