import { describe, expect, it } from 'vitest';
import * as exports from '@core/domains/workflow/macro';
import { macroTools } from '@core/domains/workflow/macro/definitions';
import { MacroToolHandlers } from '@core/domains/workflow/macro/handlers';

describe('macro domain exports', () => {
  it('should export macroTools', async () => {
    expect(exports.macroTools).toBe(macroTools);
  });

  it('should export MacroToolHandlers', async () => {
    expect(exports.MacroToolHandlers).toBe(MacroToolHandlers);
  });
});
