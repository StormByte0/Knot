import type { FocusDirection } from '../protocol/workspaceTypes';

export interface SimpleEdge {
  source: string;
  target: string;
}

/**
 * N-hop BFS over rendered edges supporting downstream, upstream, or both directions.
 */
export function computeReachableSubgraph(
  rootId: string,
  edges: readonly SimpleEdge[],
  depth: number,
  direction: FocusDirection = 'downstream',
): Set<string> {
  const outAdj = new Map<string, string[]>();
  const inAdj = new Map<string, string[]>();

  const push = (map: Map<string, string[]>, k: string, v: string) => {
    const arr = map.get(k);
    if (arr) arr.push(v);
    else map.set(k, [v]);
  };

  for (const e of edges) {
    if (e.source === e.target) continue;
    push(outAdj, e.source, e.target);
    push(inAdj, e.target, e.source);
  }

  const visited = new Set<string>([rootId]);
  let frontier: string[] = [rootId];

  for (let d = 0; d < depth && frontier.length > 0; d++) {
    const next: string[] = [];
    for (const id of frontier) {
      const neighbors: string[] = [];
      if (direction === 'downstream' || direction === 'both') {
        neighbors.push(...(outAdj.get(id) ?? []));
      }
      if (direction === 'upstream' || direction === 'both') {
        neighbors.push(...(inAdj.get(id) ?? []));
      }
      for (const n of neighbors) {
        if (!visited.has(n)) {
          visited.add(n);
          next.push(n);
        }
      }
    }
    frontier = next;
  }

  return visited;
}
