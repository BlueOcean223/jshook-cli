import { describe, expect, it } from 'vitest';
import * as exports from '@core/domains/instrumentation/evidence/index';
import { evidenceTools } from '@core/domains/instrumentation/evidence/definitions';
import { EvidenceHandlers } from '@core/domains/instrumentation/evidence/handlers';

describe('evidence domain exports', () => {
  it('should export evidenceTools', async () => {
    expect(exports.evidenceTools).toBe(evidenceTools);
  });
  it('should export EvidenceHandlers', async () => {
    expect(exports.EvidenceHandlers).toBe(EvidenceHandlers);
  });
});
