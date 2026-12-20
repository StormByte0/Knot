import { describe, expect, it } from 'vitest';
import {
  alignNodePositions,
  computeDagreLayout,
  computeGridPackLayout,
  distributeNodePositions,
} from '../domain/layout';

describe('layout', () => {
  const nodes = [
    { id: 'A', x: 10, y: 50, w: 160, h: 36, group: 'G1', file: 'file:///a.twee' },
    { id: 'B', x: 200, y: 10, w: 160, h: 36, group: 'G1', file: 'file:///a.twee' },
    { id: 'C', x: 500, y: 90, w: 160, h: 36, group: 'G2', file: 'file:///b.twee' },
  ];

  it('produces LR and TB dagre layouts without collisions', () => {
    const lr = computeDagreLayout(nodes, [{ id: '1', source: 'A', target: 'B' }], 'LR');
    const tb = computeDagreLayout(nodes, [{ id: '1', source: 'A', target: 'B' }], 'TB');
    expect(lr.get('B')!.x).toBeGreaterThan(lr.get('A')!.x);
    expect(tb.get('B')!.y).toBeGreaterThan(tb.get('A')!.y);
  });

  it('clusters nodes in grid-pack layout by group and file', () => {
    const byGroup = computeGridPackLayout(nodes, 'group');
    expect(byGroup.get('C')!.y).toBeGreaterThan(byGroup.get('A')!.y);
    const byFile = computeGridPackLayout(nodes, 'file');
    expect(byFile.size).toBe(3);
  });

  it('aligns and distributes selected nodes', () => {
    const left = alignNodePositions(nodes, 'left');
    expect(left.get('A')?.x).toBe(10);
    expect(left.get('B')?.x).toBe(10);
    expect(left.get('C')?.x).toBe(10);

    const dist = distributeNodePositions(nodes, 'horizontal');
    expect(dist.get('A')?.x).toBe(10);
    expect(dist.get('C')?.x).toBe(500);
    expect(dist.get('B')?.x).toBe(255);
  });
});
