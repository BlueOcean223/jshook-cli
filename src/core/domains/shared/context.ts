import type { ToolArgs, ToolResponse } from '@core/tools/types';
import type {
  CoreExtensionToolRecord,
  CoreMetaToolRecord,
  CoreWorkflowDescriptor,
  CoreWorkflowRuntimeRecord,
} from '@core/tools/router.types';
import type { CoreTool, ToolProfileId } from '@core/tools/types';

/**
 * Transitional protocol-neutral context shape used by domain factories.
 *
 * Domain handlers still consume a broad runtime object while protocol-specific
 * state is being separated from core services. The important boundary is that
 * domain factories no longer name or import server context types directly.
 */
export interface CoreDomainContext {
  config: any;
  eventBus: any;
  registerCaches?(): Promise<void> | void;
  getDomainInstance<T>(key: string): T | undefined;
  setDomainInstance(key: string, value: unknown): void;
  resolveEnabledDomains(...args: any[]): Set<string>;
  selectedTools: CoreTool[];
  enabledDomains: Set<string>;
  baseTier: ToolProfileId;
  activatedToolNames: Set<string>;
  extensionToolsByName: Map<string, CoreExtensionToolRecord>;
  extensionPluginsById: Map<string, unknown>;
  extensionPluginRuntimeById: Map<string, unknown>;
  metaToolsByName: Map<string, CoreMetaToolRecord>;
  extensionWorkflowsById: Map<string, CoreWorkflowDescriptor>;
  extensionWorkflowRuntimeById: Map<string, CoreWorkflowRuntimeRecord>;
  ensureWorkflowsLoaded?(): Promise<void>;
  executeToolWithTracking(name: string, args: ToolArgs): Promise<ToolResponse>;
  [key: string]: any;
}
