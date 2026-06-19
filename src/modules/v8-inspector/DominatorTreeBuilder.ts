/**
 * Dominator tree builder for V8 heap snapshots.
 *
 * Uses a compact Lengauer-Tarjan-style pass to compute immediate dominators,
 * then derives retained sizes and simple leak candidates.
 */

import type { ParsedEdge, ParsedNode } from './HeapSnapshotParser';

export interface DominatorNode {
  nodeId: number;
  name: string;
  retainedSize: number;
  shallowSize: number;
  children: DominatorNode[];
}

export interface LeakCandidate {
  nodeId: number;
  name: string;
  reason: 'detached-dom' | 'large-array' | 'closure-leak' | 'large-retained';
  confidence: number;
  retainedSize: number;
  shallowSize: number;
  path: string[];
}

interface DFSState {
  pre: Map<number, number>;
  vertex: number[];
  parent: Map<number, number>;
}

function computeRetainedSizeRecursive(node: DominatorNode): number {
  let retained = node.shallowSize;

  for (const child of node.children) {
    retained += computeRetainedSizeRecursive(child);
  }

  node.retainedSize = retained;
  return retained;
}

export class DominatorTreeBuilder {
  private nodes: Map<number, ParsedNode> = new Map();
  private edges: ParsedEdge[] = [];
  private outgoingEdges: Map<number, number[]> = new Map();
  private incomingEdges: Map<number, number[]> = new Map();

  buildDominatorTree(nodes: ParsedNode[], edges: ParsedEdge[]): DominatorNode {
    this.nodes = new Map(nodes.map((node) => [node.id, node]));
    this.edges = edges;

    if (this.nodes.size === 0) {
      return {
        nodeId: 0,
        name: '(empty)',
        retainedSize: 0,
        shallowSize: 0,
        children: [],
      };
    }

    this.buildAdjacencyLists();

    const rootId = this.findGCRoot();
    const idom = this.computeImmediateDominators(rootId);
    const tree = this.buildTreeStructure(rootId, idom);
    this.computeRetainedSizes(tree);

    return tree;
  }

  computeRetainedSizes(tree: DominatorNode): void {
    computeRetainedSizeRecursive(tree);
  }

  findLeakCandidates(tree: DominatorNode, minRetainedSize = 1024 * 1024): LeakCandidate[] {
    const candidates: LeakCandidate[] = [];

    const traverse = (node: DominatorNode, path: string[]): void => {
      const currentPath = [...path, node.name];

      const detachedDOMCandidate = this.checkDetachedDOM(node, currentPath);
      if (detachedDOMCandidate) {
        candidates.push(detachedDOMCandidate);
      }

      const largeArrayCandidate = this.checkLargeArray(node, currentPath, minRetainedSize);
      if (largeArrayCandidate) {
        candidates.push(largeArrayCandidate);
      }

      const closureLeakCandidate = this.checkClosureLeak(node, currentPath, minRetainedSize);
      if (closureLeakCandidate) {
        candidates.push(closureLeakCandidate);
      }

      const largeRetainedCandidate = this.checkLargeRetained(node, currentPath, minRetainedSize);
      if (largeRetainedCandidate) {
        candidates.push(largeRetainedCandidate);
      }

      for (const child of node.children) {
        traverse(child, currentPath);
      }
    };

    traverse(tree, []);

    return candidates.toSorted((left, right) => {
      if (Math.abs(left.confidence - right.confidence) > 0.01) {
        return right.confidence - left.confidence;
      }
      return right.retainedSize - left.retainedSize;
    });
  }

  private buildAdjacencyLists(): void {
    this.outgoingEdges.clear();
    this.incomingEdges.clear();

    for (const edge of this.edges) {
      const outgoing = this.outgoingEdges.get(edge.fromId) ?? [];
      outgoing.push(edge.toId);
      this.outgoingEdges.set(edge.fromId, outgoing);

      const incoming = this.incomingEdges.get(edge.toId) ?? [];
      incoming.push(edge.fromId);
      this.incomingEdges.set(edge.toId, incoming);
    }
  }

  private findGCRoot(): number {
    for (const [id, node] of this.nodes) {
      const nameLower = node.name.toLowerCase();
      if (
        nameLower.includes('root') ||
        nameLower.includes('gc root') ||
        node.type === 'synthetic'
      ) {
        return id;
      }
    }

    let rootId = this.nodes.keys().next().value ?? 0;
    let maxOutgoing = -1;

    for (const [id] of this.nodes) {
      const outgoing = this.outgoingEdges.get(id)?.length ?? 0;
      if (outgoing > maxOutgoing) {
        maxOutgoing = outgoing;
        rootId = id;
      }
    }

    return rootId;
  }

  private computeImmediateDominators(rootId: number): Map<number, number> {
    const dfsState = this.doDFS(rootId);
    return this.computeLengauerTarjan(dfsState);
  }

  private doDFS(rootId: number): DFSState {
    const pre = new Map<number, number>();
    const vertex: number[] = [];
    const parent = new Map<number, number>();
    const visited = new Set<number>();
    let counter = 0;

    const dfs = (nodeId: number): void => {
      visited.add(nodeId);
      pre.set(nodeId, counter);
      vertex[counter] = nodeId;
      counter += 1;

      const children = this.outgoingEdges.get(nodeId) ?? [];
      for (const childId of children) {
        if (!visited.has(childId)) {
          parent.set(childId, nodeId);
          dfs(childId);
        }
      }
    };

    dfs(rootId);

    return { pre, vertex, parent };
  }

  private computeLengauerTarjan(dfsState: DFSState): Map<number, number> {
    const { pre, vertex, parent } = dfsState;
    const n = vertex.length;
    const semi = new Map<number, number>();
    const idom = new Map<number, number>();
    const bucket = new Map<number, Set<number>>();

    for (let index = 0; index < n; index += 1) {
      const nodeId = vertex[index];
      if (nodeId !== undefined) {
        semi.set(nodeId, index);
        bucket.set(nodeId, new Set());
      }
    }

    for (let index = n - 1; index >= 1; index -= 1) {
      const nodeId = vertex[index];
      if (nodeId === undefined) continue;

      const parentNodeId = parent.get(nodeId);
      if (parentNodeId === undefined) continue;

      const predecessors = this.incomingEdges.get(nodeId) ?? [];
      for (const predecessorId of predecessors) {
        const predecessorPre = pre.get(predecessorId);
        if (predecessorPre === undefined) continue;

        const evaluated = this.eval(predecessorId);
        const nodeSemi = semi.get(nodeId) ?? index;
        const evaluatedSemi = semi.get(evaluated) ?? pre.get(evaluated) ?? index;

        if (evaluatedSemi < nodeSemi) {
          semi.set(nodeId, evaluatedSemi);
        }
      }

      const nodeSemi = semi.get(nodeId) ?? index;
      const semiNode = vertex[nodeSemi];
      if (semiNode !== undefined) {
        const bucketSet = bucket.get(semiNode) ?? new Set();
        bucketSet.add(nodeId);
        bucket.set(semiNode, bucketSet);
      }

      const parentBucket = bucket.get(parentNodeId) ?? new Set();
      for (const bucketNodeId of parentBucket) {
        const evaluated = this.eval(bucketNodeId);
        const bucketSemi = semi.get(bucketNodeId) ?? 0;
        const evaluatedSemi = semi.get(evaluated) ?? 0;

        idom.set(bucketNodeId, evaluatedSemi < bucketSemi ? evaluated : parentNodeId);
      }
      bucket.set(parentNodeId, new Set());
    }

    for (let index = 1; index < n; index += 1) {
      const nodeId = vertex[index];
      if (nodeId === undefined) continue;

      const immediateDominator = idom.get(nodeId);
      if (immediateDominator === undefined) continue;

      const nodeSemi = semi.get(nodeId) ?? index;
      const semiNode = vertex[nodeSemi];

      if (immediateDominator !== semiNode) {
        const parentDominator = idom.get(immediateDominator);
        if (parentDominator !== undefined) {
          idom.set(nodeId, parentDominator);
        }
      }
    }

    return idom;
  }

  private eval(nodeId: number): number {
    return nodeId;
  }

  private buildTreeStructure(rootId: number, idom: Map<number, number>): DominatorNode {
    const treeNodes = new Map<number, DominatorNode>();

    for (const [id, node] of this.nodes) {
      treeNodes.set(id, {
        nodeId: id,
        name: node.name,
        retainedSize: 0,
        shallowSize: node.selfSize,
        children: [],
      });
    }

    for (const [childId, parentId] of idom) {
      const parent = treeNodes.get(parentId);
      const child = treeNodes.get(childId);

      if (parent && child) {
        parent.children.push(child);
      }
    }

    const root = treeNodes.get(rootId);
    if (!root) {
      throw new Error(`Root node ${rootId.toString()} not found in dominator tree`);
    }

    return root;
  }

  private checkDetachedDOM(node: DominatorNode, path: string[]): LeakCandidate | null {
    const nameLower = node.name.toLowerCase();

    if (nameLower.includes('detached')) {
      return {
        nodeId: node.nodeId,
        name: node.name,
        reason: 'detached-dom',
        confidence: 0.9,
        retainedSize: node.retainedSize,
        shallowSize: node.shallowSize,
        path,
      };
    }

    const isDOMNode =
      nameLower.startsWith('html') || nameLower.includes('element') || nameLower.includes('node');

    if (isDOMNode && (this.incomingEdges.get(node.nodeId)?.length ?? 0) < 2) {
      return {
        nodeId: node.nodeId,
        name: node.name,
        reason: 'detached-dom',
        confidence: 0.7,
        retainedSize: node.retainedSize,
        shallowSize: node.shallowSize,
        path,
      };
    }

    return null;
  }

  private checkLargeArray(
    node: DominatorNode,
    path: string[],
    minRetainedSize: number,
  ): LeakCandidate | null {
    const nameLower = node.name.toLowerCase();
    if (!nameLower.includes('array') || node.retainedSize <= minRetainedSize) {
      return null;
    }

    return {
      nodeId: node.nodeId,
      name: node.name,
      reason: 'large-array',
      confidence: Math.min(0.8, 0.5 + (node.retainedSize / (10 * 1024 * 1024)) * 0.3),
      retainedSize: node.retainedSize,
      shallowSize: node.shallowSize,
      path,
    };
  }

  private checkClosureLeak(
    node: DominatorNode,
    path: string[],
    minRetainedSize: number,
  ): LeakCandidate | null {
    const nameLower = node.name.toLowerCase();
    const retainedRatio = node.retainedSize / (node.shallowSize || 1);

    if (
      (nameLower.includes('function') || nameLower.includes('closure')) &&
      node.retainedSize > minRetainedSize &&
      retainedRatio > 10
    ) {
      return {
        nodeId: node.nodeId,
        name: node.name,
        reason: 'closure-leak',
        confidence: 0.75,
        retainedSize: node.retainedSize,
        shallowSize: node.shallowSize,
        path,
      };
    }

    return null;
  }

  private checkLargeRetained(
    node: DominatorNode,
    path: string[],
    minRetainedSize: number,
  ): LeakCandidate | null {
    if (path.length <= 1) {
      return null;
    }

    const nameLower = node.name.toLowerCase();
    if (nameLower.includes('root') || nameLower.includes('global')) {
      return null;
    }

    if (node.retainedSize > minRetainedSize * 5) {
      return {
        nodeId: node.nodeId,
        name: node.name,
        reason: 'large-retained',
        confidence: 0.6,
        retainedSize: node.retainedSize,
        shallowSize: node.shallowSize,
        path,
      };
    }

    return null;
  }
}
