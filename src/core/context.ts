import type { Config } from '@internal-types/index';

export type ToolProfile = 'search' | 'workflow' | 'full';

export interface CoreLogger {
  debug(message: string, data?: unknown): void;
  info(message: string, data?: unknown): void;
  warn(message: string, data?: unknown): void;
  error(message: string, data?: unknown): void;
}

export interface CoreToolSummary {
  name: string;
  domain: string | null;
  description?: string;
  inputSchema?: unknown;
  tier?: ToolProfile | null;
}

export interface CoreContext {
  config: Config;
  profile: ToolProfile;
  session?: string;
  logger: CoreLogger;
  listTools(options?: { domain?: string; profile?: ToolProfile }): CoreToolSummary[];
  describeTool(name: string): CoreToolSummary | null;
  describeToolAsync(name: string): Promise<CoreToolSummary | null>;
  searchTools(query: string, options?: { top?: number }): Promise<unknown[]>;
  routeTools(
    task: string,
    options?: { maxRecommendations?: number; preferredDomain?: string },
  ): Promise<unknown>;
  invokeTool(name: string, args: Record<string, unknown>): Promise<unknown>;
  close(): Promise<void>;
}
