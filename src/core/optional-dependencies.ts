const OPTIONAL_DEPENDENCIES = {
  '@devicefarmer/adbkit': 'Android ADB bridge',
  '@huggingface/transformers': 'vector embeddings',
  'better-sqlite3': 'persistent cache storage',
  'camoufox-js': 'Camoufox browser integration',
  jsdom: 'offline DOM parsing',
  koffi: 'native FFI integration',
  mockttp: 'HTTP/HTTPS interception proxy',
  'playwright-core': 'Playwright browser fallback',
  'quickjs-emscripten': 'QuickJS execution sandbox',
  'rebrowser-puppeteer-core': 'Chrome browser automation',
  webcrack: 'webcrack deobfuscation engine',
  yauzl: 'ZIP/APK archive parsing',
} as const;

export type OptionalDependencyName = keyof typeof OPTIONAL_DEPENDENCIES;

export interface MissingOptionalDependency {
  code: 'MISSING_OPTIONAL_DEPENDENCY';
  packageName: OptionalDependencyName;
  feature: string;
  message: string;
  hint: string;
  installCommand: string;
  details: {
    dependency: OptionalDependencyName;
    feature: string;
    optional: true;
    installCommand: string;
  };
}

export interface OptionalDependencyFailurePayload {
  [key: string]: unknown;
  success: false;
  code: 'MISSING_OPTIONAL_DEPENDENCY';
  error: string;
  message: string;
  dependency: OptionalDependencyName;
  feature: string;
  optional: true;
  installCommand: string;
  hint: string;
}

const OPTIONAL_DEPENDENCY_NAMES = Object.keys(OPTIONAL_DEPENDENCIES).toSorted(
  (a, b) => b.length - a.length,
) as OptionalDependencyName[];

const MISSING_MODULE_CODES = new Set(['MODULE_NOT_FOUND', 'ERR_MODULE_NOT_FOUND']);

function errorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

function collectMessages(error: unknown, messages: string[] = []): string[] {
  if (error instanceof Error) {
    if (error.message) messages.push(error.message);
    const cause = (error as { cause?: unknown }).cause;
    if (cause !== undefined) collectMessages(cause, messages);
    return messages;
  }

  if (typeof error === 'string') {
    messages.push(error);
    return messages;
  }

  if (error && typeof error === 'object') {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string') messages.push(message);
    const cause = (error as { cause?: unknown }).cause;
    if (cause !== undefined) collectMessages(cause, messages);
  }

  return messages;
}

function isMissingModuleError(error: unknown, message: string): boolean {
  const code = errorCode(error);
  return (
    (code !== undefined && MISSING_MODULE_CODES.has(code)) ||
    /Cannot find (?:module|package)|module not found|package .* is not installed|is not installed/i.test(
      message,
    )
  );
}

function extractMissingSpecifiers(message: string): string[] {
  const specifiers: string[] = [];
  for (const line of message.split(/\r?\n/u)) {
    const quoted = line.match(/Cannot find (?:module|package) ['"]([^'"]+)['"]/i);
    if (quoted?.[1]) {
      specifiers.push(quoted[1]);
      continue;
    }

    const unquoted = line.match(/Cannot find (?:module|package)\s+([^\s'"()]+)/i);
    if (unquoted?.[1]) {
      specifiers.push(unquoted[1]);
      continue;
    }

    const notInstalled = line.match(
      /(?:package\s+)?['"]?(@?[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)?)['"]? is not installed/i,
    );
    if (notInstalled?.[1]) specifiers.push(notInstalled[1]);
  }

  return specifiers;
}

function specifierMatchesPackage(specifier: string, packageName: string): boolean {
  return specifier === packageName || specifier.startsWith(`${packageName}/`);
}

function findOptionalDependency(message: string): OptionalDependencyName | null {
  const specifiers = extractMissingSpecifiers(message);
  for (const specifier of specifiers) {
    for (const packageName of OPTIONAL_DEPENDENCY_NAMES) {
      if (specifierMatchesPackage(specifier, packageName)) return packageName;
    }
  }
  return null;
}

export function classifyOptionalDependencyError(error: unknown): MissingOptionalDependency | null {
  const message = collectMessages(error).join('\n');
  if (!message || !isMissingModuleError(error, message)) return null;

  const packageName = findOptionalDependency(message);
  if (!packageName) return null;

  const feature = OPTIONAL_DEPENDENCIES[packageName];
  const installCommand = `npm install ${packageName}`;
  const hint =
    `Install optional dependency "${packageName}": ${installCommand}. ` +
    'If you installed jshook-cli with --omit=optional, reinstall without omitting optional dependencies.';
  const normalizedMessage = `Optional dependency "${packageName}" is required for ${feature} but is not installed.`;

  return {
    code: 'MISSING_OPTIONAL_DEPENDENCY',
    packageName,
    feature,
    message: normalizedMessage,
    hint,
    installCommand,
    details: {
      dependency: packageName,
      feature,
      optional: true,
      installCommand,
    },
  };
}

export function optionalDependencyFailurePayload(
  error: unknown,
): OptionalDependencyFailurePayload | null {
  const missing = classifyOptionalDependencyError(error);
  if (!missing) return null;

  return {
    success: false,
    code: missing.code,
    error: missing.message,
    message: missing.message,
    dependency: missing.packageName,
    feature: missing.feature,
    optional: true,
    installCommand: missing.installCommand,
    hint: missing.hint,
  };
}
