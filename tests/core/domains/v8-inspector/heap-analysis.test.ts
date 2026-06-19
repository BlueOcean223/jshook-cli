import { afterEach, describe, expect, it } from 'vitest';

import type { CoreDomainContext } from '@core/domains/shared/registry';
import { V8InspectorHandlers } from '@core/domains/v8-inspector/handlers/impl';
import {
  clearSnapshotCache,
  storeSnapshot,
} from '@core/domains/v8-inspector/handlers/heap-snapshot';
import type { V8InspectorClient } from '@modules/v8-inspector/V8InspectorClient';

function leakFixtureSnapshot(): string {
  return [
    JSON.stringify({ snapshot: { node_types: [['object']] }, strings: ['edge'] }),
    JSON.stringify([0, '(root)', 1, 0]),
    JSON.stringify([1, 0, 0, 1]),
    JSON.stringify([0, 'Array', 2, 2 * 1024 * 1024]),
    JSON.stringify([1, 0, 0, 2]),
    JSON.stringify([0, 'Detached HTMLDivElement', 3, 128]),
  ].join('\n');
}

function createHandlers(): V8InspectorHandlers {
  return new V8InspectorHandlers({
    ctx: {
      eventBus: {
        emit: async () => undefined,
      },
    } as unknown as CoreDomainContext,
    client: {} as unknown as V8InspectorClient,
  });
}

describe('V8 heap analysis handlers', () => {
  afterEach(() => {
    clearSnapshotCache();
  });

  it('keeps snapshot analyze compatible while adding histogram and leaks', async () => {
    const snapshot = leakFixtureSnapshot();
    storeSnapshot({
      id: 'snapshot-1',
      chunks: [snapshot],
      capturedAt: '2026-06-20T00:00:00.000Z',
      sizeBytes: snapshot.length,
    });

    const result = await createHandlers().v8_heap_snapshot_analyze({
      snapshotId: 'snapshot-1',
      topN: 1,
      includeLeakDetection: true,
      minLeakSize: 1024,
    });

    expect(result.success).toBe(true);
    expect(result.summary.chunkCount).toBe(1);
    expect(result.summary.sizeBytes).toBe(snapshot.length);
    expect(result.objectAddress).toBe(`0x${snapshot.length.toString(16)}`);
    expect(result.classHistogram).toHaveLength(1);
    expect(result.classHistogram?.[0]?.className).toBe('Array');
    expect(result.suspectedLeaks?.map((leak) => leak.reason)).toContain('large-array');
  });

  it('exposes the dedicated heap leak finder with result limits', async () => {
    const snapshot = leakFixtureSnapshot();
    storeSnapshot({
      id: 'snapshot-2',
      chunks: [snapshot],
      capturedAt: '2026-06-20T00:00:00.000Z',
      sizeBytes: snapshot.length,
    });

    const result = await createHandlers().handle('v8_heap_find_leaks', {
      snapshotId: 'snapshot-2',
      minRetainedSize: 1024,
      maxResults: 1,
    });

    expect(result).toMatchObject({
      success: true,
      snapshotId: 'snapshot-2',
      totalCandidates: expect.any(Number),
    });
    expect((result as { leakCandidates: unknown[] }).leakCandidates).toHaveLength(1);
  });
});
