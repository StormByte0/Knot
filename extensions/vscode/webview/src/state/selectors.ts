import type { KnotGraphNode, KnotGraphResponse } from '../protocol/graphTypes';
import type { WorkspaceFileInfo } from '../protocol/workspaceTypes';
import { isDeadEndNode } from '../domain/search';

export interface DerivedGraphMeta {
  allTags: string[];
  allGroups: string[];
  allPassageNames: string[];
  allPassageNameSet: Set<string>;
  allVariables: string[];
  brokenSources: Set<string>;
  issueCounts: {
    unreachable: number;
    deadend: number;
    broken: number;
    special: number;
    total: number;
  };
  incomingByNode: Map<string, Array<{ source: string; edgeType: string }>>;
  outgoingByNode: Map<string, Array<{ target: string; edgeType: string }>>;
}

const EMPTY_META: DerivedGraphMeta = {
  allTags: [],
  allGroups: [],
  allPassageNames: [],
  allPassageNameSet: new Set(),
  allVariables: [],
  brokenSources: new Set(),
  issueCounts: { unreachable: 0, deadend: 0, broken: 0, special: 0, total: 0 },
  incomingByNode: new Map(),
  outgoingByNode: new Map(),
};

let lastGraphRef: KnotGraphResponse | null = null;
let lastMeta: DerivedGraphMeta = EMPTY_META;

export function selectDerivedMeta(graphData: KnotGraphResponse | null): DerivedGraphMeta {
  if (!graphData) return EMPTY_META;
  if (graphData === lastGraphRef) return lastMeta;

  const tagSet = new Set<string>();
  const groupSet = new Set<string>();
  const varSet = new Set<string>();
  const allPassageNames: string[] = [];
  const brokenSources = new Set<string>();
  const incomingByNode = new Map<string, Array<{ source: string; edgeType: string }>>();
  const outgoingByNode = new Map<string, Array<{ target: string; edgeType: string }>>();

  let unreachable = 0;
  let deadend = 0;
  let broken = 0;
  let special = 0;

  for (const e of graphData.edges ?? []) {
    if (e.edge_type === 'broken') {
      brokenSources.add(e.source);
      broken++;
    }
    let outArr = outgoingByNode.get(e.source);
    if (!outArr) { outArr = []; outgoingByNode.set(e.source, outArr); }
    outArr.push({ target: e.target, edgeType: e.edge_type });

    let inArr = incomingByNode.get(e.target);
    if (!inArr) { inArr = []; incomingByNode.set(e.target, inArr); }
    inArr.push({ source: e.source, edgeType: e.edge_type });
  }

  for (const n of graphData.nodes ?? []) {
    for (const t of n.tags ?? []) tagSet.add(t);
    if (n.group) groupSet.add(n.group);
    for (const v of n.var_writes ?? []) varSet.add(v);
    for (const v of n.var_reads ?? []) varSet.add(v);
    if (!n.is_placeholder) allPassageNames.push(n.label);
    if (n.is_unreachable && !n.is_placeholder) unreachable++;
    if (isDeadEndNode(n)) deadend++;
    if (n.is_special || n.is_metadata) special++;
  }

  const allTags = [...tagSet].sort((a, b) => a.localeCompare(b));
  const allGroups = [...groupSet].sort((a, b) => a.localeCompare(b));
  const allVariables = [...varSet].sort((a, b) => a.localeCompare(b));
  allPassageNames.sort((a, b) => a.localeCompare(b));

  lastGraphRef = graphData;
  lastMeta = {
    allTags,
    allGroups,
    allPassageNames,
    allPassageNameSet: new Set(allPassageNames),
    allVariables,
    brokenSources,
    issueCounts: {
      unreachable,
      deadend,
      broken,
      special,
      total: unreachable + broken,
    },
    incomingByNode,
    outgoingByNode,
  };
  return lastMeta;
}

export function selectDefaultTargetFile(
  graphData: KnotGraphResponse | null,
  tweeFiles: readonly WorkspaceFileInfo[],
): string | undefined {
  const real = tweeFiles.filter((f) => f.kind === 'twee');
  if (real.length === 0) return undefined;
  const storyDataFile = graphData?.nodes.find((n: KnotGraphNode) => n.label === 'StoryData')?.file;
  if (storyDataFile && real.some((f) => f.uri === storyDataFile)) {
    return storyDataFile;
  }
  return [...real].sort((a, b) => b.passageCount - a.passageCount)[0]?.uri;
}
