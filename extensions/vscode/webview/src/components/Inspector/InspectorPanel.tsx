import { useCallback, useRef, useState } from 'react';
import type { StoryMapStore } from '../../state/storyMapStore';
import { useStoreSelector } from '../../state/createStore';
import { useHost } from '../../host/hostAdapter';
import SingleInspector from './SingleInspector';
import BulkInspector from './BulkInspector';

const WIDTH_KEY = 'knot.storymap.inspectorWidth';
const DEFAULT_W = 332;
const MIN_W = 276;
const MAX_W = 540;

export default function InspectorPanel({ store }: { store: StoryMapStore }) {
  const host = useHost();
  const nodes = useStoreSelector(store, (s) => s.selectedNodes);
  const panelRef = useRef<HTMLElement>(null);

  const [width, setWidth] = useState(() => {
    const saved = Number(host.getLocal(WIDTH_KEY));
    return Number.isFinite(saved) && saved >= MIN_W && saved <= MAX_W ? saved : DEFAULT_W;
  });

  const startResize = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    const move = (ev: PointerEvent) => {
      const right = panelRef.current?.getBoundingClientRect().right ?? 0;
      if (!right) return;
      setWidth(Math.min(MAX_W, Math.max(MIN_W, right - ev.clientX)));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      const w = panelRef.current?.getBoundingClientRect().width;
      if (w) host.setLocal(WIDTH_KEY, String(Math.round(w)));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }, [host]);

  if (nodes.length === 0) return null;

  const close = () => {
    store.setState({ canvasCommand: { kind: 'clearSelection', ts: Date.now() } });
  };

  return (
    <aside className="inspector" ref={panelRef} style={{ width }}>
      <div
        className="inspector__resizer"
        onPointerDown={startResize}
        onDoubleClick={() => {
          setWidth(DEFAULT_W);
          host.setLocal(WIDTH_KEY, String(DEFAULT_W));
        }}
        title="Drag to resize · double-click to reset"
      />
      {nodes.length === 1 ? (
        <SingleInspector store={store} node={nodes[0]} onClose={close} />
      ) : (
        <BulkInspector store={store} nodes={nodes} onClose={close} />
      )}
    </aside>
  );
}
