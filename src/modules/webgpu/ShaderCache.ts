import { createHash } from 'node:crypto';

interface CacheEntry<T> {
  result: T;
  timestamp: number;
  hash: string;
}

export class ShaderCache<T = unknown> {
  private cache = new Map<string, CacheEntry<T>>();

  constructor(private ttl = 30 * 60 * 1000) {}

  get(code: string): T | null {
    const hash = this.hashCode(code);
    const entry = this.cache.get(hash);
    if (!entry) return null;

    if (Date.now() - entry.timestamp > this.ttl) {
      this.cache.delete(hash);
      return null;
    }

    return entry.result;
  }

  set(code: string, result: T): void {
    const hash = this.hashCode(code);
    this.cache.set(hash, {
      result,
      timestamp: Date.now(),
      hash,
    });
  }

  has(code: string): boolean {
    return this.get(code) !== null;
  }

  clear(): void {
    this.cache.clear();
  }

  prune(): number {
    const now = Date.now();
    let removed = 0;

    for (const [hash, entry] of this.cache.entries()) {
      if (now - entry.timestamp > this.ttl) {
        this.cache.delete(hash);
        removed += 1;
      }
    }

    return removed;
  }

  getStats(): {
    size: number;
    oldestEntry: number | null;
    newestEntry: number | null;
  } {
    const timestamps = Array.from(this.cache.values()).map((entry) => entry.timestamp);
    return {
      size: this.cache.size,
      oldestEntry: timestamps.length > 0 ? Math.min(...timestamps) : null,
      newestEntry: timestamps.length > 0 ? Math.max(...timestamps) : null,
    };
  }

  private hashCode(code: string): string {
    return createHash('sha256').update(code, 'utf8').digest('hex');
  }
}

let compileCache: ShaderCache<Record<string, unknown>> | undefined;
let disassemblyCache: ShaderCache<Record<string, unknown>> | undefined;

export function getShaderCompileCache(): ShaderCache<Record<string, unknown>> {
  if (!compileCache) {
    compileCache = new ShaderCache<Record<string, unknown>>();
  }
  return compileCache;
}

export function getShaderDisassemblyCache(): ShaderCache<Record<string, unknown>> {
  if (!disassemblyCache) {
    disassemblyCache = new ShaderCache<Record<string, unknown>>();
  }
  return disassemblyCache;
}

export function resetShaderCaches(): void {
  compileCache = undefined;
  disassemblyCache = undefined;
}
