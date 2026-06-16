import { describe, expect, it } from 'vitest';
import * as exports from '@core/domains/instrumentation/index';
import { instrumentationTools } from '@core/domains/instrumentation/definitions';
import { InstrumentationHandlers } from '@core/domains/instrumentation/handlers';

describe('instrumentation domain exports', () => {
  it('should export instrumentationTools', async () => {
    expect(exports.instrumentationTools).toBe(instrumentationTools);
  });
  it('should export InstrumentationHandlers', async () => {
    expect(exports.InstrumentationHandlers).toBe(InstrumentationHandlers);
  });
});
