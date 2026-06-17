type CdpEventListener = {
  bivarianceHack(payload: unknown): void;
}['bivarianceHack'];

export interface CDPSessionLike {
  send(method: string, params?: Record<string, unknown>): Promise<unknown>;
  on(event: string, listener: CdpEventListener): this;
  off(event: string, listener: CdpEventListener): this;
  detach(): Promise<void>;
  id?(): string;
}
