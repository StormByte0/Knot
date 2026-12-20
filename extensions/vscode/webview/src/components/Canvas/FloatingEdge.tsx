import { useCallback, useState } from 'react';
import { getStraightPath, useStore, type EdgeProps, type InternalNode, type ReactFlowState } from '@xyflow/react';
import type { StraightEdgeData } from '../../protocol/graphTypes';
import { PALETTE } from '../../domain/colors';
import {
  CARD_DIMENSIONS,
  computeOpenArrowhead,
  computeSelfLoopGeometry,
  getRoundedRectBorderPoint,
  perpOffset,
  type Rect,
} from '../../domain/geometry';

const ARROW_LEN = 7;
const ARROW_HALF = 3.75;
const ARROW_LEN_HOVER = 9;
const ARROW_HALF_HOVER = 4.75;

function readGeom(nodeId: string, s: ReactFlowState): Rect | null {
  const n = s.nodeLookup?.get(nodeId) as InternalNode | undefined;
  if (!n) return null;
  return {
    x: n.internals?.positionAbsolute?.x ?? 0,
    y: n.internals?.positionAbsolute?.y ?? 0,
    w: n.measured?.width ?? CARD_DIMENSIONS.compact.width,
    h: n.measured?.height ?? CARD_DIMENSIONS.compact.height,
  };
}

const geomEq = (a: Rect | null, b: Rect | null) =>
  a === b || (!!a && !!b && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h);

export default function FloatingEdge({
  id,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  data,
  style: edgeStyle,
}: EdgeProps) {
  const { edgeKind = 'navigation', offsetPx = 0, displayText } = (data ?? {}) as StraightEdgeData;
  const [hovered, setHovered] = useState(false);

  const srcSelector = useCallback((s: ReactFlowState) => readGeom(source, s), [source]);
  const tgtSelector = useCallback((s: ReactFlowState) => readGeom(target, s), [target]);
  const srcRect = useStore(srcSelector, geomEq);
  const tgtRect = useStore(tgtSelector, geomEq);

  const strokeWidth = hovered ? 2.2 : 1.4;
  const arrowLen = hovered ? ARROW_LEN_HOVER : ARROW_LEN;
  const arrowHalf = hovered ? ARROW_HALF_HOVER : ARROW_HALF;

  let path = '';
  let tip = { x: targetX, y: targetY };
  let tipDir = { x: 1, y: 0 };
  let labelPos = { x: (sourceX + targetX) / 2, y: (sourceY + targetY) / 2 };

  if (srcRect && tgtRect && source === target) {
    const loop = computeSelfLoopGeometry(srcRect, arrowLen);
    path = loop.path;
    tip = loop.tip;
    tipDir = loop.tipDir;
    labelPos = loop.labelPos;
  } else if (srcRect && tgtRect) {
    let sc = { x: srcRect.x + srcRect.w / 2, y: srcRect.y + srcRect.h / 2 };
    let tc = { x: tgtRect.x + tgtRect.w / 2, y: tgtRect.y + tgtRect.h / 2 };
    if (offsetPx !== 0) {
      const [ox, oy] = perpOffset(sc.x, sc.y, tc.x, tc.y, offsetPx);
      sc = { x: sc.x + ox, y: sc.y + oy };
      tc = { x: tc.x + ox, y: tc.y + oy };
    }
    const [bx, by] = getRoundedRectBorderPoint(sc, tc, srcRect.w, srcRect.h);
    const [tx, ty] = getRoundedRectBorderPoint(tc, sc, tgtRect.w, tgtRect.h);
    tip = { x: tx, y: ty };
    const len = Math.hypot(tx - bx, ty - by) || 1;
    tipDir = { x: (tx - bx) / len, y: (ty - by) / len };
    const lineLen = len > arrowLen * 2 ? len - arrowLen : len;
    [path] = getStraightPath({
      sourceX: bx,
      sourceY: by,
      targetX: bx + tipDir.x * lineLen,
      targetY: by + tipDir.y * lineLen,
    });
    labelPos = { x: (bx + tx) / 2, y: (by + ty) / 2 };
  } else {
    const len = Math.hypot(targetX - sourceX, targetY - sourceY) || 1;
    tipDir = { x: (targetX - sourceX) / len, y: (targetY - sourceY) / len };
    const lineLen = len > arrowLen * 2 ? len - arrowLen : len;
    [path] = getStraightPath({
      sourceX,
      sourceY,
      targetX: sourceX + tipDir.x * lineLen,
      targetY: sourceY + tipDir.y * lineLen,
    });
  }

  let stroke: string = PALETTE.edgeNav;
  let strokeDash: string | undefined;
  let opacity = 0.56;

  if (edgeKind === 'upstream') { stroke = PALETTE.edgeUp; strokeDash = '5 3'; opacity = 0.34; }
  else if (edgeKind === 'broken') { stroke = PALETTE.edgeBroken; strokeDash = '6 3'; opacity = 0.85; }
  else if (edgeKind === 'jump') { stroke = PALETTE.edgeJump; strokeDash = '8 4'; opacity = 0.65; }
  else if (edgeKind === 'include') { stroke = PALETTE.edgeInclude; strokeDash = '4 2 1 2'; opacity = 0.58; }
  else if (edgeKind === 'manual') { stroke = PALETTE.edgeManual; strokeDash = '1.5 3.5'; opacity = 0.88; }

  const styleOpacity = (edgeStyle as React.CSSProperties | undefined)?.opacity;
  const dimmed = typeof styleOpacity === 'number';
  if (hovered && !dimmed) opacity = Math.min(1, opacity + 0.28);
  if (dimmed) opacity = Math.min(opacity, styleOpacity);

  const arrowPath = computeOpenArrowhead(tip, tipDir, arrowLen, arrowHalf);

  return (
    <>
      <path
        id={id}
        d={path}
        fill="none"
        stroke={stroke}
        strokeWidth={strokeWidth}
        strokeDasharray={strokeDash}
        strokeLinecap={edgeKind === 'manual' ? 'round' : undefined}
        opacity={opacity}
        style={{ pointerEvents: 'none' }}
      />
      <path
        d={arrowPath}
        fill="none"
        stroke={stroke}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity={opacity}
        style={{ pointerEvents: 'none' }}
      />
      <path
        d={path}
        fill="none"
        stroke="transparent"
        strokeWidth={12}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        style={{ cursor: 'pointer', pointerEvents: 'stroke' }}
      />
      {hovered && (displayText || edgeKind === 'manual') && (
        <text
          x={labelPos.x}
          y={labelPos.y - 7}
          textAnchor="middle"
          style={{
            fill: edgeKind === 'manual' ? PALETTE.edgeManual : 'var(--fg-strong)',
            fontSize: '10px',
            fontWeight: 500,
            pointerEvents: 'none',
            userSelect: 'none',
          }}
        >
          {displayText
            ? (displayText.length > 32 ? `${displayText.slice(0, 30)}…` : displayText)
            : 'manual link'}
        </text>
      )}
    </>
  );
}
