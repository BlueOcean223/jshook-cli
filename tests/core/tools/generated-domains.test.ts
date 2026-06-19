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

const WIN32_FILTERED_TOOLS = [
  'check_debug_port',
  'memory_anticheat_detect',
  'memory_breakpoint',
  'memory_guard_pages',
  'memory_heap_anomalies',
  'memory_heap_enumerate',
  'memory_heap_stats',
  'memory_inline_hook_detect',
  'memory_integrity_check',
  'memory_pe_headers',
  'memory_pe_imports_exports',
  'memory_speedhack',
] as const;

function effectiveRegistryPlatform(): NodeJS.Platform | 'linux' | 'darwin' | 'win32' {
  const configured = process.env.JSHOOK_REGISTRY_PLATFORM;
  if (configured === 'linux' || configured === 'darwin' || configured === 'win32') {
    return configured;
  }
  return process.platform;
}

describe('generated domain metadata', () => {
  beforeAll(async () => {
    await initRegistry('full');
    await ensureAllDomainsLoaded();
  });

  it('keeps the generated loader set complete', () => {
    expect(generatedManifestLoaders).toHaveLength(32);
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
    const registeredToolSet = new Set(registeredToolNames);
    const mappedToolSet = new Set(mappedToolNames);
    const mapOnlyTools = mappedToolNames.filter((name) => !registeredToolSet.has(name));
    const registryOnlyTools = registeredToolNames.filter((name) => !mappedToolSet.has(name));
    const expectedMapOnlyTools =
      effectiveRegistryPlatform() === 'win32' ? [] : [...WIN32_FILTERED_TOOLS].toSorted();

    expect(mappedToolNames).toHaveLength(470);
    expect(registeredToolNames).toHaveLength(470 - expectedMapOnlyTools.length);
    expect(mapOnlyTools).toEqual(expectedMapOnlyTools);
    expect(registryOnlyTools).toEqual([]);
  });

  it('maps representative tools to their generated domains', () => {
    expect(getToolDomain('adb_device_list')).toBe('adb-bridge');
    expect(getToolDomain('detect_obfuscation')).toBe('core');
    expect(getToolDomain('process_find')).toBe('process');
    expect(getToolDomain('ast_transform_preview')).toBe('transform');
  });
});
