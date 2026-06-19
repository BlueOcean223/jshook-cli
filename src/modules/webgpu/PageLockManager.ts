/**
 * Per-page lock manager for WebGPU operations.
 *
 * WebGPU device/queue state is page-local and easy to perturb with concurrent
 * probes, so handlers serialize operations against the same page identifier.
 */
export class PageLockManager {
  private locks = new Map<string, Promise<void>>();

  async withLock<T>(pageId: string, fn: () => Promise<T>): Promise<T> {
    while (this.locks.has(pageId)) {
      await this.locks.get(pageId);
    }

    let releaseLock: (() => void) | undefined;
    const lockPromise = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });
    this.locks.set(pageId, lockPromise);

    try {
      return await fn();
    } finally {
      this.locks.delete(pageId);
      releaseLock?.();
    }
  }

  isLocked(pageId: string): boolean {
    return this.locks.has(pageId);
  }

  getActiveLockCount(): number {
    return this.locks.size;
  }

  clearAll(): void {
    this.locks.clear();
  }
}

let globalInstance: PageLockManager | undefined;

export function getPageLockManager(): PageLockManager {
  if (!globalInstance) {
    globalInstance = new PageLockManager();
  }
  return globalInstance;
}

export function resetPageLockManager(): void {
  globalInstance = undefined;
}
