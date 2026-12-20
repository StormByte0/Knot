import type { PassageCardData } from '../../protocol/graphTypes';
import type { FocusDirection } from '../../protocol/workspaceTypes';
import type { StoryMapStore } from '../../state/storyMapStore';
import { useStoreSelector } from '../../state/createStore';
import {
  IconAlignBottom,
  IconAlignCenter,
  IconAlignLeft,
  IconAlignMiddle,
  IconAlignRight,
  IconAlignTop,
  IconClose,
  IconDistributeH,
  IconDistributeV,
  IconFit,
  IconFolderMove,
  IconTrash,
} from '../Icons';

export interface TooltipState {
  x: number;
  y: number;
  data: PassageCardData;
}

const ZOOM_PRESETS: Array<{ label: string; value: number | 'fit' }> = [
  { label: '25%', value: 0.25 },
  { label: '50%', value: 0.5 },
  { label: '75%', value: 0.75 },
  { label: '100%', value: 1 },
  { label: '150%', value: 1.5 },
  { label: '200%', value: 2 },
  { label: 'Zoom to fit', value: 'fit' },
];

export function MultiSelectBar({ store }: { store: StoryMapStore }) {
  const selected = useStoreSelector(store, (s) => s.selectedNodes);
  if (selected.length < 2) return null;
  const names = selected.map((n) => n.data.label);

  return (
    <div className="km-sel-bar">
      <span className="km-sel-bar__count">{selected.length} selected</span>
      <div className="km-sel-bar__sep" />
      <button className="km-btn km-btn--icon" title="Align Left" onClick={() => store.setState({ canvasCommand: { kind: 'align', axis: 'left', ts: Date.now() } })}><IconAlignLeft /></button>
      <button className="km-btn km-btn--icon" title="Align Center" onClick={() => store.setState({ canvasCommand: { kind: 'align', axis: 'center', ts: Date.now() } })}><IconAlignCenter /></button>
      <button className="km-btn km-btn--icon" title="Align Right" onClick={() => store.setState({ canvasCommand: { kind: 'align', axis: 'right', ts: Date.now() } })}><IconAlignRight /></button>
      <button className="km-btn km-btn--icon" title="Align Top" onClick={() => store.setState({ canvasCommand: { kind: 'align', axis: 'top', ts: Date.now() } })}><IconAlignTop /></button>
      <button className="km-btn km-btn--icon" title="Align Middle" onClick={() => store.setState({ canvasCommand: { kind: 'align', axis: 'middle', ts: Date.now() } })}><IconAlignMiddle /></button>
      <button className="km-btn km-btn--icon" title="Align Bottom" onClick={() => store.setState({ canvasCommand: { kind: 'align', axis: 'bottom', ts: Date.now() } })}><IconAlignBottom /></button>
      <button className="km-btn km-btn--icon" title="Distribute Horizontally" disabled={selected.length < 3} onClick={() => store.setState({ canvasCommand: { kind: 'distribute', axis: 'horizontal', ts: Date.now() } })}><IconDistributeH /></button>
      <button className="km-btn km-btn--icon" title="Distribute Vertically" disabled={selected.length < 3} onClick={() => store.setState({ canvasCommand: { kind: 'distribute', axis: 'vertical', ts: Date.now() } })}><IconDistributeV /></button>
      <div className="km-sel-bar__sep" />
      <button className="km-btn" onClick={() => store.setState({ groupModal: { mode: 'create', members: names } })}>Group</button>
      <button className="km-btn km-btn--icon" title="Move to file…" onClick={() => store.setState({ moveModal: selected.map((n) => ({ name: n.data.label, file: n.data.file })) })}><IconFolderMove /></button>
      <button className="km-btn km-btn--icon" title="Delete selected" onClick={() => store.setState({ inspectorFocus: { field: 'delete', ts: Date.now() } })}><IconTrash /></button>
    </div>
  );
}

export function FocusModeBar({
  store,
  shownCount,
  onExit,
}: {
  store: StoryMapStore;
  shownCount: number;
  onExit: () => void;
}) {
  const focusMode = useStoreSelector(store, (s) => s.focusMode);
  if (!focusMode) return null;

  const setDir = (direction: FocusDirection) =>
    store.setState({ focusMode: { ...focusMode, direction } });

  return (
    <div className="km-focus-chip">
      <span className="km-focus-chip__dot" />
      <span>{focusMode.root} · {shownCount} shown</span>
      {(['downstream', 'upstream', 'both'] as FocusDirection[]).map((dir) => (
        <button
          key={dir}
          className={`km-focus-chip__btn${focusMode.direction === dir ? ' km-focus-chip__btn--on' : ''}`}
          onClick={() => setDir(dir)}
        >
          {dir === 'downstream' ? 'Out' : dir === 'upstream' ? 'In' : 'Both'}
        </button>
      ))}
      <button
        className="km-focus-chip__btn"
        disabled={focusMode.depth <= 1}
        onClick={() => store.setState({ focusMode: { ...focusMode, depth: focusMode.depth - 1 } })}
      >
        −
      </button>
      <span>{focusMode.depth} hop{focusMode.depth === 1 ? '' : 's'}</span>
      <button
        className="km-focus-chip__btn"
        disabled={focusMode.depth >= 15}
        onClick={() => store.setState({ focusMode: { ...focusMode, depth: focusMode.depth + 1 } })}
      >
        +
      </button>
      <button className="km-focus-chip__btn" title="Exit focus (Esc)" onClick={onExit}>
        <IconClose size={10} />
      </button>
    </div>
  );
}

export function ZoomWidget({
  zoomPct,
  onZoomIn,
  onZoomOut,
  onFit,
  onPreset,
}: {
  zoomPct: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
  onPreset: (v: number | 'fit') => void;
}) {
  return (
    <div className="zoom-widget">
      <button className="zoom-widget__btn" title="Zoom out (-)" onClick={onZoomOut}>−</button>
      <span className="zoom-widget__pct">{zoomPct}%</span>
      <button className="zoom-widget__btn" title="Zoom in (+)" onClick={onZoomIn}>+</button>
      <button className="zoom-widget__btn" title="Zoom to fit (F)" onClick={onFit}><IconFit size={12} /></button>
      <select
        className="zoom-widget__select"
        aria-label="Zoom preset"
        value=""
        onChange={(e) => {
          const v = e.target.value;
          if (!v) return;
          onPreset(v === 'fit' ? 'fit' : Number(v));
          e.currentTarget.value = '';
        }}
      >
        <option value="">▾</option>
        {ZOOM_PRESETS.map((p) => (
          <option key={p.label} value={String(p.value)}>{p.label}</option>
        ))}
      </select>
    </div>
  );
}

export function NodeTooltip({ tip }: { tip: TooltipState | null }) {
  if (!tip) return null;
  const d = tip.data;
  const typeLabel = d.is_placeholder ? 'Missing passage' : d.is_start ? 'Start' : d.is_metadata ? 'Metadata' : d.is_special ? 'Special' : d.is_unreachable ? 'Unreachable' : d.is_dead_end ? 'Dead end' : 'Passage';
  return (
    <div
      className="node-tooltip"
      style={{
        left: Math.min(tip.x + 14, window.innerWidth - 280),
        top: Math.min(tip.y + 12, window.innerHeight - 190),
      }}
    >
      <div className="node-tooltip__name">{d.label}</div>
      <div className="node-tooltip__type">{typeLabel}</div>
      {d.excerpt && <div className="node-tooltip__excerpt">{d.excerpt.slice(0, 120)}</div>}
      <div className="node-tooltip__row">
        <span className="node-tooltip__key">Links</span>
        <span className="node-tooltip__val">{d.in_degree} in · {d.out_degree} out</span>
      </div>
      {d.tags.length > 0 && (
        <div className="node-tooltip__row">
          <span className="node-tooltip__key">Tags</span>
          <span className="node-tooltip__val">{d.tags.join(', ')}</span>
        </div>
      )}
      {d.fileShort && (
        <div className="node-tooltip__row">
          <span className="node-tooltip__key">File</span>
          <span className="node-tooltip__val">{d.fileShort}:{d.line + 1}</span>
        </div>
      )}
      <div className="node-tooltip__hint">{d.is_placeholder ? 'Click to create' : 'Click to open'}</div>
    </div>
  );
}
