import { useEffect, useRef, useState } from 'react';
import type { DuplicateModalState, StoryMapStore } from '../../state/storyMapStore';
import { selectDerivedMeta } from '../../state/selectors';
import { useStoreSelector } from '../../state/createStore';
import { useHost } from '../../host/hostAdapter';
import { validatePassageName } from '../../domain/validation';

export default function DuplicatePassageModal({
  store,
  request,
}: {
  store: StoryMapStore;
  request: DuplicateModalState;
}) {
  const host = useHost();
  const graphData = useStoreSelector(store, (s) => s.graphData);
  const tweeFiles = useStoreSelector(store, (s) => s.tweeFiles);
  const meta = selectDerivedMeta(graphData);

  const [newName, setNewName] = useState(`${request.sourceName} Copy`);
  const [targetFile, setTargetFile] = useState(request.sourceFile);
  const [openAfter, setOpenAfter] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const close = () => store.setState({ duplicateModal: null });

  const submit = () => {
    const err = validatePassageName(newName, meta.allPassageNameSet);
    if (err) { setError(err); return; }
    host.send({
      command: 'duplicatePassage',
      source_name: request.sourceName,
      new_name: newName,
      target_file: targetFile || undefined,
      position: { x: Math.round(request.x + 40), y: Math.round(request.y + 40) },
      open_after: openAfter,
    });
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
        <div className="modal__title">Duplicate '{request.sourceName}'</div>
        <div className="modal__subtitle">
          Clones the full passage header, tags, metadata, and body text.
        </div>

        <label className="modal__label">New Passage Name</label>
        <input
          ref={inputRef}
          className="modal__input"
          value={newName}
          onChange={(e) => { setNewName(e.target.value); setError(null); }}
          spellCheck={false}
        />

        <label className="modal__label">Target File</label>
        <select
          className="modal__select"
          value={targetFile}
          onChange={(e) => setTargetFile(e.target.value)}
        >
          {tweeFiles.map((f) => (
            <option key={f.uri} value={f.uri}>
              {f.name} ({f.passageCount} passages)
            </option>
          ))}
        </select>

        <label className="modal__check">
          <input type="checkbox" checked={openAfter} onChange={(e) => setOpenAfter(e.target.checked)} />
          Open duplicated passage in editor
        </label>

        {error && <div className="modal__error">{error}</div>}
        <div className="modal__actions">
          <button className="inspector__btn" onClick={close}>Cancel</button>
          <button className="inspector__btn inspector__btn--primary" onClick={submit}>
            Duplicate
          </button>
        </div>
      </div>
    </div>
  );
}
