import { beforeAll, describe, expect, it } from 'vitest';
import { getToolDomain } from '../../../src/core/tools/catalog';
import {
  generatedManifestLoaders,
  TOOL_DOMAIN_MAP,
} from '../../../src/core/tools/generated-domains';
import {
  ensureAllDomainsLoaded,
  getAllToolNames,
  initRegistry,
} from '../../../src/core/tools/registry';

describe('generated domain metadata', () => {
  beforeAll(async () => {
    await initRegistry('full');
    await ensureAllDomainsLoaded();
  });

  it('keeps the generated loader set complete', () => {
    expect(generatedManifestLoaders).toHaveLength(31);
  });

  it('loads core domain manifests instead of server manifests', () => {
    for (const loader of generatedManifestLoaders) {
      const source = loader.load.toString();
      expect(source.includes('../domains/') || source.includes('/src/core/domains/')).toBe(true);
      expect(source).not.toContain('../server/');
      expect(source).not.toContain('src/server');
    }
  });

  it('keeps TOOL_DOMAIN_MAP aligned with the full registry', () => {
    const registeredToolNames = [...getAllToolNames()].toSorted();
    const mappedToolNames = Object.keys(TOOL_DOMAIN_MAP).toSorted();

    expect(registeredToolNames).toHaveLength(459);
    expect(mappedToolNames).toEqual(registeredToolNames);
  });

  it('maps representative tools to their generated domains', () => {
    expect(getToolDomain('adb_device_list')).toBe('adb-bridge');
    expect(getToolDomain('detect_obfuscation')).toBe('core');
    expect(getToolDomain('ast_transform_preview')).toBe('transform');
  });
});
