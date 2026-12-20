import { describe, expect, it } from 'vitest';
import { buildElements } from '../domain/buildElements';
import type { KnotGraphEdge, KnotGraphNode, KnotGraphResponse, PassageCardData } from '../protocol/graphTypes';

function node(id: string, extra: Partial<KnotGraphNode> = {}): KnotGraphNode {
  return {
    id,
    label: id,
    file: `file:///ws/src/${id.toLowerCase()}.twee`,
    line: 0,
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

function edge(source: string, target: string, edge_type = 'navigation'): KnotGraphEdge {
  return { source, target, edge_type };
}

const FIXTURE: KnotGraphResponse = {
  nodes: [
    node('Start', { is_start: true, out_degree: 2, var_writes: ['$hp'] }),
    node('Hall', { out_degree: 1, tags: ['combat'], group: 'Act 1', var_reads: ['$hp'] }),
    node('Cellar', { out_degree: 1, tags: ['secret'], group: 'Act 1' }),
    node('StoryData', { is_metadata: true }),
    node('StoryInit', { is_special: true }),
    node('Orphan', { is_unreachable: true, out_degree: 1 }),
    node('Missing', { is_placeholder: true }),
  ],
  edges: [
    edge('Start', 'Hall'),
    edge('Hall', 'Cellar'),
    edge('Cellar', 'Missing', 'broken'),
    edge('Orphan', 'Hall'),
    edge('Start', 'StoryInit', 'upstream'),
    edge('Hall', 'StoryData', 'include'),
  ],
  tag_colors: { combat: '#c64242' },
};

describe('buildElements', () => {
  it('shows all nodes by default including group box and zones', () => {
    const { nodes } = buildElements(FIXTURE, { hiddenEdgeKinds: new Set() });
    const ids = new Set(nodes.map((n) => n.id));
    for (const id of ['Start', 'Hall', 'Cellar', 'StoryData', 'StoryInit', 'Orphan', 'Missing', 'Act 1']) {
      expect(ids.has(id), id).toBe(true);
    }
  });

  it('hides categories via hiddenNodeKinds but never hides Start', () => {
    const data: KnotGraphResponse = {
      nodes: [
        node('Start', { is_start: true, is_metadata: true }),
        node('Meta', { is_metadata: true }),
        node('Ghost', { is_placeholder: true }),
      ],
      edges: [edge('Start', 'Meta'), edge('Start', 'Ghost', 'broken')],
    };
    const { nodes, edges } = buildElements(data, {
      hiddenEdgeKinds: new Set(),
      hiddenNodeKinds: new Set(['metadata', 'ghost']),
    });
    expect(nodes.map((n) => n.id)).toEqual(['Start']);
    expect(edges).toHaveLength(0);
  });

  it('swaps include edge direction (included → includer)', () => {
    const { edges } = buildElements(FIXTURE, { hiddenEdgeKinds: new Set() });
    const inc = edges.find((e) => e.data?.edgeKind === 'include');
    expect(inc?.source).toBe('StoryData');
    expect(inc?.target).toBe('Hall');
  });

  it('applies StoryData tag-colors in default lens and variable roles in variable lens', () => {
    const defRes = buildElements(FIXTURE, { hiddenEdgeKinds: new Set(), colorLens: 'default' });
    const hallDef = defRes.nodes.find((n) => n.id === 'Hall')!.data as PassageCardData;
    expect(hallDef.color).toBe('#c64242');

    const varRes = buildElements(FIXTURE, {
      hiddenEdgeKinds: new Set(),
      colorLens: 'variable',
      activeVariable: '$hp',
      detailMode: 'detailed',
    });
    const startVar = varRes.nodes.find((n) => n.id === 'Start')!.data as PassageCardData;
    const hallVar = varRes.nodes.find((n) => n.id === 'Hall')!.data as PassageCardData;
    expect(startVar.varRole).toBe('write');
    expect(hallVar.varRole).toBe('read');
    expect(startVar.detailMode).toBe('detailed');
  });

  it('respects anchored header positions and sessionPositions', () => {
    const data: KnotGraphResponse = {
      nodes: [
        node('A', { position_x: 100, position_y: 200 }),
        node('B'),
      ],
      edges: [edge('A', 'B')],
    };
    const session = new Map([['B', { x: 400, y: 200 }]]);
    const { nodes } = buildElements(data, { hiddenEdgeKinds: new Set(), sessionPositions: session });
    expect(nodes.find((n) => n.id === 'A')?.position).toEqual({ x: 100, y: 200 });
    expect(nodes.find((n) => n.id === 'B')?.position).toEqual({ x: 400, y: 200 });
  });

  it('tolerates empty graph', () => {
    const { nodes, edges } = buildElements({ nodes: [], edges: [] }, { hiddenEdgeKinds: new Set() });
    expect(nodes).toHaveLength(0);
    expect(edges).toHaveLength(0);
  });
});
