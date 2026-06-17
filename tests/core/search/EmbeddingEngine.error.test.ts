import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const workerState = vi.hoisted(() => ({
  mode: 'result' as 'result' | 'message-error' | 'worker-error' | 'exit-error',
}));

type WorkerRequest = { type: 'embed'; id: number; text?: string };
type WorkerResponseMessage =
  | { type: 'result'; id: number; embedding: Float32Array }
  | { type: 'error'; id: number; message: string };

type WorkerEventHandlers = {
  message: (msg: WorkerResponseMessage) => void;
  error: (error: Error) => void;
  exit: (code: number) => void;
};

vi.mock('worker_threads', () => {
  class MockWorker {
    private messageHandler: WorkerEventHandlers['message'] | null = null;
    private errorHandler: WorkerEventHandlers['error'] | null = null;
    private exitHandler: WorkerEventHandlers['exit'] | null = null;

    on(event: 'message', handler: WorkerEventHandlers['message']): this;
    on(event: 'error', handler: WorkerEventHandlers['error']): this;
    on(event: 'exit', handler: WorkerEventHandlers['exit']): this;
    on(
      event: keyof WorkerEventHandlers,
      handler: WorkerEventHandlers[keyof WorkerEventHandlers],
    ): this {
      switch (event) {
        case 'message':
          this.messageHandler = handler as WorkerEventHandlers['message'];
          break;
        case 'error':
          this.errorHandler = handler as WorkerEventHandlers['error'];
          break;
        case 'exit':
          this.exitHandler = handler as WorkerEventHandlers['exit'];
          break;
      }
      return this;
    }

    postMessage(msg: WorkerRequest): void {
      queueMicrotask(() => {
        switch (workerState.mode) {
          case 'message-error':
            this.messageHandler?.({ type: 'error', id: msg.id, message: 'worker said no' });
            break;
          case 'worker-error':
            this.errorHandler?.(new Error('thread exploded'));
            break;
          case 'exit-error':
            this.exitHandler?.(2);
            break;
          default:
            this.messageHandler?.({
              type: 'result',
              id: msg.id,
              embedding: new Float32Array([1, 2, 3]),
            });
            break;
        }
      });
    }

    async terminate(): Promise<void> {
      // no-op for the mock
    }
  }

  return { Worker: MockWorker };
});

describe('search/EmbeddingEngine error handling', () => {
  beforeEach(() => {
    workerState.mode = 'result';
    vi.resetModules();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects pending requests when the worker posts an error message', async () => {
    workerState.mode = 'message-error';
    const { EmbeddingEngine } = await import('@core/search/EmbeddingEngine');
    const engine = new EmbeddingEngine();

    await expect(engine.embed('broken')).rejects.toThrow('worker said no');
    expect(engine.isReady()).toBe(false);
  });

  it('rejects pending requests when the worker emits an error event', async () => {
    workerState.mode = 'worker-error';
    const { EmbeddingEngine } = await import('@core/search/EmbeddingEngine');
    const engine = new EmbeddingEngine();

    await expect(engine.embed('broken')).rejects.toThrow('thread exploded');
    expect(engine.isReady()).toBe(false);
  });

  it('rejects pending requests when the worker exits with a non-zero code', async () => {
    workerState.mode = 'exit-error';
    const { EmbeddingEngine } = await import('@core/search/EmbeddingEngine');
    const engine = new EmbeddingEngine();

    await expect(engine.embed('broken')).rejects.toThrow('Embedding worker exited with code 2');
    expect(engine.isReady()).toBe(false);
  });
});
