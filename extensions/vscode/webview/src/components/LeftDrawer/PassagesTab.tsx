import { useMemo, useState } from 'react';
import type { PassageIssueFilter, PassageSortKey } from '../../protocol/workspaceTypes';
import type { StoryMapStore } from '../../state/storyMapStore';
import { useStoreSelector } from '../../state/createStore';
import { selectDerivedMeta } from '../../state/selectors';
import { useHost } from '../../host/hostAdapter';
import { categoryColor, firstTagColor, shortFileName } from '../../domain/colors';
import { matchesIssueFilter, scorePassageMatch, sortPassageNodes } from '../../domain/search';
import { IconPlay } from '../Icons';

const FILTERS: Array<{ id: PassageIssueFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'unreachable', label: 'Unreachable' },
  { id: 'deadend', label: 'Dead Ends' },
  { id: 'broken', label: 'Broken' },
  { id: 'special', label: 'Special' },
];

export default function PassagesTab({ store }: { store: StoryMapStore }) {
  const host = useHost();
  const graphData = useStoreSelector(store, (s) => s.graphData);
  const sortKey = useStoreSelector(store, (s) => s.passageSortKey);
  const sortAsc = useStoreSelector(store, (s) => s.passageSortAsc);
  const issueFilter = useStoreSelector(store, (s) => s.passageIssueFilter);
  const selectedNodes = useStoreSelector(store, (s) => s.selectedNodes);
  const [localQuery, setLocalQuery] = useState('');

  const meta = selectDerivedMeta(graphData);
  const selectedIds = useMemo(
    () => new Set(selectedNodes.map((n) => n.id)),
    [selectedNodes],
  );

  const visiblePassages = useMemo(() => {
    const raw = (graphData?.nodes ?? []).filter((n) => {
      if (!matchesIssueFilter(n, issueFilter, meta.brokenSources)) return false;
      if (localQuery.trim() && scorePassageMatch(n, localQuery) === null) return false;
      return true;
    });
    return sortPassageNodes(raw, sortKey, sortAsc, meta.brokenSources);
  }, [graphData, issueFilter, localQuery, sortKey, sortAsc, meta.brokenSources]);

  const tagColors = graphData?.tag_colors;

  return (
    <>
      <div className="km-passages-controls">
        <input
          className="km-input-compact"
          placeholder="Filter passages…"
          value={localQuery}
          onChange={(e) => setLocalQuery(e.target.value)}
          spellCheck={false}
        />
        <div className="km-sort-row">
          <select
            className="km-input-compact"
            value={sortKey}
            onChange={(e) => store.setState({ passageSortKey: e.target.value as PassageSortKey })}
            aria-label="Sort passages by"
          >
            <option value="name">Sort: Name</option>
            <option value="file">Sort: File</option>
            <option value="group">Sort: Group</option>
            <option value="tags">Sort: Tags</option>
            <option value="links">Sort: Links</option>
            <option value="issues">Sort: Issues</option>
          </select>
          <button
            className="km-btn km-btn--subtle km-btn--icon"
            title={sortAsc ? 'Ascending' : 'Descending'}
            onClick={() => store.setState({ passageSortAsc: !sortAsc })}
          >
            {sortAsc ? '↑' : '↓'}
          </button>
        </div>
        <div className="km-chip-row">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              className={`km-filter-chip${issueFilter === f.id ? ' km-filter-chip--on' : ''}`}
              onClick={() => store.setState({ passageIssueFilter: f.id })}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="km-drawer__scroll">
        {visiblePassages.length === 0 ? (
          <div className="km-drawer__empty">No passages match this filter.</div>
        ) : (
          visiblePassages.map((n) => {
            const dot = n.color ?? firstTagColor(n.tags, tagColors) ?? categoryColor(n);
            const sub = n.is_placeholder
              ? 'Missing passage (broken link)'
              : [
                  shortFileName(n.file),
                  n.group ? `· ${n.group}` : '',
                  `· ${n.in_degree}→${n.out_degree}`,
                ].filter(Boolean).join(' ');
            return (
              <div
                key={n.id}
                className={`km-passage-row${selectedIds.has(n.id) ? ' km-passage-row--sel' : ''}`}
                onClick={() => {
                  store.setState({
                    canvasCommand: { kind: 'focusNode', name: n.label, pushHistory: true, ts: Date.now() },
                  });
                  if (!n.is_placeholder && n.file) {
                    host.send({ command: 'openPassage', file: n.file, line: n.line, passageName: n.label });
                  }
                }}
              >
                <span className="km-passage-row__dot" style={{ background: dot }} />
                <div className="km-passage-row__body">
                  <div className="km-passage-row__name">{n.label}</div>
                  <div className="km-passage-row__meta">{sub}</div>
                </div>
                {!n.is_placeholder && (
                  <button
                    className="km-passage-row__play"
                    title={`Play from '${n.label}'`}
                    onClick={(e) => {
                      e.stopPropagation();
                      host.send({ command: 'playFromPassage', passage_name: n.label });
                    }}
                  >
                    <IconPlay size={10} />
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>
    </>
  );
}
