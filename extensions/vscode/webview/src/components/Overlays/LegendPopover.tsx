import type { EdgeKind, NodeCategory } from '../../protocol/graphTypes';
import type { StoryMapStore } from '../../state/storyMapStore';
import { toggleSetItem } from '../../state/storyMapStore';
import { useStoreSelector } from '../../state/createStore';
import { PALETTE } from '../../domain/colors';

const NODE_TOGGLES: Array<{ cat: NodeCategory; label: string; color: string }> = [
  { cat: 'metadata', label: 'Metadata', color: PALETTE.metadata },
  { cat: 'special', label: 'Special', color: PALETTE.special },
  { cat: 'unreachable', label: 'Unreachable', color: PALETTE.unreachable },
  { cat: 'ghost', label: 'Ghost (missing)', color: PALETTE.ghost },
];

const EDGE_TOGGLES: Array<{ kind: EdgeKind; label: string; color: string; style: string }> = [
  { kind: 'navigation', label: 'Navigate', color: PALETTE.edgeNav, style: 'solid' },
  { kind: 'jump', label: 'Jump (<<goto>>)', color: PALETTE.edgeJump, style: 'dashed' },
  { kind: 'include', label: 'Include', color: PALETTE.edgeInclude, style: 'dashed' },
  { kind: 'upstream', label: 'Lifecycle', color: PALETTE.edgeUp, style: 'dashed' },
  { kind: 'manual', label: 'Manual link', color: PALETTE.edgeManual, style: 'dotted' },
  { kind: 'broken', label: 'Broken link', color: PALETTE.edgeBroken, style: 'dashed' },
];

export default function LegendPopover({ store }: { store: StoryMapStore }) {
  const visible = useStoreSelector(store, (s) => s.showLegend);
  const hiddenNodeKinds = useStoreSelector(store, (s) => s.hiddenNodeKinds);
  const hiddenEdgeKinds = useStoreSelector(store, (s) => s.hiddenEdgeKinds);

  if (!visible) return null;

  return (
    <div className="km-legend" aria-label="Story Map Legend">
      <div className="km-legend__sec">Passages (click to toggle)</div>
      <div className="km-legend__row">
        <span className="km-legend__card" style={{ '--c': PALETTE.normal } as React.CSSProperties} />
        Passage
      </div>
      <div className="km-legend__row">
        <span className="km-legend__card" style={{ '--c': PALETTE.start } as React.CSSProperties} />
        Start
      </div>
      {NODE_TOGGLES.map((item) => {
        const off = hiddenNodeKinds.has(item.cat);
        return (
          <button
            key={item.cat}
            className={`km-legend__row km-legend__row--toggle${off ? ' km-legend__row--off' : ''}`}
            onClick={() =>
              store.setState((s) => ({ hiddenNodeKinds: toggleSetItem(s.hiddenNodeKinds, item.cat) }))
            }
          >
            <span className="km-legend__card" style={{ '--c': item.color } as React.CSSProperties} />
            {item.label}
            <span className="km-legend__state">{off ? 'off' : ''}</span>
          </button>
        );
      })}

      <div className="km-legend__sec">Edges (click to toggle)</div>
      {EDGE_TOGGLES.map((item) => {
        const off = hiddenEdgeKinds.has(item.kind);
        return (
          <button
            key={item.kind}
            className={`km-legend__row km-legend__row--toggle${off ? ' km-legend__row--off' : ''}`}
            onClick={() =>
              store.setState((s) => ({ hiddenEdgeKinds: toggleSetItem(s.hiddenEdgeKinds, item.kind) }))
            }
          >
            <span
              className="km-legend__edge"
              style={{
                borderTopColor: item.color,
                borderTopStyle: item.style as React.CSSProperties['borderTopStyle'],
              }}
            />
            {item.label}
            <span className="km-legend__state">{off ? 'off' : ''}</span>
          </button>
        );
      })}
    </div>
  );
}
