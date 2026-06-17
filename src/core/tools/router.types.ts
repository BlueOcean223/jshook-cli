import type { CoreTool } from './types';
import type { WorkflowContract } from '@core/workflows/WorkflowContract';

export interface WorkflowRouteStep {
  readonly id: string;
  readonly toolName: string;
  readonly description: string;
  readonly prerequisites: string[];
  readonly parallel?: boolean;
  readonly expectedInputs?: Record<string, string>;
  readonly evidenceNodeType?: string;
}

export type WorkflowRouteKind = 'preset' | 'workflow';

export interface WorkflowRouteMetadata {
  readonly kind: WorkflowRouteKind;
  readonly triggerPatterns: RegExp[];
  readonly steps: WorkflowRouteStep[];
  readonly requiredDomains: string[];
  readonly priority: number;
}

export interface CoreExtensionToolRecord {
  name: string;
  domain: string;
  tool: CoreTool;
}

export interface CoreMetaToolRecord {
  name: string;
  description?: string;
  inputSchema: CoreTool['inputSchema'];
}

export interface CoreWorkflowDescriptor {
  id?: string;
  displayName?: string;
  description?: string;
  source?: string;
  tags?: string[];
  timeoutMs?: number;
  defaultMaxConcurrency?: number;
  route?: WorkflowRouteMetadata;
}

export interface CoreWorkflowRuntimeRecord {
  workflow: WorkflowContract;
  route?: WorkflowRouteMetadata;
}

export interface CoreRouterContext {
  selectedTools: CoreTool[];
  activatedToolNames: Set<string>;
  enabledDomains: Set<string>;
  baseTier: 'search' | 'workflow' | 'full';
  extensionToolsByName: Map<string, CoreExtensionToolRecord>;
  metaToolsByName: Map<string, CoreMetaToolRecord>;
  extensionWorkflowsById: Map<string, CoreWorkflowDescriptor>;
  extensionWorkflowRuntimeById: Map<string, CoreWorkflowRuntimeRecord>;
  pageController?: {
    getPage?: () => unknown | Promise<unknown>;
  };
  consoleMonitor?: {
    getNetworkStatus?: () => { enabled?: boolean };
    isNetworkEnabled?: () => boolean;
    getNetworkRequests?: (options?: { limit?: number }) => unknown[];
  };
  ensureWorkflowsLoaded?: () => Promise<void>;
}
