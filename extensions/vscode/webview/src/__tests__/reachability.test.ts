import { describe, expect, it } from 'vitest';
import { computeReachableSubgraph } from '../domain/reachability';

const EDGES = [
  { source: 'A', target: 'B' },
  { source: 'B', target: 'C' },
  { source: 'C', target: 'D' },
  { source: 'X', target: 'B' },
];

describe('computeReachableSubgraph', () => {
  it('walks downstream by hop depth', () => {
    expect([...computeReachableSubgraph('A', EDGES, 1, 'downstream')].sort()).toEqual(['A', 'B']);
    expect([...computeReachableSubgraph('A', EDGES, 2, 'downstream')].sort()).toEqual(['A', 'B', 'C']);
  });

  it('walks upstream and both directions', () => {
    expect([...computeReachableSubgraph('B', EDGES, 1, 'upstream')].sort()).toEqual(['A', 'B', 'X']);
    expect([...computeReachableSubgraph('B', EDGES, 1, 'both')].sort()).toEqual(['A', 'B', 'C', 'X']);
  });
});
