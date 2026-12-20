import { describe, expect, it } from 'vitest';
import {
  computeGroupBounds,
  computeOpenArrowhead,
  computeSelfLoopGeometry,
  getRoundedRectBorderPoint,
  hitTestGroupMembership,
  snapTo,
} from '../domain/geometry';

describe('geometry', () => {
  it('snaps coordinates when enabled and rounds when disabled', () => {
    expect(snapTo(31, true)).toBe(40);
    expect(snapTo(29, true)).toBe(20);
    expect(snapTo(31.6, false)).toBe(32);
  });

  it('intersects rounded rect sides and corners accurately', () => {
    const [rx, ry] = getRoundedRectBorderPoint({ x: 0, y: 0 }, { x: 200, y: 0 }, 160, 36, 8);
    expect(rx).toBeCloseTo(80, 3);
    expect(ry).toBeCloseTo(0, 3);

    const [cx, cy] = getRoundedRectBorderPoint({ x: 0, y: 0 }, { x: 160, y: 160 }, 160, 36, 8);
    expect(Math.abs(cx)).toBeLessThanOrEqual(80);
    expect(Math.abs(cy)).toBeLessThanOrEqual(18);
  });

  it('computes self-loop and open arrowhead paths', () => {
    const loop = computeSelfLoopGeometry({ x: 100, y: 100, w: 160, h: 36 }, 7);
    expect(loop.path.startsWith('M 260')).toBe(true);
    const arrow = computeOpenArrowhead(loop.tip, loop.tipDir, 7, 3.75);
    expect(arrow.startsWith('M ')).toBe(true);
  });

  it('computes group bounds and hit-tests drop-in / drag-out', () => {
    const bounds = computeGroupBounds([{ x: 100, y: 100, w: 160, h: 36 }], 20, 20);
    expect(bounds).toEqual({ x: 80, y: 60, w: 200, h: 96 });

    const groups = [{ id: 'Act 1', x: 0, y: 0, w: 200, h: 200 }, { id: 'Act 2', x: 400, y: 0, w: 200, h: 200 }];
    expect(hitTestGroupMembership({ x: 420, y: 40, w: 100, h: 36 }, 'Act 1', groups)).toBe('Act 2');
    expect(hitTestGroupMembership({ x: 260, y: 40, w: 100, h: 36 }, 'Act 1', groups)).toBeNull();
    expect(hitTestGroupMembership({ x: 40, y: 40, w: 100, h: 36 }, 'Act 1', groups)).toBeUndefined();
  });
});
