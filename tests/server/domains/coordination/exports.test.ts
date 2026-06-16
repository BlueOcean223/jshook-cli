import { describe, expect, it } from 'vitest';
import * as exports from '@core/domains/coordination/index';
import { coordinationTools } from '@core/domains/coordination/definitions';

describe('coordination domain exports', () => {
  it('should export coordinationTools', async () => {
    expect(exports.coordinationTools).toBe(coordinationTools);
  });
});
