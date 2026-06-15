/**
 * Transitional protocol-neutral context shape used by domain factories.
 *
 * Domain handlers still consume a broad runtime object while MCP-specific state
 * is being separated from core services. The important boundary is that domain
 * factories no longer name or import the MCP server context type directly.
 */
export interface CoreDomainContext {
  config: any;
  eventBus: any;
  registerCaches?(): Promise<void> | void;
  getDomainInstance<T>(key: string): T | undefined;
  setDomainInstance(key: string, value: unknown): void;
  resolveEnabledDomains(...args: any[]): Set<string>;
  selectedTools: unknown[];
  enabledDomains: Set<string>;
  [key: string]: any;
}
