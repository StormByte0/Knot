import type { CardDetailMode } from '../protocol/workspaceTypes';

export const GRID_SNAP = 20;
export const NODE_RADIUS = 8;
export const BIDIR_OFFSET = 7;
export const GROUP_ESCAPE_GRACE = 12;
export const GROUP_PADDING = 26;
export const GROUP_HEADER_HEIGHT = 22;

export const CARD_DIMENSIONS: Record<CardDetailMode, { width: number; height: number }> = {
  compact: { width: 160, height: 36 },
  detailed: { width: 214, height: 96 },
};

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function snapTo(v: number, enabled: boolean): number {
  return enabled ? Math.round(v / GRID_SNAP) * GRID_SNAP : Math.round(v);
}

export function perpOffset(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  dist: number,
): [number, number] {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  return [(-dy / len) * dist, (dx / len) * dist];
}

/**
 * Exact intersection of a ray starting at `center` towards `target` with a
 * rounded rectangle of dimensions `(width, height)` and corner radius `radius`.
 */
export function getRoundedRectBorderPoint(
  center: { x: number; y: number },
  target: { x: number; y: number },
  width: number,
  height: number,
  radius: number = NODE_RADIUS,
): [number, number] {
  const dx = target.x - center.x;
  const dy = target.y - center.y;
  if (dx === 0 && dy === 0) return [center.x, center.y];

  const halfW = width / 2;
  const halfH = height / 2;
  const r = Math.min(radius, halfW, halfH);
  const absDx = Math.abs(dx);
  const absDy = Math.abs(dy);

  const dxDominant = absDx * halfH > absDy * halfW;
  const scale = dxDominant ? halfW / absDx : halfH / absDy;
  const px = center.x + dx * scale;
  const py = center.y + dy * scale;

  let ax: number | null = null;
  let ay = 0;
  if (dxDominant) {
    if (Math.abs(py - center.y) > halfH - r) {
      ax = center.x + Math.sign(dx) * (halfW - r);
      ay = center.y + Math.sign(py - center.y) * (halfH - r);
    }
  } else {
    if (Math.abs(px - center.x) > halfW - r) {
      ax = center.x + Math.sign(px - center.x) * (halfW - r);
      ay = center.y + Math.sign(dy) * (halfH - r);
    }
  }

  if (ax !== null) {
    const fx = ax - center.x;
    const fy = ay - center.y;
    const dd = dx * dx + dy * dy;
    const fd = fx * dx + fy * dy;
    const disc = fd * fd - dd * (fx * fx + fy * fy - r * r);
    if (disc >= 0) {
      const t = (fd + Math.sqrt(disc)) / dd;
      return [center.x + dx * t, center.y + dy * t];
    }
  }

  return [px, py];
}

export function computeSelfLoopGeometry(
  node: Rect,
  arrowLen: number,
): {
  path: string;
  tip: { x: number; y: number };
  tipDir: { x: number; y: number };
  labelPos: { x: number; y: number };
} {
  const right = node.x + node.w;
  const cY = node.y + node.h / 2;
  const yA = cY - Math.min(10, node.h * 0.28);
  const yB = cY + Math.min(10, node.h * 0.28);
  const bulge = 26 + Math.min(24, node.w * 0.2);
  const tip = { x: right, y: yB };
  const tLen = Math.hypot(bulge, 18) || 1;
  const tipDir = { x: -bulge / tLen, y: -18 / tLen };
  const ex = right - tipDir.x * arrowLen;
  const ey = yB - tipDir.y * arrowLen;
  const path = `M ${right} ${yA} C ${right + bulge} ${yA - 18}, ${right + bulge} ${yB + 18}, ${ex} ${ey}`;
  return {
    path,
    tip,
    tipDir,
    labelPos: { x: right + bulge * 0.78, y: cY },
  };
}

export function computeOpenArrowhead(
  tip: { x: number; y: number },
  tipDir: { x: number; y: number },
  arrowLen: number,
  arrowHalf: number,
): string {
  const baseX = tip.x - tipDir.x * arrowLen;
  const baseY = tip.y - tipDir.y * arrowLen;
  const nX = -tipDir.y * arrowHalf;
  const nY = tipDir.x * arrowHalf;
  return `M ${baseX + nX} ${baseY + nY} L ${tip.x} ${tip.y} L ${baseX - nX} ${baseY - nY}`;
}

export function computeGroupBounds(
  members: readonly Rect[],
  pad: number = GROUP_PADDING,
  headerH: number = GROUP_HEADER_HEIGHT,
): Rect | null {
  if (members.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const m of members) {
    minX = Math.min(minX, m.x);
    minY = Math.min(minY, m.y);
    maxX = Math.max(maxX, m.x + m.w);
    maxY = Math.max(maxY, m.y + m.h);
  }
  const x = Math.round(minX - pad);
  const y = Math.round(minY - pad - headerH);
  return {
    x,
    y,
    w: Math.round(maxX + pad - x),
    h: Math.round(maxY + pad - y),
  };
}

/**
 * Determine whether dragging `rect` updates its group membership:
 * - Returns new group id when dropped inside a different group box.
 * - Returns `null` when dragged outside its own group box (+ grace margin).
 * - Returns `undefined` when membership is unchanged.
 */
export function hitTestGroupMembership(
  rect: Rect,
  currentGroup: string | undefined,
  groupBoxes: ReadonlyArray<{ id: string } & Rect>,
  grace: number = GROUP_ESCAPE_GRACE,
): string | null | undefined {
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const inside = (b: Rect) => cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h;

  const otherBox = groupBoxes.find((b) => b.id !== currentGroup && inside(b));
  if (otherBox) return otherBox.id;

  if (currentGroup) {
    const ownBox = groupBoxes.find((b) => b.id === currentGroup);
    if (
      ownBox &&
      !inside({
        x: ownBox.x - grace,
        y: ownBox.y - grace,
        w: ownBox.w + grace * 2,
        h: ownBox.h + grace * 2,
      })
    ) {
      return null;
    }
  }
  return undefined;
}
