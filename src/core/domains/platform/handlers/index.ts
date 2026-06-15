export type {
  AsarFileEntry,
  FsStats,
  MiniappPkgEntry,
  MiniappPkgScanItem,
  ParsedAsar,
  ParsedMiniappPkg,
} from '@core/domains/platform/handlers/platform-utils';

export {
  checkExternalCommand,
  extractAppIdFromPath,
  getCollectorState,
  getDefaultSearchPaths,
  isRecord,
  parseBooleanArg,
  parseStringArg,
  pathExists,
  readJsonFileSafe,
  resolveOutputDirectory,
  resolveSafeOutputPath,
  sanitizeArchiveRelativePath,
  toDisplayPath,
  toErrorResponse,
  toStringArray,
  toTextResponse,
  walkDirectory,
} from '@core/domains/platform/handlers/platform-utils';
export { MiniappHandlers } from '@core/domains/platform/handlers/miniapp-handlers';
export { ElectronHandlers } from '@core/domains/platform/handlers/electron-handlers';
