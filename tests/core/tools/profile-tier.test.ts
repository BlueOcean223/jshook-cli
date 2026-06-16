import { beforeAll, describe, expect, it } from 'vitest';
import {
  getProfileDomains,
  getToolMinimalTier,
  getToolsForProfile,
} from '../../../src/core/tools/catalog';
import { ensureAllDomainsLoaded, initRegistry } from '../../../src/core/tools/registry';

function toolNames(profile: 'search' | 'workflow' | 'full'): Set<string> {
  return new Set(getToolsForProfile(profile).map((tool) => tool.name));
}

describe('profile tier selection', () => {
  beforeAll(async () => {
    await initRegistry('full');
    await ensureAllDomainsLoaded();
  });

  it('keeps the search tier in the lightweight target range', () => {
    const searchTools = getToolsForProfile('search');
    expect(searchTools.length).toBeGreaterThanOrEqual(25);
    expect(searchTools.length).toBeLessThanOrEqual(60);
  });

  it('keeps search as a subset of workflow and full', () => {
    const searchTools = toolNames('search');
    const workflowTools = toolNames('workflow');
    const fullTools = toolNames('full');

    for (const name of searchTools) {
      expect(workflowTools.has(name), `${name} missing from workflow`).toBe(true);
      expect(fullTools.has(name), `${name} missing from full`).toBe(true);
    }
  });

  it('includes representative lightweight read-only tools', () => {
    const searchTools = toolNames('search');

    for (const name of [
      'analysis_ast_match',
      'binary_detect_format',
      'sourcemap_lookup',
      'wasm_inspect_sections',
      'ast_transform_preview',
      'transform_workbench',
    ]) {
      expect(searchTools.has(name), `${name} should be in search tier`).toBe(true);
      expect(getToolMinimalTier(name)).toBe('search');
    }
  });

  it('excludes long-state, mutating, and heavyweight tools from search', () => {
    const searchTools = toolNames('search');

    for (const name of [
      'browser_launch',
      'page_navigate',
      'network_monitor',
      'memory_scan',
      'ast_transform_apply',
      'sourcemap_reconstruct_tree',
      'wasm_offline_run',
    ]) {
      expect(searchTools.has(name), `${name} should not be in search tier`).toBe(false);
      expect(getToolMinimalTier(name)).not.toBe('search');
    }
  });

  it('loads only domains that have explicit search-tier entries', () => {
    const domains = getProfileDomains('search');

    expect(domains).toEqual(
      expect.arrayContaining(['core', 'encoding', 'sourcemap', 'transform', 'wasm']),
    );
    expect(domains).not.toContain('browser');
    expect(domains).not.toContain('network');
    expect(domains).not.toContain('debugger');
    expect(domains).not.toContain('process');
    expect(domains).not.toContain('memory');
    expect(domains).not.toContain('proxy');
  });
});
