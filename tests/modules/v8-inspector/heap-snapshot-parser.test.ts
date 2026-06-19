import { describe, expect, it } from 'vitest';
import { HeapSnapshotParser } from '@modules/v8-inspector/HeapSnapshotParser';

describe('HeapSnapshotParser', () => {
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

  it('parses line-based heap snapshot nodes', () => {
    const snapshot = [
      JSON.stringify({ snapshot: { node_types: [['object']] }, strings: ['(root)', 'MyObject'] }),
      JSON.stringify([0, 'MyObject', 1, 64]),
      JSON.stringify([0, 'MyObject', 2, 32]),
    ].join('\n');
    const parser = new HeapSnapshotParser(snapshot);
    const nodes = parser.parseNodes();
    expect(nodes).toHaveLength(2);
    expect(nodes[0]?.name).toBe('MyObject');
  });

  it('parses standard heap snapshot payloads', () => {
    const snapshot = JSON.stringify({
      snapshot: {
        meta: {
          node_fields: ['type', 'name', 'id', 'self_size', 'edge_count'],
          edge_fields: ['type', 'name_or_index', 'to_node'],
          node_types: [['object']],
          edge_types: [['property']],
        },
      },
      strings: ['root'],
      nodes: [0, 0, 1, 64, 0],
      edges: [],
    });
    const parser = new HeapSnapshotParser(snapshot);
    expect(parser.parseNodes()).toHaveLength(1);
  });

  it('exports summary and retained sizes', () => {
    const snapshot = [
      JSON.stringify({ snapshot: { node_types: [['object']] }, strings: ['(root)', 'MyObject'] }),
      JSON.stringify([0, 'MyObject', 1, 64]),
    ].join('\n');
    const parser = new HeapSnapshotParser(snapshot);
    expect(parser.exportSummary().totalNodes).toBe(1);
    expect(Array.from(parser.computeRetainedSizes().keys())).toContain(1);
  });

  it('analyzes heap snapshots with dominator and leak detection details', async () => {
    const parser = new HeapSnapshotParser(leakFixtureSnapshot());
    const analysis = await parser.analyzeHeap('snapshot-test', {
      includeDominatorTree: true,
      dominatorTreeDepth: 1,
      includeLeakDetection: true,
      minLeakSize: 1024,
    });

    expect(analysis.statistics.totalObjects).toBe(3);
    expect(analysis.statistics.detachedDOMNodes).toBe(1);
    expect(analysis.classHistogram[0]?.className).toBe('Array');
    expect(analysis.dominatorTree?.name).toBe('(root)');
    expect(analysis.dominatorTree?.children[0]?.children).toEqual([]);
    expect(analysis.suspectedLeaks?.map((leak) => leak.reason)).toContain('large-array');
    expect(analysis.metadata.snapshotId).toBe('snapshot-test');
  });
});
