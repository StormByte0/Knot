import { useState } from 'react';
import type { MoveModalEntry, StoryMapStore } from '../../state/storyMapStore';
import { useStoreSelector } from '../../state/createStore';
import { useHost } from '../../host/hostAdapter';
import { validateRelativeTweePath } from '../../domain/validation';

export default function MovePassagesModal({
  store,
  passages,
}: {
  store: StoryMapStore;
  passages: MoveModalEntry[];
}) {
  const host = useHost();
  const tweeFiles = useStoreSelector(store, (s) => s.tweeFiles);
  const sourceDir = useStoreSelector(store, (s) => s.sourceDir);
  const single = passages.length === 1;

  const candidates = tweeFiles.filter((f) => !single || f.uri !== passages[0].file);
  const [target, setTarget] = useState(
    candidates.sort((a, b) => b.passageCount - a.passageCount)[0]?.uri ?? '__new__',
  );
  const [newFile, setNewFile] = useState('');
  const [error, setError] = useState<string | null>(null);

  const close = () => store.setState({ moveModal: null });

  const submit = () => {
    const names = passages.map((p) => p.name);
    if (target === '__new__') {
      const err = validateRelativeTweePath(newFile);
      if (err) { setError(err); return; }
      host.send({
        command: 'movePassages',
        passage_names: names,
        new_file: newFile.trim().replace(/\\/g, '/'),
      });
    } else {
      if (!target) { setError('Pick a target file'); return; }
      host.send({
        command: 'movePassages',
        passage_names: names,
        target_file: target,
      });
    }
    close();
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div
        className="modal"
        onKeyDown={(e) => {
          if (e.key === 'Escape') close();
          if (e.key === 'Enter') { e.preventDefault(); submit(); }
        }}
      >
        <div className="modal__title">
          {single ? `Move '${passages[0].name}'` : `Move ${passages.length} passages`}
        </div>
        <div className="modal__subtitle">
          Relocates full passage blocks atomically. Links, tags, groups, and canvas positions remain untouched.
        </div>

        <label className="modal__label">Target file</label>
        <select
          className="modal__select"
          value={target}
          onChange={(e) => { setTarget(e.target.value); setError(null); }}
        >
          {tweeFiles.map((f) => (
            <option
              key={f.uri}
              value={f.uri}
              disabled={single && f.uri === passages[0].file}
            >
              {f.name} ({f.passageCount} passages)
              {single && f.uri === passages[0].file ? ' — current' : ''}
            </option>
          ))}
          <option value="__new__">+ Extract to new .twee file…</option>
        </select>

        {target === '__new__' && (
          <>
            <label className="modal__label">
              New file path (relative to {sourceDir || 'workspace root'})
            </label>
            <input
              className="modal__input"
              value={newFile}
              onChange={(e) => { setNewFile(e.target.value); setError(null); }}
              placeholder={sourceDir ? `${sourceDir}/extracted.twee` : 'extracted.twee'}
              spellCheck={false}
              autoFocus
            />
          </>
        )}

        {error && <div className="modal__error">{error}</div>}
        <div className="modal__actions">
          <button className="inspector__btn" onClick={close}>Cancel</button>
          <button className="inspector__btn inspector__btn--primary" onClick={submit}>
            {target === '__new__' ? 'Extract to new file' : 'Move passages'}
          </button>
        </div>
      </div>
    </div>
  );
}
