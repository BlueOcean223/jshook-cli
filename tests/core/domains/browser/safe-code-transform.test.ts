import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  transformCodeForCamoufox,
  validateCodeSafety,
} from '@core/domains/browser/handlers/safe-code-transform';

describe('transformCodeForCamoufox', () => {
  it('serializes user code into the browser transport wrapper', () => {
    const code = '(() => "quote: \\" backtick: ` newline:\\n")()';

    const transformed = transformCodeForCamoufox({ code });

    expect(transformed.wasWrapped).toBe(true);
    expect(transformed.originalCode).toBe(code);
    expect(transformed.evaluateFunction.toString()).toContain(JSON.stringify(code));
  });

  it('does not execute user code while building the wrapper', () => {
    const marker = '__jshook_camoufox_transform_marker__';
    delete (globalThis as Record<string, unknown>)[marker];

    transformCodeForCamoufox({
      code: `globalThis.${marker} = true; 42`,
    });

    expect((globalThis as Record<string, unknown>)[marker]).toBeUndefined();
  });

  it('keeps page-evaluation from directly compiling user code in Node.js', () => {
    const source = readFileSync(
      resolve(process.cwd(), 'src/core/domains/browser/handlers/page-evaluation.ts'),
      'utf8',
    );

    expect(source).not.toContain('new Function(`return (${code})`)');
    expect(source).toContain('transformCodeForCamoufox');
  });
});

describe('validateCodeSafety', () => {
  it('reports obvious Node.js API access attempts', () => {
    expect(validateCodeSafety('require("node:fs").readFileSync("/etc/passwd")')).toMatchObject({
      safe: false,
    });
  });

  it('allows ordinary browser expressions', () => {
    expect(validateCodeSafety('document.title')).toEqual({ safe: true });
  });
});
