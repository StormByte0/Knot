import { useEffect, useRef, useState } from 'react';
import type { SelectedPassage, StoryMapStore } from '../../state/storyMapStore';
import { selectDerivedMeta } from '../../state/selectors';
import { useStoreSelector } from '../../state/createStore';
import { useHost } from '../../host/hostAdapter';
import { COLOR_PRESETS } from '../../domain/colors';
import { validatePassageName } from '../../domain/validation';
import {
  IconClose,
  IconCopy,
  IconEdit,
  IconFlag,
  IconFocus,
  IconFolderMove,
  IconOpenExt,
  IconPlay,
  IconTrash,
} from '../Icons';
import TagChipEditor from './TagChipEditor';

const SIZE_PRESETS = [
  { label: 'Compact', width: 160, height: 36 },
  { label: 'Card', width: 214, height: 96 },
  { label: 'Wide', width: 260, height: 48 },
  { label: 'Large', width: 260, height: 140 },
];

export default function SingleInspector({
  store,
  node,
  onClose,
}: {
  store: StoryMapStore;
  node: SelectedPassage;
  onClose: () => void;
}) {
  const host = useHost();
  const graphData = useStoreSelector(store, (s) => s.graphData);
  const focusSignal = useStoreSelector(store, (s) => s.inspectorFocus);
  const meta = selectDerivedMeta(graphData);
  const d = node.data;
  const name = d.label;

  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState(name);
  const [groupDraft, setGroupDraft] = useState(d.group ?? '');
  const [reachableDraft, setReachableDraft] = useState(d.manual_link_source ?? '');
  const [sizeW, setSizeW] = useState(d.size_w != null ? String(Math.round(d.size_w)) : '');
  const [sizeH, setSizeH] = useState(d.size_h != null ? String(Math.round(d.size_h)) : '');
  const [deleteArmed, setDeleteArmed] = useState(false);
  const [stripLinks, setStripLinks] = useState(true);

  const renameRef = useRef<HTMLInputElement>(null);
  const tagRef = useRef<HTMLInputElement>(null);
  const groupRef = useRef<HTMLInputElement>(null);
  const reachRef = useRef<HTMLInputElement>(null);
  const colorSecRef = useRef<HTMLElement>(null);
  const deleteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setRenaming(false);
    setDeleteArmed(false);
    setRenameDraft(d.label);
    setGroupDraft(d.group ?? '');
    setReachableDraft(d.manual_link_source ?? '');
    setSizeW(d.size_w != null ? String(Math.round(d.size_w)) : '');
    setSizeH(d.size_h != null ? String(Math.round(d.size_h)) : '');
  }, [node.id, d.label, d.group, d.manual_link_source, d.size_w, d.size_h]);

  useEffect(() => {
    if (!focusSignal) return;
    if (focusSignal.field === 'rename') {
      setRenaming(true);
      requestAnimationFrame(() => renameRef.current?.select());
    } else if (focusSignal.field === 'tags') {
      requestAnimationFrame(() => tagRef.current?.focus());
    } else if (focusSignal.field === 'group') {
      requestAnimationFrame(() => groupRef.current?.focus());
    } else if (focusSignal.field === 'reachable') {
      requestAnimationFrame(() => reachRef.current?.focus());
    } else if (focusSignal.field === 'color') {
      colorSecRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else if (focusSignal.field === 'delete') {
      armDelete();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusSignal?.ts]);

  useEffect(() => () => {
    if (deleteTimerRef.current) clearTimeout(deleteTimerRef.current);
  }, []);

  const armDelete = () => {
    setDeleteArmed(true);
    if (deleteTimerRef.current) clearTimeout(deleteTimerRef.current);
    deleteTimerRef.current = setTimeout(() => setDeleteArmed(false), 3500);
  };

  const commitRename = () => {
    const trimmed = renameDraft.trim();
    setRenaming(false);
    if (!trimmed || trimmed === name) return;
    if (validatePassageName(trimmed, meta.allPassageNameSet)) return;
    host.send({ command: 'renamePassage', name, new_name: trimmed });
  };

  const commitGroup = () => {
    const v = groupDraft.trim();
    if (v === (d.group ?? '')) return;
    host.send({ command: 'updatePassageMetadata', passage_name: name, group: v || null });
  };

  const commitReachable = () => {
    const v = reachableDraft.trim();
    if (v === (d.manual_link_source ?? '')) return;
    host.send({ command: 'updatePassageMetadata', passage_name: name, reachable: v || null });
  };

  const commitSize = () => {
    if (!sizeW.trim() && !sizeH.trim()) {
      if (d.size_w != null || d.size_h != null) {
        host.send({ command: 'updatePassageMetadata', passage_name: name, size: null });
      }
      return;
    }
    const width = Math.max(80, Math.min(2000, Math.round(Number(sizeW) || 160)));
    const height = Math.max(28, Math.min(2000, Math.round(Number(sizeH) || 36)));
    host.send({ command: 'updatePassageMetadata', passage_name: name, size: { width, height } });
  };

  const setTagColor = (tag: string, color: string) => {
    host.send({
      command: 'updateStorySettings',
      tag_colors: { ...(graphData?.tag_colors ?? {}), [tag]: color },
    });
  };

  const incoming = meta.incomingByNode.get(name) ?? [];
  const outgoing = meta.outgoingByNode.get(name) ?? [];
  const typeLabel = d.is_start ? 'Start' : d.is_metadata ? 'Metadata' : d.is_special ? 'Special' : d.is_unreachable ? 'Unreachable' : d.is_dead_end ? 'Dead end' : 'Passage';

  const jumpTo = (target: string) => {
    store.setState({
      canvasCommand: { kind: 'focusNode', name: target, pushHistory: true, ts: Date.now() },
    });
  };

  const highlightVar = (v: string) => {
    store.setState((s) => ({
      activeVariable: s.activeVariable === v ? null : v,
      colorLens: s.activeVariable === v ? 'default' : 'variable',
    }));
  };

  return (
    <>
      <div className="inspector__header">
        <div className="inspector__title-wrap">
          {renaming ? (
            <input
              ref={renameRef}
              className="inspector__rename-input"
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitRename();
                if (e.key === 'Escape') setRenaming(false);
              }}
              onBlur={commitRename}
              autoFocus
              spellCheck={false}
            />
          ) : (
            <span className="inspector__title" title={name}>{name}</span>
          )}
          <span className={`inspector__badge${d.is_start ? ' inspector__badge--start' : d.is_unreachable || d.is_dead_end ? ' inspector__badge--warn' : ''}`}>
            {typeLabel}
          </span>
        </div>
        <div className="inspector__header-actions">
          <button className="km-btn km-btn--icon" title="Rename (F2)" onClick={() => setRenaming(true)}>
            <IconEdit />
          </button>
          <button className="km-btn km-btn--icon" title="Close (Esc)" onClick={onClose}>
            <IconClose />
          </button>
        </div>
      </div>

      <div className="inspector__quick-bar">
        <button
          className="km-btn km-btn--subtle"
          onClick={() => host.send({ command: 'openPassage', file: d.file, line: d.line, passageName: name })}
        >
          <IconOpenExt /> Open
        </button>
        <button
          className="km-btn km-btn--play"
          onClick={() => host.send({ command: 'playFromPassage', passage_name: name })}
        >
          <IconPlay size={10} /> Play
        </button>
        <button
          className="km-btn km-btn--icon km-btn--subtle"
          title="Set as start passage"
          disabled={d.is_start}
          onClick={() => host.send({ command: 'setStartPassage', passage_name: name })}
        >
          <IconFlag />
        </button>
        <button
          className="km-btn km-btn--icon km-btn--subtle"
          title="Duplicate passage (Ctrl+D)"
          onClick={() => {
            const raw = graphData?.nodes.find((n) => n.id === node.id);
            store.setState({
              duplicateModal: {
                sourceName: name,
                sourceFile: d.file,
                x: raw?.position_x ?? 200,
                y: raw?.position_y ?? 200,
              },
            });
          }}
        >
          <IconCopy />
        </button>
        <button
          className="km-btn km-btn--icon km-btn--subtle"
          title="Move to file…"
          onClick={() => store.setState({ moveModal: [{ name, file: d.file }] })}
        >
          <IconFolderMove />
        </button>
        <button
          className="km-btn km-btn--icon km-btn--subtle"
          title="Focus local graph"
          onClick={() => store.setState({ focusMode: { root: node.id, depth: 2, direction: 'downstream' } })}
        >
          <IconFocus />
        </button>
      </div>

      <div className="inspector__scroll">
        <section className="inspector__section">
          <label className="inspector__label">
            <span>Tags</span>
            <span className="inspector__label-key">dot = tag color</span>
          </label>
          <TagChipEditor
            tags={d.tags}
            allTags={meta.allTags}
            tagColors={graphData?.tag_colors}
            inputRef={tagRef}
            onAdd={(tag) => host.send({ command: 'updatePassageMetadata', passage_name: name, tags: [...d.tags, tag] })}
            onRemove={(tag) => host.send({ command: 'updatePassageMetadata', passage_name: name, tags: d.tags.filter((t) => t !== tag) })}
            onSetTagColor={setTagColor}
          />
        </section>

        <section className="inspector__section" ref={colorSecRef}>
          <label className="inspector__label">Color</label>
          <div className="inspector__swatches">
            {COLOR_PRESETS.map((p) => (
              <button
                key={p.value}
                className={`inspector__swatch${d.metadata_color === p.value ? ' inspector__swatch--active' : ''}`}
                style={{ background: p.value }}
                title={p.label}
                onClick={() => host.send({ command: 'updatePassageMetadata', passage_name: name, color: p.value })}
              />
            ))}
            <input
              type="color"
              className="inspector__color-custom"
              value={d.metadata_color && /^#[0-9a-fA-F]{6}$/.test(d.metadata_color) ? d.metadata_color : '#3a7ca5'}
              onChange={(e) => host.send({ command: 'updatePassageMetadata', passage_name: name, color: e.target.value })}
              title="Custom hex color"
            />
            {d.metadata_color && (
              <button
                className="km-btn km-btn--subtle"
                onClick={() => host.send({ command: 'updatePassageMetadata', passage_name: name, color: null })}
              >
                Auto
              </button>
            )}
          </div>
        </section>

        <section className="inspector__section">
          <label className="inspector__label">Group</label>
          <input
            ref={groupRef}
            className="inspector__input"
            list="inspector-group-list"
            value={groupDraft}
            placeholder="No group"
            onChange={(e) => setGroupDraft(e.target.value)}
            onBlur={commitGroup}
            onKeyDown={(e) => { if (e.key === 'Enter') commitGroup(); }}
          />
          <datalist id="inspector-group-list">
            {meta.allGroups.map((g) => <option key={g} value={g} />)}
          </datalist>
        </section>

        <section className="inspector__section">
          <label className="inspector__label">Node Size</label>
          <div className="inspector__size-row">
            <input className="inspector__input inspector__input--num" type="number" placeholder="160" value={sizeW} onChange={(e) => setSizeW(e.target.value)} onBlur={commitSize} onKeyDown={(e) => { if (e.key === 'Enter') commitSize(); }} />
            <span>×</span>
            <input className="inspector__input inspector__input--num" type="number" placeholder="36" value={sizeH} onChange={(e) => setSizeH(e.target.value)} onBlur={commitSize} onKeyDown={(e) => { if (e.key === 'Enter') commitSize(); }} />
            {(d.size_w != null || d.size_h != null) && (
              <button
                className="km-btn km-btn--subtle"
                onClick={() => host.send({ command: 'updatePassageMetadata', passage_name: name, size: null })}
              >
                Reset
              </button>
            )}
          </div>
          <div className="inspector__preset-row">
            {SIZE_PRESETS.map((sp) => (
              <button
                key={sp.label}
                className="km-filter-chip"
                onClick={() => host.send({ command: 'updatePassageMetadata', passage_name: name, size: { width: sp.width, height: sp.height } })}
              >
                {sp.label}
              </button>
            ))}
          </div>
        </section>

        <section className="inspector__section">
          <label className="inspector__label">
            <span>Manual Link</span>
            <span className="inspector__label-key">reachable</span>
          </label>
          <div className="inspector__input-row">
            <input
              ref={reachRef}
              className="inspector__input"
              list="inspector-reachable-list"
              value={reachableDraft}
              placeholder="Source passage…"
              onChange={(e) => setReachableDraft(e.target.value)}
              onBlur={commitReachable}
              onKeyDown={(e) => { if (e.key === 'Enter') commitReachable(); }}
            />
            {d.manual_link_source && (
              <button
                className="km-btn km-btn--icon km-btn--subtle"
                title="Clear manual link"
                onClick={() => host.send({ command: 'updatePassageMetadata', passage_name: name, reachable: null })}
              >
                <IconClose size={10} />
              </button>
            )}
          </div>
          <datalist id="inspector-reachable-list">
            {meta.allPassageNames.filter((p) => p !== name).map((p) => <option key={p} value={p} />)}
          </datalist>
        </section>

        <section className="inspector__section">
          <label className="inspector__label">Connections ({incoming.length} in · {outgoing.length} out)</label>
          {outgoing.length > 0 && (
            <div className="inspector__nav-chips">
              {outgoing.slice(0, 12).map((o, i) => (
                <button
                  key={`${o.target}-${i}`}
                  className={`inspector__nav-chip${o.edgeType === 'broken' ? ' inspector__nav-chip--broken' : ''}`}
                  onClick={() => jumpTo(o.target)}
                >
                  → {o.target}
                </button>
              ))}
            </div>
          )}
          {incoming.length > 0 && (
            <div className="inspector__nav-chips">
              {incoming.slice(0, 12).map((inc, i) => (
                <button key={`${inc.source}-${i}`} className="inspector__nav-chip" onClick={() => jumpTo(inc.source)}>
                  ← {inc.source}
                </button>
              ))}
            </div>
          )}
        </section>

        {(d.var_writes.length > 0 || d.var_reads.length > 0) && (
          <section className="inspector__section">
            <label className="inspector__label">Variables (click to highlight footprint)</label>
            <div className="inspector__nav-chips">
              {d.var_writes.slice(0, 10).map((v) => (
                <button key={`w-${v}`} className="inspector__nav-chip inspector__nav-chip--write" onClick={() => highlightVar(v)}>
                  ✎ {v}
                </button>
              ))}
              {d.var_reads.slice(0, 10).map((v) => (
                <button key={`r-${v}`} className="inspector__nav-chip inspector__nav-chip--read" onClick={() => highlightVar(v)}>
                  {v}
                </button>
              ))}
            </div>
          </section>
        )}

        <section className="inspector__section">
          <div className="inspector__info-row">
            <span>File</span>
            <span>{d.fileShort}:{d.line + 1}</span>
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
                host.send({ command: 'deletePassage', passage_name: name, strip_links: stripLinks });
                store.setState({ selectedNodes: [] });
              }}
            >
              Confirm delete
            </button>
          </div>
        ) : (
          <button className="inspector__btn inspector__btn--danger" onClick={armDelete}>
            <IconTrash /> Delete passage
          </button>
        )}
      </div>
    </>
  );
}
