export type {
  CoreDomainContext,
  DomainManifest,
  ToolHandlerDeps,
} from '@core/domains/shared/registry';
export { toolLookup } from '@core/domains/shared/registry';
export {
  bindByDepKey,
  bindMethodByDepKey,
  defineMethodRegistrations,
  getDep,
} from '@core/domains/shared/registry';
export { ensureBrowserCore } from '@core/domains/shared/registry';
