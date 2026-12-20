import type { Edge, Node } from '@xyflow/react';
import type {
  EdgeKind,
  GroupBoxData,
  KnotGraphNode,
  KnotGraphResponse,
  NodeCategory,
  PassageCardData,
  StraightEdgeData,
} from '../protocol/graphTypes';
import type { CardDetailMode, ColorLens } from '../protocol/workspaceTypes';
import {
  firstTagColor,
  hashColor,
  resolveNodeColor,
  shortFileName,
  variableRoleOf,
} from './colors';
import {
  BIDIR_OFFSET,
  CARD_DIMENSIONS,
  GRID_SNAP,
  computeGroupBounds,
} from './geometry';
import { computeDagreLayout } from './layout';
import { isDeadEndNode } from './search';

const START_ANCHOR_X = 420;
const START_ANCHOR_Y = 60;
const SPECIAL_BOX_X = 40;
const SPECIAL_BOX_Y = 60;
const UNREACHABLE_LIST_Y_OFFSET = 64;

export interface BuildElementsOptions {
  hiddenEdgeKinds: ReadonlySet<EdgeKind>;
  hiddenNodeKinds?: ReadonlySet<NodeCategory>;
  sessionPositions?: ReadonlyMap<string, { x: number; y: number }>;
  detailMode?: CardDetailMode;
  colorLens?: ColorLens;
  activeVariable?: string | null;
}

export function buildElements(
  data: KnotGraphResponse,
  opts: BuildElementsOptions,
): { nodes: Node[]; edges: Edge[] } {
  const {
    hiddenEdgeKinds,
    hiddenNodeKinds,
    sessionPositions,
    detailMode = 'compact',
    colorLens = 'default',
    activeVariable = null,
  } = opts;

  const cardSize = CARD_DIMENSIONS[detailMode];
  const nodeW = cardSize.width;
  const nodeH = cardSize.height;

  const rawNodesAll = Array.isArray(data?.nodes) ? data.nodes : [];
  const rawEdges = Array.isArray(data?.edges) ? data.edges : [];
  const tagColors = data?.tag_colors;

  const brokenSources = new Set<string>();
  let maxDegree = 0;
  for (const e of rawEdges) {
    if (e.edge_type === 'broken') brokenSources.add(e.source);
  }
  for (const n of rawNodesAll) {
    maxDegree = Math.max(maxDegree, (n.in_degree || 0) + (n.out_degree || 0));
  }

  // Start node is never hidden by category filters.
  const hideNode = (n: KnotGraphNode): boolean => {
    if (n.is_start) return false;
    if (hiddenNodeKinds?.has('ghost') && n.is_placeholder) return true;
    if (hiddenNodeKinds?.has('metadata') && n.is_metadata) return true;
    if (hiddenNodeKinds?.has('special') && n.is_special) return true;
    if (hiddenNodeKinds?.has('unreachable') && n.is_unreachable) return true;
    return false;
  };
  const rawNodes = rawNodesAll.filter((n) => !hideNode(n));

  const groupMembers = new Map<string, string[]>();
  const childToGroup = new Map<string, string>();
  for (const n of rawNodes) {
    if (n.group && !n.is_placeholder) {
      let arr = groupMembers.get(n.group);
      if (!arr) {
        arr = [];
        groupMembers.set(n.group, arr);
      }
      arr.push(n.id);
      childToGroup.set(n.id, n.group);
    }
  }

  const startNode = rawNodes.find((n) => n.is_start);
  const startId = startNode?.id;
  const specialSet = new Set(
    rawNodes
      .filter((n) => (n.is_special || n.is_metadata) && n.id !== startId && !n.is_placeholder)
      .map((n) => n.id),
  );
  const unreachableSet = new Set(
    rawNodes.filter((n) => n.is_unreachable && !n.is_placeholder).map((n) => n.id),
  );

  const specialNodes: KnotGraphNode[] = [];
  const unreachableNodes: KnotGraphNode[] = [];
  const regularNodes: KnotGraphNode[] = [];
  const placeholderNodes: KnotGraphNode[] = [];

  for (const n of rawNodes) {
    if (n.is_placeholder) {
      placeholderNodes.push(n);
    } else if (n.is_start) {
      // placed explicitly
    } else if (specialSet.has(n.id)) {
      specialNodes.push(n);
    } else if (unreachableSet.has(n.id)) {
      unreachableNodes.push(n);
    } else {
      regularNodes.push(n);
    }
  }

  const realNodes = rawNodes.filter((n) => !n.is_placeholder);
  const positionOf = (n: KnotGraphNode): { x: number; y: number } | null => {
    if (n.position_x != null && n.position_y != null) {
      return { x: n.position_x, y: n.position_y };
    }
    return sessionPositions?.get(n.id) ?? null;
  };
  const rawById = new Map(rawNodes.map((n) => [n.id, n] as const));

  const fixedPlacements: Array<{ n: KnotGraphNode; x: number; y: number }> = [];
  for (const n of realNodes) {
    const p = positionOf(n);
    if (p) fixedPlacements.push({ n, x: p.x, y: p.y });
  }
  const startIsFloating = !!startNode && !positionOf(startNode);

  const makePassageNode = (n: KnotGraphNode, x: number, y: number): Node<PassageCardData> => {
    const color = resolveNodeColor(n, colorLens, { tagColors, maxDegree, activeVariable });
    return {
      id: n.id,
      type: 'passage',
      position: { x: Math.round(x), y: Math.round(y) },
      data: {
        label: n.label,
        file: n.file,
        fileShort: shortFileName(n.file),
        line: n.line,
        tags: n.tags || [],
        out_degree: n.out_degree || 0,
        in_degree: n.in_degree || 0,
        is_special: !!n.is_special,
        is_metadata: !!n.is_metadata,
        is_unreachable: !!n.is_unreachable,
        is_start: !!n.is_start,
        is_placeholder: !!n.is_placeholder,
        is_entry: !!n.is_entry && !n.is_start,
        manual_link_source: n.manual_link_source,
        is_dead_end: isDeadEndNode(n),
        has_broken_out: brokenSources.has(n.id),
        color,
        metadata_color: n.color,
        tag_color: firstTagColor(n.tags || [], tagColors),
        size_w: n.size_w,
        size_h: n.size_h,
        var_writes: n.var_writes || [],
        var_reads: n.var_reads || [],
        excerpt: n.excerpt || '',
        group: childToGroup.get(n.id),
        dimmed: false,
        highlighted: false,
        focused: false,
        detailMode,
        varRole: variableRoleOf(n, activeVariable),
      },
    };
  };

  const sortSpecials = (list: KnotGraphNode[]) =>
    list.sort((a, b) => {
      if (a.is_metadata && !b.is_metadata) return -1;
      if (!a.is_metadata && b.is_metadata) return 1;
      return a.label.localeCompare(b.label);
    });

  const allPassageNodes: Node<PassageCardData>[] = [];

  if (fixedPlacements.length === realNodes.length && realNodes.length > 0) {
    for (const fp of fixedPlacements) {
      allPassageNodes.push(makePassageNode(fp.n, fp.x, fp.y));
    }
  } else if (fixedPlacements.length === 0) {
    if (startNode) {
      allPassageNodes.push(makePassageNode(startNode, START_ANCHOR_X, START_ANCHOR_Y));
    }
    sortSpecials(specialNodes);
    specialNodes.forEach((n, i) => {
      allPassageNodes.push(makePassageNode(n, SPECIAL_BOX_X, SPECIAL_BOX_Y + i * (nodeH + GRID_SNAP)));
    });
    unreachableNodes.sort((a, b) => a.label.localeCompare(b.label));
    const unreachableStartY =
      specialNodes.length > 0
        ? SPECIAL_BOX_Y + specialNodes.length * (nodeH + GRID_SNAP) + UNREACHABLE_LIST_Y_OFFSET
        : SPECIAL_BOX_Y;
    unreachableNodes.forEach((n, i) => {
      allPassageNodes.push(makePassageNode(n, SPECIAL_BOX_X, unreachableStartY + i * (nodeH + GRID_SNAP)));
    });

    if (regularNodes.length > 0) {
      const regularIds = new Set(regularNodes.map((n) => n.id));
      const subEdges = rawEdges
        .filter((e) => regularIds.has(e.source) && regularIds.has(e.target))
        .map((e, i) => ({ id: `dagre-${i}`, source: e.source, target: e.target }));
      const positions = computeDagreLayout(
        regularNodes.map((n) => ({ id: n.id, x: 0, y: 0, w: n.size_w, h: n.size_h })),
        subEdges,
        'LR',
        cardSize,
      );
      for (const n of regularNodes) {
        const p = positions.get(n.id) ?? { x: 0, y: 0 };
        allPassageNodes.push(
          makePassageNode(n, p.x + START_ANCHOR_X + nodeW + GRID_SNAP * 3, p.y + START_ANCHOR_Y),
        );
      }
    }
  } else {
    for (const fp of fixedPlacements) {
      allPassageNodes.push(makePassageNode(fp.n, fp.x, fp.y));
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const fp of fixedPlacements) {
      const w = fp.n.size_w ?? nodeW;
      const h = fp.n.size_h ?? nodeH;
      minX = Math.min(minX, fp.x);
      minY = Math.min(minY, fp.y);
      maxX = Math.max(maxX, fp.x + w);
      maxY = Math.max(maxY, fp.y + h);
    }

    const strays = sortSpecials(specialNodes.filter((n) => !positionOf(n)));
    const strayUnreach = unreachableNodes
      .filter((n) => !positionOf(n))
      .sort((a, b) => a.label.localeCompare(b.label));
    let strayY = maxY + GRID_SNAP * 4;
    for (const n of [...strays, ...strayUnreach]) {
      allPassageNodes.push(makePassageNode(n, minX, strayY));
      strayY += (n.size_h ?? nodeH) + GRID_SNAP;
    }

    const flowNodes = regularNodes.filter((n) => !positionOf(n));
    if (startIsFloating && startNode) flowNodes.unshift(startNode);
    if (flowNodes.length > 0) {
      const flowIds = new Set(flowNodes.map((n) => n.id));
      const subEdges = rawEdges
        .filter((e) => flowIds.has(e.source) && flowIds.has(e.target))
        .map((e, i) => ({ id: `dagre-m-${i}`, source: e.source, target: e.target }));
      const positions = computeDagreLayout(
        flowNodes.map((n) => ({ id: n.id, x: 0, y: 0, w: n.size_w, h: n.size_h })),
        subEdges,
        'LR',
        cardSize,
      );
      let dMinX = Infinity;
      let dMinY = Infinity;
      for (const p of positions.values()) {
        dMinX = Math.min(dMinX, p.x);
        dMinY = Math.min(dMinY, p.y);
      }
      const baseX = maxX + nodeW + GRID_SNAP * 3;
      const baseY = minY;
      for (const n of flowNodes) {
        const p = positions.get(n.id);
        if (p) allPassageNodes.push(makePassageNode(n, p.x - dMinX + baseX, p.y - dMinY + baseY));
      }
    }
  }

  // Dock ghost nodes beside their first incoming source passage.
  {
    const posById = new Map(allPassageNodes.map((n) => [n.id, n.position] as const));
    const widthById = new Map(rawNodes.map((n) => [n.id, n.size_w ?? nodeW] as const));
    placeholderNodes.sort((a, b) => a.label.localeCompare(b.label));
    placeholderNodes.forEach((ph, i) => {
      let x: number | null = null;
      let y: number | null = null;
      for (const e of rawEdges) {
        if (e.target !== ph.id) continue;
        const srcPos = posById.get(e.source);
        if (srcPos) {
          x = srcPos.x + (widthById.get(e.source) ?? nodeW) + 64;
          y = srcPos.y;
          break;
        }
      }
      if (x == null || y == null) {
        x = SPECIAL_BOX_X;
        y = START_ANCHOR_Y + 140 + i * (nodeH + GRID_SNAP);
      }
      allPassageNodes.push(makePassageNode(ph, x, y));
    });
  }

  // Group bounding boxes + read-only Specials/Unreachable zones.
  const rectOf = (n: Node<PassageCardData>) => ({
    x: n.position.x,
    y: n.position.y,
    w: n.data.size_w ?? nodeW,
    h: n.data.size_h ?? nodeH,
  });

  const groupNodes: Node<GroupBoxData>[] = [];
  for (const [gid, members] of groupMembers) {
    const children = allPassageNodes.filter((n) => members.includes(n.id));
    const bounds = computeGroupBounds(children.map(rectOf));
    if (!bounds) continue;
    groupNodes.push({
      id: gid,
      type: 'group',
      position: { x: bounds.x, y: bounds.y },
      data: {
        label: gid,
        memberIds: [...members],
        color: colorLens === 'group' ? hashColor(gid) : undefined,
      },
      style: { width: bounds.w, height: bounds.h },
      draggable: false,
      selectable: false,
      zIndex: -1,
    });
  }

  const pushReadOnlyZone = (
    id: string,
    label: string,
    members: Node<PassageCardData>[],
    bg: string,
    borderColor: string,
  ) => {
    const bounds = computeGroupBounds(members.map(rectOf), 24, 20);
    if (!bounds) return;
    groupNodes.push({
      id,
      type: 'group',
      position: { x: bounds.x, y: bounds.y },
      data: { label, memberIds: [], readOnly: true },
      style: { width: bounds.w, height: bounds.h, background: bg, borderColor },
      draggable: false,
      selectable: false,
      zIndex: -2,
    });
  };

  pushReadOnlyZone(
    '__specials__',
    'Special Passages',
    allPassageNodes.filter((n) => specialSet.has(n.id) && !positionOf(rawById.get(n.id)!)),
    'rgba(217, 123, 63, 0.045)',
    'rgba(217, 123, 63, 0.24)',
  );
  pushReadOnlyZone(
    '__unreachable__',
    'Unreachable',
    allPassageNodes.filter((n) => unreachableSet.has(n.id) && !positionOf(rawById.get(n.id)!)),
    'rgba(168, 117, 52, 0.045)',
    'rgba(168, 117, 52, 0.24)',
  );

  // Edges (include-swap per Twine convention, bidir offset, kind filter).
  const nodeIdSet = new Set(rawNodes.map((n) => n.id));
  const edgeSet = new Set(rawEdges.map((e) => `${e.source}→${e.target}`));
  const bidirFirst = new Set<string>();
  const usedIds = new Set<string>();
  const rfEdges: Edge<StraightEdgeData>[] = [];
  let idx = 0;

  for (const e of rawEdges) {
    if (!nodeIdSet.has(e.source) || !nodeIdSet.has(e.target)) continue;
    if (specialSet.has(e.source) && specialSet.has(e.target)) continue;
    if (specialSet.has(e.source) && e.target === startId) continue;

    const edgeKind: EdgeKind =
      e.edge_type === 'upstream' ? 'upstream'
      : e.edge_type === 'broken' ? 'broken'
      : e.edge_type === 'jump' ? 'jump'
      : e.edge_type === 'include' ? 'include'
      : e.edge_type === 'manual' ? 'manual'
      : 'navigation';

    if (hiddenEdgeKinds.has(edgeKind)) continue;

    let eid = `${e.source}→${e.target}`;
    if (usedIds.has(eid)) eid = `${eid}_${idx}`;
    usedIds.add(eid);
    idx++;

    let offsetPx = 0;
    if (edgeSet.has(`${e.source}→${e.target}`) && edgeSet.has(`${e.target}→${e.source}`)) {
      const pairKey = [e.source, e.target].sort().join('↔');
      if (!bidirFirst.has(pairKey)) {
        bidirFirst.add(pairKey);
        offsetPx = BIDIR_OFFSET;
      } else {
        offsetPx = -BIDIR_OFFSET;
      }
    }

    const isInclude = edgeKind === 'include';
    rfEdges.push({
      id: eid,
      source: isInclude ? e.target : e.source,
      target: isInclude ? e.source : e.target,
      type: 'straight',
      data: { edgeKind, offsetPx, displayText: e.display_text },
    });
  }

  return {
    nodes: [...groupNodes, ...allPassageNodes],
    edges: rfEdges,
  };
}
