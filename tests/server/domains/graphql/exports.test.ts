import { describe, it, expect, vi, beforeEach } from 'vitest';

import { manifestTestMocksInstalled } from '../shared/manifest-test-mocks';
import { assertDomainExportContract } from '../shared/export-contract-helpers';

void manifestTestMocksInstalled;

describe('server/domains/graphql exports', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
  });

  it('exposes GraphQL tool definitions and a matching manifest', async () => {
    expect.hasAssertions();

    await assertDomainExportContract({
      expectedDomain: 'graphql',
      definitionExportNames: ['graphqlTools'],
      loadDefinitions: () => import('@core/domains/graphql/definitions'),
      getToolArrays: (module) => [module.graphqlTools as Array<Record<string, unknown>>],
      loadManifest: () => import('@core/domains/graphql/manifest'),
    });
  });
});
