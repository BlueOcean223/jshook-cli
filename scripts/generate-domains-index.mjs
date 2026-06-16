import { promises as fs } from 'fs';
import path from 'path';

const CORE_DOMAINS_DIR = path.resolve('src/core/domains');
const SERVER_DOMAINS_DIR = path.resolve('src/server/domains');
const OUT_FILE = path.resolve('src/core/tools/generated-domains.ts');

/**
 * Extract a string value from a const assignment like:
 *   const DEP_KEY = 'browserHandlers' as const;
 *   const DEP_KEY = 'adbBridgeHandlers';
 */
function extractConstString(source, varName) {
  // Try const DEP_KEY = '...'
  const re = new RegExp('const\\s+' + varName + '\\s*=\\s*[\'"]([^\'"]+)[\'"]');
  const m = source.match(re);
  if (m) return m[1];
  return null;
}

function extractObjectString(source, propName) {
  const re = new RegExp(propName + '\\s*:\\s*[\'"]([^\'"]+)[\'"]');
  const m = source.match(re);
  return m ? m[1] : null;
}

function parseArrayItems(arraySource) {
  return arraySource
    .split(',')
    .map((s) => s.trim().replace(/['"`]/g, ''))
    .filter(Boolean);
}

function extractConstArray(source, varName) {
  const re = new RegExp(`const\\s+${varName}\\s*=\\s*\\[([^\\]]*)\\]`);
  const m = source.match(re);
  if (!m) return null;
  return parseArrayItems(m[1]);
}

/**
 * Extract an array literal from source like:
 *   profiles: ['workflow', 'full'],
 */
function extractStringArray(searchSource, propName, fullSource = searchSource) {
  const re = new RegExp(`${propName}\\s*:\\s*\\[([^\\]]*)\\]`);
  const m = searchSource.match(re);
  if (m) {
    return parseArrayItems(m[1]);
  }

  const constRef = searchSource.match(new RegExp(`${propName}\\s*:\\s*([A-Z0-9_]+)`));
  if (!constRef) return [];

  return extractConstArray(fullSource, constRef[1]) ?? [];
}

function extractAllStringArrays(searchSource, propName, fullSource = searchSource) {
  const re = new RegExp(`${propName}\\s*:\\s*\\[([^\\]]*)\\]`, 'g');
  const values = [];
  for (const match of searchSource.matchAll(re)) {
    values.push(...parseArrayItems(match[1] ?? ''));
  }

  const constRefRe = new RegExp(`${propName}\\s*:\\s*([A-Z0-9_]+)`, 'g');
  for (const match of searchSource.matchAll(constRefRe)) {
    values.push(...(extractConstArray(fullSource, match[1]) ?? []));
  }

  return values;
}

function extractToolNamesFromSource(source) {
  const names = new Set();
  const patterns = [
    /tool\s*:\s*(?:t|toolByName)\(\s*['"`]([^'"`]+)['"`]/g,
    /tool\s*:\s*['"`]([^'"`]+)['"`]/g,
  ];

  for (const re of patterns) {
    for (const match of source.matchAll(re)) {
      if (match[1]) names.add(match[1]);
    }
  }

  return [...names].sort();
}

function extractToolNamesFromDefinitionsSource(source) {
  const names = new Set();
  const patterns = [
    /\btool\(\s*['"`]([^'"`]+)['"`]/g,
    /\bname\s*:\s*['"`]([^'"`]+)['"`]/g,
  ];

  for (const re of patterns) {
    for (const match of source.matchAll(re)) {
      if (match[1]) names.add(match[1]);
    }
  }

  return [...names].sort();
}

async function extractFallbackToolNamesFromDefinitions(domainDir) {
  const entries = await fs.readdir(domainDir, { withFileTypes: true }).catch(() => []);
  const names = new Set();

  for (const entry of entries) {
    if (!entry.isFile() || !/^definitions.*\.ts$/.test(entry.name)) continue;
    const source = await fs.readFile(path.join(domainDir, entry.name), 'utf-8').catch(() => '');
    for (const name of extractToolNamesFromDefinitionsSource(source)) {
      names.add(name);
    }
  }

  return [...names].sort();
}

function formatLoaderEntry(e) {
  const profilesStr = e.profiles.map((p) => `'${p}'`).join(', ');
  const secondaryStr = e.secondaryDepKeys.map((k) => `'${k}'`).join(', ');
  const manifestImport =
    e.sourceRoot === 'core'
      ? `../domains/${e.directory}/manifest.js`
      : `../../server/domains/${e.directory}/manifest.js`;
  const singleLine = `  { domain: '${e.domain}', depKey: '${e.depKey}', profiles: [${profilesStr}] as const, secondaryDepKeys: [${secondaryStr}] as const, load: () => import('${manifestImport}') },`;
  if (singleLine.length <= 120) return singleLine;
  return [
    `  {`,
    `    domain: '${e.domain}',`,
    `    depKey: '${e.depKey}',`,
    `    profiles: [${profilesStr}] as const,`,
    `    secondaryDepKeys: [${secondaryStr}] as const,`,
    `    load: () => import('${manifestImport}'),`,
    `  },`,
  ].join('\n');
}

function formatObjectKey(key) {
  return /^[A-Za-z_$][\w$]*$/.test(key) ? key : `'${key}'`;
}

async function hasManifest(rootDir, domain) {
  const manifestPathTs = path.join(rootDir, domain, 'manifest.ts');
  const manifestPathJs = path.join(rootDir, domain, 'manifest.js');
  return (
    (await fs
      .stat(manifestPathTs)
      .then((s) => s.isFile())
      .catch(() => false)) ||
    (await fs
      .stat(manifestPathJs)
      .then((s) => s.isFile())
      .catch(() => false))
  );
}

async function listManifestDomains(rootDir) {
  const entries = await fs
    .readdir(rootDir, { withFileTypes: true })
    .catch((error) => {
      if (error && error.code === 'ENOENT') return [];
      throw error;
    });
  const domains = [];

  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (await hasManifest(rootDir, entry.name)) {
        domains.push(entry.name);
      }
    }
  }

  return domains;
}

async function resolveDomainSource(domain) {
  if (await hasManifest(CORE_DOMAINS_DIR, domain)) {
    return { rootDir: CORE_DOMAINS_DIR, sourceRoot: 'core' };
  }
  if (await hasManifest(SERVER_DOMAINS_DIR, domain)) {
    return { rootDir: SERVER_DOMAINS_DIR, sourceRoot: 'server' };
  }
  return null;
}

async function main() {
  const domains = [
    ...new Set([
      ...(await listManifestDomains(SERVER_DOMAINS_DIR)),
      ...(await listManifestDomains(CORE_DOMAINS_DIR)),
    ]),
  ].sort();

  const loaderEntries = [];

  for (const domain of domains) {
    const sourceInfo = await resolveDomainSource(domain);
    if (!sourceInfo) continue;

    const manifestPath = path.join(sourceInfo.rootDir, domain, 'manifest.ts');
    let source = '';
    try {
      source = await fs.readFile(manifestPath, 'utf-8');
    } catch {
      continue;
    }

    // Follow re-exports: "export { default } from './handlers/impl'"
    if (!source.includes('DEP_KEY') && !source.includes('depKey')) {
      const reexportMatch = source.match(/from\s+['"]\.\/([^'"]+)['"]/);
      if (reexportMatch) {
        const implPath = path.join(sourceInfo.rootDir, domain, reexportMatch[1] + '.ts');
        try {
          source = await fs.readFile(implPath, 'utf-8');
        } catch {
          /* keep original source */
        }
      }
    }

    const manifestStart = source.indexOf('const manifest');
    const manifestSource = manifestStart >= 0 ? source.slice(manifestStart) : source;

    const manifestDomain =
      extractConstString(source, 'DOMAIN') ?? extractObjectString(source, 'domain') ?? domain;
    const depKey =
      extractConstString(source, 'DEP_KEY') ??
      extractObjectString(manifestSource, 'depKey') ??
      `${domain}Handlers`;
    const manifestProfiles = extractStringArray(manifestSource, 'profiles', source);
    const registrationProfiles = extractAllStringArrays(source, 'profiles', source);
    const profiles = [...new Set([...manifestProfiles, ...registrationProfiles])];
    const secondaryDepKeys = extractStringArray(manifestSource, 'secondaryDepKeys', source);
    const directToolNames = extractToolNamesFromSource(source);
    const toolNames =
      directToolNames.length > 0
        ? directToolNames
        : await extractFallbackToolNamesFromDefinitions(path.join(sourceInfo.rootDir, domain));

    loaderEntries.push({
      directory: domain,
      domain: manifestDomain,
      depKey,
      profiles: profiles.length > 0 ? profiles : ['full'],
      secondaryDepKeys,
      sourceRoot: sourceInfo.sourceRoot,
      toolNames,
    });
  }

  const loaders = loaderEntries.map(formatLoaderEntry).join('\n');

  const array = `\nexport const generatedManifestLoaders = [\n${loaders}\n] as const;`;
  const content = `// AUTO-GENERATED BY scripts/generate-domains-index.mjs\n// DO NOT EDIT DIRECTLY\n${array}\n`;
  const metaLines = loaderEntries.map(
    (e) =>
      `  ${formatObjectKey(e.domain)}: [${e.profiles.map((p) => `'${p}'`).join(', ')}],`,
  );
  const metaExport = `\n/** Domains included in each profile tier (derived at build time from manifest sources). */\nexport const DOMAIN_PROFILE_MAP: Readonly<Record<string, readonly string[]>> = {\n${metaLines.join('\n')}\n};\n`;
  const toolDomainLines = loaderEntries
    .flatMap((entry) => entry.toolNames.map((toolName) => [toolName, entry.domain]))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([toolName, domain]) => `  ${formatObjectKey(toolName)}: '${domain}',`);
  const toolDomainExport = `\n/** Build-time tool to domain map used before lazy manifests are loaded. */\nexport const TOOL_DOMAIN_MAP: Readonly<Record<string, string>> = {\n${toolDomainLines.join('\n')}\n};\n`;

  await fs.writeFile(OUT_FILE, content + metaExport + toolDomainExport, 'utf-8');
  console.log(`[generate-domains-index] Generated registry with ${domains.length} domains.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
