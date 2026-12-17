import { describe, it, expect, vi } from 'vitest';

// StoryMap imports `vscode` from '../App', which calls acquireVsCodeApi()
// at module load — that global doesn't exist under Node. The mock is
// hoisted above the import by vitest's transform.
vi.mock('../App', () => ({
  vscode: { postMessage: vi.fn() },
}));

import { buildElements } from '../components/StoryMap';
import type { KnotGraphResponse, KnotGraphNode, KnotGraphEdge, EdgeKind, NodeCategory } from '../types';

// ── Fixture ────────────────────────────────────────────────────────────────
// A compact story covering every node category the filters can act on:
// Start, two plain passages, a metadata passage (StoryData), a special
// passage (StoryInit), an unreachable passage, and a ghost (broken link).

function node(id: string, extra: Partial<KnotGraphNode> = {}): KnotGraphNode {
  return {
    id,
    label: id,
    file: `src/${id.toLowerCase()}.twee`,
    line: 1,
    tags: [],
    out_degree: 0,
    in_degree: 0,
    is_special: false,
    is_metadata: false,
    is_unreachable: false,
    is_start: false,
    var_writes: [],
    var_reads: [],
    ...extra,
  };
}

function edge(source: string, target: string, type: string): KnotGraphEdge {
  return { source, target, edge_type: type };
}

const FIXTURE: KnotGraphResponse = {
  nodes: [
    node('Start', { is_start: true, out_degree: 2 }),
    node('Hall', { out_degree: 1 }),
    node('Cellar', { out_degree: 1 }),
    node('StoryData', { is_metadata: true }),
    node('StoryInit', { is_special: true }),
    node('Orphan', { is_unreachable: true, out_degree: 1 }),
    node('Missing', { is_placeholder: true }),
  ],
  edges: [
    edge('Start', 'Hall', 'navigation'),
    edge('Hall', 'Cellar', 'navigation'),
    edge('Cellar', 'Missing', 'broken'),
    edge('Orphan', 'Hall', 'navigation'),
    edge('Start', 'StoryInit', 'upstream'),
    edge('Hall', 'StoryData', 'navigation'),
  ],
} as unknown as KnotGraphResponse;

const nodeIds = (data: KnotGraphResponse, hiddenNodes: NodeCategory[] = [], hiddenEdges: EdgeKind[] = []) => {
  const { nodes } = buildElements(
    data,
    new Set(hiddenEdges),
    undefined,
    new Set(hiddenNodes),
  );
  return new Set(nodes.map(n => n.id));
};

const edgeTargets = (data: KnotGraphResponse, hiddenNodes: NodeCategory[] = [], hiddenEdges: EdgeKind[] = []) => {
  const { edges } = buildElements(
    data,
    new Set(hiddenEdges),
    undefined,
    new Set(hiddenNodes),
  );
  // Edge ids are `source→target` (with the include-swap caveat; no
  // include edges in this fixture). Sort for stable comparison.
  return edges.map(e => e.id).sort();
};

// ── Tests ──────────────────────────────────────────────────────────────────

describe('buildElements — node-category visibility (Legend chips)', () => {
  it('shows every node by default (metadata, special, unreachable, ghost included)', () => {
    const ids = nodeIds(FIXTURE);
    for (const id of ['Start', 'Hall', 'Cellar', 'StoryData', 'StoryInit', 'Orphan', 'Missing']) {
      expect(ids.has(id), `node ${id} should be visible`).toBe(true);
    }
  });

  it('hides metadata passages when the metadata category is off', () => {
    const ids = nodeIds(FIXTURE, ['metadata']);
    expect(ids.has('StoryData')).toBe(false);
    for (const id of ['Start', 'Hall', 'StoryInit', 'Orphan', 'Missing']) {
      expect(ids.has(id), `node ${id} should stay visible`).toBe(true);
    }
  });

  it('hides special passages when the special category is off', () => {
    const ids = nodeIds(FIXTURE, ['special']);
    expect(ids.has('StoryInit')).toBe(false);
    expect(ids.has('StoryData')).toBe(true); // metadata is a different category
  });

  it('hides unreachable passages when the unreachable category is off', () => {
    const ids = nodeIds(FIXTURE, ['unreachable']);
    expect(ids.has('Orphan')).toBe(false);
    expect(ids.has('Hall')).toBe(true);
  });

  it('hides ghost nodes when the ghost category is off', () => {
    const ids = nodeIds(FIXTURE, ['ghost']);
    expect(ids.has('Missing')).toBe(false);
    expect(ids.has('Hall')).toBe(true);
  });

  it('never hides the start node via a category it happens to match', () => {
    // A start passage that is ALSO metadata-flagged must survive hiding
    // metadata — the entry point is immune to category filters.
    const data: KnotGraphResponse = {
      nodes: [
        node('Start', { is_start: true, is_metadata: true }),
        node('Hall'),
      ],
      edges: [edge('Start', 'Hall', 'navigation')],
    } as unknown as KnotGraphResponse;
    const ids = nodeIds(data, ['metadata']);
    expect(ids.has('Start')).toBe(true);
    expect(ids.has('Hall')).toBe(true);
  });

  it('hides several categories at once', () => {
    const ids = nodeIds(FIXTURE, ['metadata', 'special', 'unreachable', 'ghost']);
    expect([...ids].sort()).toEqual(['Cellar', 'Hall', 'Start']);
  });

  it('drops edges whose endpoints were hidden with the node', () => {
    // Hiding metadata removes StoryData; the Hall→StoryData navigation
    // edge and the Start→StoryInit upstream edge (special hidden too)
    // must go with it — React Flow edges can't point at absent nodes.
    const withAll = edgeTargets(FIXTURE);
    expect(withAll).toContain('Start→Hall');
    expect(withAll).toContain('Hall→StoryData');

    const hidden = edgeTargets(FIXTURE, ['metadata', 'special']);
    expect(hidden).not.toContain('Hall→StoryData');
    expect(hidden).not.toContain('Start→StoryInit');
    expect(hidden).toContain('Start→Hall');
    expect(hidden).toContain('Hall→Cellar');
  });
});

describe('buildElements — edge-kind visibility (Legend chips, pre-existing)', () => {
  it('drops edges of a hidden kind while keeping their nodes', () => {
    const ids = nodeIds(FIXTURE, [], ['upstream']);
    expect(ids.has('StoryInit')).toBe(true);
    const edges = edgeTargets(FIXTURE, [], ['upstream']);
    expect(edges).not.toContain('Start→StoryInit');
    expect(edges).toContain('Start→Hall');
  });

  it('hides broken edges with the broken kind', () => {
    const edges = edgeTargets(FIXTURE, [], ['broken']);
    expect(edges).not.toContain('Cellar→Missing');
    // The ghost node itself stays visible — only its edge is gone.
    const ids = nodeIds(FIXTURE, [], ['broken']);
    expect(ids.has('Missing')).toBe(true);
  });
});

describe('buildElements — degenerate inputs', () => {
  it('tolerates empty node and edge lists', () => {
    const { nodes, edges } = buildElements({ nodes: [], edges: [] } as KnotGraphResponse, new Set());
    expect(nodes).toHaveLength(0);
    expect(edges).toHaveLength(0);
  });
});
