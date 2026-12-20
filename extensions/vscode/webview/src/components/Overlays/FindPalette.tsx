import { useEffect, useMemo, useRef, useState } from 'react';
import type { StoryMapStore } from '../../state/storyMapStore';
import { toggleSetItem } from '../../state/storyMapStore';
import { selectDerivedMeta } from '../../state/selectors';
import { useStoreSelector } from '../../state/createStore';
import { useHost } from '../../host/hostAdapter';
import { categoryColor, firstTagColor, shortFileName } from '../../domain/colors';
import { scorePassageMatch } from '../../domain/search';
import { IconClose, IconSearch } from '../Icons';

export default function FindPalette({ store }: { store: StoryMapStore }) {
  const host = useHost();
  const open = useStoreSelector(store, (s) => s.findOpen);
  const graphData = useStoreSelector(store, (s) => s.graphData);
  const searchQuery = useStoreSelector(store, (s) => s.searchQuery);
  const selectedTags = useStoreSelector(store, (s) => s.selectedTags);

  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const meta = selectDerivedMeta(graphData);
  const tagColors = graphData?.tag_colors;

  const results = useMemo(() => {
    const q = searchQuery.trim();
    const out = [];
    for (const n of graphData?.nodes ?? []) {
      if (n.is_placeholder) continue;
      if (selectedTags.size > 0 && !(n.tags ?? []).some((t) => selectedTags.has(t))) {
        continue;
      }
      const s = q ? scorePassageMatch(n, q) : 0;
      if (s !== null) out.push({ node: n, score: s });
    }
    out.sort((a, b) => a.score - b.score || a.node.label.localeCompare(b.node.label));
    return out.slice(0, 14);
  }, [graphData, searchQuery, selectedTags]);

  useEffect(() => { setActiveIndex(0); }, [searchQuery, selectedTags]);
  useEffect(() => {
    if (open) requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
      if (!open) {
        const mod = e.ctrlKey || e.metaKey;
        if (e.key === '/' && !typing && !mod && !e.altKey) {
          e.preventDefault();
          store.setState({ findOpen: true });
        } else if (mod && ['f', 'k', 'p'].includes(e.key.toLowerCase()) && !typing) {
          e.preventDefault();
          store.setState({ findOpen: true });
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        store.setState({ findOpen: false, searchQuery: '', selectedTags: new Set() });
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, store]);

  if (!open) return null;

  const choose = (label: string, file: string, line: number) => {
    store.setState({
      findOpen: false,
      searchQuery: '',
      selectedTags: new Set(),
      canvasCommand: { kind: 'focusNode', name: label, pushHistory: true, ts: Date.now() },
    });
    if (file) host.send({ command: 'openPassage', file, line, passageName: label });
  };

  return (
    <div
      className="find-backdrop"
      onMouseDown={() => store.setState({ findOpen: false })}
    >
      <div
        className="find-palette"
        role="dialog"
        aria-label="Find passages"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="find-palette__search">
          <IconSearch size={14} />
          <input
            ref={inputRef}
            className="find-palette__input"
            placeholder="Find passage by name, tag, group, file, or text…"
            value={searchQuery}
            onChange={(e) => store.setState({ searchQuery: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (results.length > 0) setActiveIndex((i) => (i + 1) % results.length);
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                if (results.length > 0) setActiveIndex((i) => (i - 1 + results.length) % results.length);
              } else if (e.key === 'Enter') {
                e.preventDefault();
                const pick = results[activeIndex] ?? results[0];
                if (pick) choose(pick.node.label, pick.node.file, pick.node.line);
              }
            }}
            spellCheck={false}
          />
          {searchQuery && (
            <button
              className="km-btn km-btn--icon"
              onClick={() => store.setState({ searchQuery: '' })}
              title="Clear search"
            >
              <IconClose size={11} />
            </button>
          )}
        </div>

        {meta.allTags.length > 0 && (
          <div className="find-palette__tags">
            {meta.allTags.map((tag) => (
              <button
                key={tag}
                className={`find-tag${selectedTags.has(tag) ? ' find-tag--on' : ''}`}
                onClick={() =>
                  store.setState((s) => ({ selectedTags: toggleSetItem(s.selectedTags, tag) }))
                }
              >
                {tag}
              </button>
            ))}
          </div>
        )}

        <div className="find-palette__results">
          {results.length === 0 ? (
            <div className="find-palette__empty">No matching passages.</div>
          ) : (
            results.map(({ node }, i) => {
              const dot = node.color ?? firstTagColor(node.tags, tagColors) ?? categoryColor(node);
              return (
                <button
                  key={node.id}
                  className={`find-row${i === activeIndex ? ' find-row--active' : ''}`}
                  onMouseEnter={() => setActiveIndex(i)}
                  onClick={() => choose(node.label, node.file, node.line)}
                >
                  <span className="find-row__dot" style={{ background: dot }} />
                  <span className="find-row__main">
                    <span className="find-row__name">{node.label}</span>
                    {node.excerpt && <span className="find-row__excerpt">{node.excerpt}</span>}
                  </span>
                  <span className="find-row__meta">
                    {node.group && <span>{node.group}</span>}
                    <span>{shortFileName(node.file)}:{node.line + 1}</span>
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="find-palette__footer">
          <span><kbd>↑</kbd><kbd>↓</kbd> browse</span>
          <span><kbd>Enter</kbd> focus &amp; open</span>
          <span><kbd>Esc</kbd> close &amp; clear</span>
        </div>
      </div>
    </div>
  );
}
