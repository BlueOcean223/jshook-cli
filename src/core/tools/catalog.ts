import type { CoreTool } from './types';
import {
  buildToolGroups,
  buildToolDomainMap,
  buildAllTools,
  buildProfileDomains,
  getAllDomains,
  getAllManifests,
  getAllRegistrations,
  getRegistrationByName,
} from './registry';
import { TOOL_DOMAIN_MAP } from './generated-domains.js';
import type { ToolProfileId } from './types';

// Re-export ToolDomain as string for backward compatibility.
export type ToolDomain = string;
export type ToolProfile = ToolProfileId;

// Derived from registry — lazily built on first access (after initRegistry).
// Cleared by ensureDomainLoaded when new domains are added.
let toolGroups: Record<string, CoreTool[]> | null = null;
let toolDomainByName: ReadonlyMap<string, string> | null = null;
let profileDomains: Record<ToolProfile, string[]> | null = null;
let allToolsCache: CoreTool[] | null = null;

function getToolGroups(): Record<string, CoreTool[]> {
  if (!toolGroups) toolGroups = buildToolGroups();
  return toolGroups;
}

/** Invalidate catalog caches when new domains are registered at runtime. */
export function clearToolGroupsCache(): void {
  toolGroups = null;
  toolDomainByName = null;
  allToolsCache = null;
}

function getToolDomainByName(): ReadonlyMap<string, string> {
  if (!toolDomainByName) toolDomainByName = buildToolDomainMap();
  return toolDomainByName;
}

function getProfileDomainsMap(): Record<ToolProfile, string[]> {
  if (!profileDomains) profileDomains = buildProfileDomains();
  return profileDomains;
}

// Proxy so that consumers can import allTools normally but values resolve lazily.
export const allTools: CoreTool[] = new Proxy([] as CoreTool[], {
  get(_t, p) {
    if (!allToolsCache) allToolsCache = buildAllTools();
    const real = allToolsCache as unknown as Record<string | symbol, unknown>;
    const v = real[p as string];
    return typeof v === 'function' ? (v as Function).bind(real) : v;
  },
});

/** Tier hierarchy: search ⊂ workflow ⊂ full. */
export const TIER_ORDER = ['search', 'workflow', 'full'] as const satisfies readonly ToolProfile[];

/** Return the tier index (0-based) or -1 if not a tiered profile. */
export function getTierIndex(profile: ToolProfile): number {
  return (TIER_ORDER as readonly string[]).indexOf(profile);
}

function dedupeTools(tools: CoreTool[]): CoreTool[] {
  const map = new Map<string, CoreTool>();
  for (const tool of tools) {
    map.set(tool.name, tool);
  }
  return Array.from(map.values());
}

export function parseToolDomains(raw: string | undefined): string[] | null {
  if (!raw?.trim()) {
    return null;
  }

  const validDomains = getAllDomains();
  const parsed = raw
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
    .filter((item) => validDomains.has(item));

  return parsed.length > 0 ? Array.from(new Set(parsed)) : null;
}

export function getToolsByDomains(domains: string[]): CoreTool[] {
  const tools = domains.flatMap((domain) => getToolGroups()[domain] ?? []);
  return dedupeTools(tools);
}

export function getToolsForProfile(profile: ToolProfile): CoreTool[] {
  const domains = getProfileDomainsMap()[profile];
  if (!domains) return [];
  const domainSet = new Set(domains);
  const manifestProfilesByDomain = new Map(
    getAllManifests().map((manifest) => [manifest.domain, manifest.profiles]),
  );
  // Filter registrations by domain AND per-registration profiles (if set).
  const tools = [...getAllRegistrations()]
    .filter((r) => {
      // Per-registration profile override takes precedence over domain profile.
      // This allows a domain to be loaded for a small search-tier subset without
      // exposing every tool in that domain at search tier.
      if (r.profiles) return r.profiles.includes(profile);
      return domainSet.has(r.domain!) && manifestProfilesByDomain.get(r.domain!)?.includes(profile);
    })
    .map((r) => r.tool);
  return dedupeTools(tools);
}

export function getToolDomain(toolName: string): string | null {
  return getToolDomainByName().get(toolName) ?? TOOL_DOMAIN_MAP[toolName] ?? null;
}

export function getProfileDomains(profile: ToolProfile): string[] {
  return getProfileDomainsMap()[profile] ?? [];
}

/**
 * Get the minimal tier that includes this tool.
 * Respects per-registration profile overrides: if a registration declares its
 * own profiles array, those profiles take precedence over the domain-level profiles.
 * Returns null if tool not found or domain not in any profile.
 */
export function getToolMinimalTier(toolName: string): ToolProfile | null {
  // Check for per-registration profile override first.
  const registration = getRegistrationByName(toolName);
  if (registration) {
    const manifestProfiles = getAllManifests().find(
      (manifest) => manifest.domain === registration.domain,
    )?.profiles;
    const profiles = registration.profiles ?? manifestProfiles;
    if (profiles) {
      for (const tier of TIER_ORDER) {
        if (profiles.includes(tier)) {
          return tier;
        }
      }
      return null;
    }
  }

  // Fall back to domain-level resolution.
  const domain = getToolDomain(toolName);
  if (!domain) return null;

  for (const tier of TIER_ORDER) {
    const domains = getProfileDomains(tier);
    if (domains.includes(domain)) {
      return tier;
    }
  }
  return null;
}

/**
 * Calculate the minimal satisfying tier for a list of tool names.
 * Returns the highest minimal tier among all tools (since tiers are ordered search→workflow→full).
 * Ignores tools without a known tier.
 */
export function getMinSatisfyingTier(toolNames: string[]): ToolProfile | null {
  if (toolNames.length === 0) return null;

  let maxTierIndex = -1;
  for (const name of toolNames) {
    const tier = getToolMinimalTier(name);
    if (!tier) continue;

    const idx = getTierIndex(tier);
    if (idx > maxTierIndex) {
      maxTierIndex = idx;
    }
  }

  return maxTierIndex >= 0 ? TIER_ORDER[maxTierIndex]! : null;
}
