import { useEffect, useRef, useState } from 'react';
import type { SelectedPassage, StoryMapStore } from '../../state/storyMapStore';
import { selectDerivedMeta } from '../../state/selectors';
import { useStoreSelector } from '../../state/createStore';
import { useHost } from '../../host/hostAdapter';
import { COLOR_PRESETS } from '../../domain/colors';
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
  IconFolderMove,
  IconTrash,
} from '../Icons';
import TagChipEditor from './TagChipEditor';

export default function BulkInspector({
  store,
  nodes,
  onClose,
}: {
  store: StoryMapStore;
  nodes: SelectedPassage[];
  onClose: () => void;
}) {
  const host = useHost();
  const graphData = useStoreSelector(store, (s) => s.graphData);
  const meta = selectDerivedMeta(graphData);
  const names = nodes.map((n) => n.data.label);

  const commonTags = nodes[0].data.tags.filter((t) =>
    nodes.every((n) => n.data.tags.includes(t)),
  );

  const [groupDraft, setGroupDraft] = useState('');
  const [sizeW, setSizeW] = useState('');
  const [sizeH, setSizeH] = useState('');
  const [deleteArmed, setDeleteArmed] = useState(false);
  const [stripLinks, setStripLinks] = useState(true);
  const deleteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (deleteTimerRef.current) clearTimeout(deleteTimerRef.current);
  }, []);

  const armDelete = () => {
    setDeleteArmed(true);
    if (deleteTimerRef.current) clearTimeout(deleteTimerRef.current);
    deleteTimerRef.current = setTimeout(() => setDeleteArmed(false), 3500);
  };

  const applyBulk = (patch: { color?: string | null; group?: string | null; size?: { width: number; height: number } | null; add_tags?: string[]; remove_tags?: string[] }) => {
    host.send({ command: 'bulkUpdateMetadata', passage_names: names, ...patch });
  };

  const applySize = () => {
    if (!sizeW.trim() && !sizeH.trim()) return;
    applyBulk({
      size: {
        width: Math.max(80, Math.min(2000, Math.round(Number(sizeW) || 160))),
        height: Math.max(28, Math.min(2000, Math.round(Number(sizeH) || 36))),
      },
    });
  };

  return (
    <>
      <div className="inspector__header">
        <div className="inspector__title-wrap">
          <span className="inspector__title">{nodes.length} passages</span>
          <span className="inspector__badge inspector__badge--multi">Bulk edit</span>
        </div>
        <button className="km-btn km-btn--icon" title="Close (Esc)" onClick={onClose}>
          <IconClose />
        </button>
      </div>

      <div className="inspector__quick-bar">
        <button
          className="km-btn km-btn--subtle"
          onClick={() => store.setState({ moveModal: nodes.map((n) => ({ name: n.data.label, file: n.data.file })) })}
        >
          <IconFolderMove /> Move all…
        </button>
        <button
          className="km-btn km-btn--subtle"
          onClick={() => store.setState({ groupModal: { mode: 'create', members: names } })}
        >
          Group…
        </button>
        <button
          className="km-btn km-btn--subtle"
          onClick={() => store.setState({ canvasCommand: { kind: 'arrange', target: 'selection', dir: 'LR', ts: Date.now() } })}
        >
          Arrange
        </button>
      </div>

      <div className="inspector__scroll">
        <section className="inspector__section">
          <label className="inspector__label">Align &amp; Distribute</label>
          <div className="inspector__preset-row">
            <button className="km-btn km-btn--icon km-btn--subtle" title="Align Left" onClick={() => store.setState({ canvasCommand: { kind: 'align', axis: 'left', ts: Date.now() } })}><IconAlignLeft /></button>
            <button className="km-btn km-btn--icon km-btn--subtle" title="Align Center" onClick={() => store.setState({ canvasCommand: { kind: 'align', axis: 'center', ts: Date.now() } })}><IconAlignCenter /></button>
            <button className="km-btn km-btn--icon km-btn--subtle" title="Align Right" onClick={() => store.setState({ canvasCommand: { kind: 'align', axis: 'right', ts: Date.now() } })}><IconAlignRight /></button>
            <button className="km-btn km-btn--icon km-btn--subtle" title="Align Top" onClick={() => store.setState({ canvasCommand: { kind: 'align', axis: 'top', ts: Date.now() } })}><IconAlignTop /></button>
            <button className="km-btn km-btn--icon km-btn--subtle" title="Align Middle" onClick={() => store.setState({ canvasCommand: { kind: 'align', axis: 'middle', ts: Date.now() } })}><IconAlignMiddle /></button>
            <button className="km-btn km-btn--icon km-btn--subtle" title="Align Bottom" onClick={() => store.setState({ canvasCommand: { kind: 'align', axis: 'bottom', ts: Date.now() } })}><IconAlignBottom /></button>
            <button className="km-btn km-btn--icon km-btn--subtle" title="Distribute Horizontally" disabled={nodes.length < 3} onClick={() => store.setState({ canvasCommand: { kind: 'distribute', axis: 'horizontal', ts: Date.now() } })}><IconDistributeH /></button>
            <button className="km-btn km-btn--icon km-btn--subtle" title="Distribute Vertically" disabled={nodes.length < 3} onClick={() => store.setState({ canvasCommand: { kind: 'distribute', axis: 'vertical', ts: Date.now() } })}><IconDistributeV /></button>
          </div>
        </section>

        <section className="inspector__section">
          <label className="inspector__label">Shared Tags (atomic add/remove)</label>
          <TagChipEditor
            tags={commonTags}
            allTags={meta.allTags}
            placeholder="Add tag to all…"
            onAdd={(tag) => applyBulk({ add_tags: [tag] })}
            onRemove={(tag) => applyBulk({ remove_tags: [tag] })}
          />
          <div className="inspector__hint">
            Adding preserves each passage's existing tags.
          </div>
        </section>

        <section className="inspector__section">
          <label className="inspector__label">Color — all {nodes.length}</label>
          <div className="inspector__swatches">
            {COLOR_PRESETS.map((p) => (
              <button
                key={p.value}
                className="inspector__swatch"
                style={{ background: p.value }}
                title={p.label}
                onClick={() => applyBulk({ color: p.value })}
              />
            ))}
            <button className="km-btn km-btn--subtle" onClick={() => applyBulk({ color: null })}>
              Auto
            </button>
          </div>
        </section>

        <section className="inspector__section">
          <label className="inspector__label">Group — all {nodes.length}</label>
          <div className="inspector__input-row">
            <input
              className="inspector__input"
              list="bulk-group-list"
              placeholder="Set or clear group…"
              value={groupDraft}
              onChange={(e) => setGroupDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') applyBulk({ group: groupDraft.trim() || null });
              }}
            />
            <button className="km-btn km-btn--subtle" onClick={() => applyBulk({ group: groupDraft.trim() || null })}>
              Apply
            </button>
          </div>
          <datalist id="bulk-group-list">
            {meta.allGroups.map((g) => <option key={g} value={g} />)}
          </datalist>
        </section>

        <section className="inspector__section">
          <label className="inspector__label">Node Size — all {nodes.length}</label>
          <div className="inspector__size-row">
            <input className="inspector__input inspector__input--num" type="number" placeholder="160" value={sizeW} onChange={(e) => setSizeW(e.target.value)} />
            <span>×</span>
            <input className="inspector__input inspector__input--num" type="number" placeholder="36" value={sizeH} onChange={(e) => setSizeH(e.target.value)} />
            <button className="km-btn km-btn--subtle" onClick={applySize} disabled={!sizeW && !sizeH}>
              Apply
            </button>
          </div>
        </section>
      </div>

      <div className="inspector__actions">
        {deleteArmed ? (
          <div className="inspector__delete-confirm">
            <label className="inspector__delete-check">
              <input type="checkbox" checked={stripLinks} onChange={(e) => setStripLinks(e.target.checked)} />
              Unwrap links
            </label>
            <button
              className="inspector__btn inspector__btn--danger inspector__btn--confirm"
              onClick={() => {
                host.send({ command: 'deletePassages', passage_names: names, strip_links: stripLinks });
                store.setState({ selectedNodes: [] });
              }}
            >
              Confirm ({nodes.length})
            </button>
          </div>
        ) : (
          <button className="inspector__btn inspector__btn--danger" onClick={armDelete}>
            <IconTrash /> Delete {nodes.length} passages
          </button>
        )}
      </div>
    </>
  );
}
