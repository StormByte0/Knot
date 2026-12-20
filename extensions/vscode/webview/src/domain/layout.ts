import dagre from 'dagre';
import type { AlignAxis, DistributeAxis, GridPackGroupBy } from '../protocol/workspaceTypes';
import { shortFileName } from './colors';
import { CARD_DIMENSIONS, GRID_SNAP } from './geometry';

export interface LayoutNodeInput {
  id: string;
  x: number;
  y: number;
  w?: number;
  h?: number;
  group?: string;
  file?: string;
  tags?: string[];
  label?: string;
}

export interface LayoutEdgeInput {
  id: string;
  source: string;
  target: string;
}

/**
 * Hierarchical Dagre layout respecting per-node widths and heights so detailed
 * story cards never collide.
 */
export function computeDagreLayout(
  nodes: readonly LayoutNodeInput[],
  edges: readonly LayoutEdgeInput[],
  dir: 'LR' | 'TB' = 'LR',
  defaultSize: { width: number; height: number } = CARD_DIMENSIONS.compact,
): Map<string, { x: number; y: number }> {
  const out = new Map<string, { x: number; y: number }>();
  if (nodes.length === 0) return out;

  const g = new dagre.graphlib.Graph({ multigraph: true });
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({
    rankdir: dir,
    nodesep: Math.round(defaultSize.height * 0.8 + 16),
    ranksep: dir === 'LR' ? 64 : 56,
    marginx: 40,
    marginy: 40,
    acyclicer: 'greedy',
    ranker: 'network-simplex',
  });

  const sizeMap = new Map<string, { w: number; h: number }>();
  for (const n of nodes) {
    const w = n.w ?? defaultSize.width;
    const h = n.h ?? defaultSize.height;
    sizeMap.set(n.id, { w, h });
    g.setNode(n.id, { width: w + 16, height: h + 12 });
  }

  for (const e of edges) {
    if (sizeMap.has(e.source) && sizeMap.has(e.target) && e.source !== e.target) {
      g.setEdge(e.source, e.target, {}, e.id);
    }
  }

  dagre.layout(g);

  for (const n of nodes) {
    const pos = g.node(n.id);
    const sz = sizeMap.get(n.id)!;
    if (pos) {
      out.set(n.id, {
        x: Math.round((pos.x - sz.w / 2) / GRID_SNAP) * GRID_SNAP,
        y: Math.round((pos.y - sz.h / 2) / GRID_SNAP) * GRID_SNAP,
      });
    }
  }
  return out;
}

/**
 * Clean grid-pack layout clustered by group, primary tag, source file, or flat grid.
 */
export function computeGridPackLayout(
  nodes: readonly LayoutNodeInput[],
  groupBy: GridPackGroupBy = 'group',
  defaultSize: { width: number; height: number } = CARD_DIMENSIONS.compact,
): Map<string, { x: number; y: number }> {
  const out = new Map<string, { x: number; y: number }>();
  if (nodes.length === 0) return out;

  const bucketKey = (n: LayoutNodeInput): string => {
    if (groupBy === 'group') return n.group || 'Ungrouped';
    if (groupBy === 'file') return shortFileName(n.file || '') || 'No file';
    if (groupBy === 'tag') return n.tags?.[0] || 'Untagged';
    return 'All';
  };

  const buckets = new Map<string, LayoutNodeInput[]>();
  for (const n of nodes) {
    const key = bucketKey(n);
    const list = buckets.get(key);
    if (list) list.push(n);
    else buckets.set(key, [n]);
  }

  const orderedKeys = [...buckets.keys()].sort((a, b) => {
    const aSpecial = a === 'Ungrouped' || a === 'Untagged' || a === 'No file';
    const bSpecial = b === 'Ungrouped' || b === 'Untagged' || b === 'No file';
    if (aSpecial !== bSpecial) return aSpecial ? 1 : -1;
    return a.localeCompare(b);
  });

  const gapX = 28;
  const gapY = 22;
  const clusterGapY = 64;
  let cursorY = 40;

  for (const key of orderedKeys) {
    const items = [...buckets.get(key)!].sort((a, b) =>
      (a.label ?? a.id).localeCompare(b.label ?? b.id),
    );
    const cols = Math.max(1, Math.min(6, Math.ceil(Math.sqrt(items.length * 1.35))));
    let maxRowH = 0;
    let maxCellW = defaultSize.width;
    for (const item of items) {
      maxCellW = Math.max(maxCellW, item.w ?? defaultSize.width);
      maxRowH = Math.max(maxRowH, item.h ?? defaultSize.height);
    }

    const startX = 60;
    for (let i = 0; i < items.length; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      out.set(items[i].id, {
        x: Math.round((startX + col * (maxCellW + gapX)) / GRID_SNAP) * GRID_SNAP,
        y: Math.round((cursorY + row * (maxRowH + gapY)) / GRID_SNAP) * GRID_SNAP,
      });
    }

    const rows = Math.ceil(items.length / cols);
    cursorY += rows * (maxRowH + gapY) + clusterGapY;
  }

  return out;
}

/** Align 2+ selected nodes along an edge or center axis. */
export function alignNodePositions(
  nodes: readonly LayoutNodeInput[],
  axis: AlignAxis,
  defaultSize: { width: number; height: number } = CARD_DIMENSIONS.compact,
): Map<string, { x: number; y: number }> {
  const out = new Map<string, { x: number; y: number }>();
  if (nodes.length < 2) return out;

  const box = (n: LayoutNodeInput) => ({
    id: n.id,
    x: n.x,
    y: n.y,
    w: n.w ?? defaultSize.width,
    h: n.h ?? defaultSize.height,
  });
  const boxes = nodes.map(box);

  const minX = Math.min(...boxes.map((b) => b.x));
  const maxX = Math.max(...boxes.map((b) => b.x + b.w));
  const centerX = (minX + maxX) / 2;

  const minY = Math.min(...boxes.map((b) => b.y));
  const maxY = Math.max(...boxes.map((b) => b.y + b.h));
  const centerY = (minY + maxY) / 2;

  for (const b of boxes) {
    let x = b.x;
    let y = b.y;
    switch (axis) {
      case 'left':   x = minX; break;
      case 'center': x = centerX - b.w / 2; break;
      case 'right':  x = maxX - b.w; break;
      case 'top':    y = minY; break;
      case 'middle': y = centerY - b.h / 2; break;
      case 'bottom': y = maxY - b.h; break;
    }
    out.set(b.id, { x: Math.round(x), y: Math.round(y) });
  }
  return out;
}

/** Evenly distribute 3+ selected nodes along horizontal or vertical axis. */
export function distributeNodePositions(
  nodes: readonly LayoutNodeInput[],
  axis: DistributeAxis,
  defaultSize: { width: number; height: number } = CARD_DIMENSIONS.compact,
): Map<string, { x: number; y: number }> {
  const out = new Map<string, { x: number; y: number }>();
  if (nodes.length < 3) return out;

  const boxes = nodes.map((n) => ({
    id: n.id,
    x: n.x,
    y: n.y,
    w: n.w ?? defaultSize.width,
    h: n.h ?? defaultSize.height,
  }));

  if (axis === 'horizontal') {
    boxes.sort((a, b) => a.x - b.x);
    const first = boxes[0];
    const last = boxes[boxes.length - 1];
    const totalWidth = boxes.reduce((acc, b) => acc + b.w, 0);
    const span = last.x + last.w - first.x;
    const gap = (span - totalWidth) / (boxes.length - 1);
    let cursor = first.x;
    for (const b of boxes) {
      out.set(b.id, { x: Math.round(cursor), y: Math.round(b.y) });
      cursor += b.w + gap;
    }
  } else {
    boxes.sort((a, b) => a.y - b.y);
    const first = boxes[0];
    const last = boxes[boxes.length - 1];
    const totalHeight = boxes.reduce((acc, b) => acc + b.h, 0);
    const span = last.y + last.h - first.y;
    const gap = (span - totalHeight) / (boxes.length - 1);
    let cursor = first.y;
    for (const b of boxes) {
      out.set(b.id, { x: Math.round(b.x), y: Math.round(cursor) });
      cursor += b.h + gap;
    }
  }
  return out;
}
