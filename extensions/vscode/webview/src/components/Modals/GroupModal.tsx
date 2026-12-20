import { useEffect, useRef, useState } from 'react';
import type { GroupModalState, StoryMapStore } from '../../state/storyMapStore';
import { selectDerivedMeta } from '../../state/selectors';
import { useStoreSelector } from '../../state/createStore';
import { useHost } from '../../host/hostAdapter';
import { validateGroupName } from '../../domain/validation';

export default function GroupModal({
  store,
  request,
}: {
  store: StoryMapStore;
  request: GroupModalState;
}) {
  const host = useHost();
  const graphData = useStoreSelector(store, (s) => s.graphData);
  const meta = selectDerivedMeta(graphData);
  const [name, setName] = useState(request.prefill ?? request.oldName ?? '');
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const close = () => store.setState({ groupModal: null });

  const submit = () => {
    const err = validateGroupName(name);
    if (err) { setError(err); return; }
    host.send({
      command: 'bulkUpdateMetadata',
      passage_names: request.members,
      group: name.trim(),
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
        <div className="modal__title">
          {request.mode === 'rename'
            ? `Rename group '${request.oldName}'`
            : `Group ${request.members.length} passages`}
        </div>
        <div className="modal__subtitle">
          Updates header metadata across all {request.members.length} member passages in one atomic edit.
        </div>
        <input
          ref={inputRef}
          className="modal__input"
          list="group-modal-suggestions"
          value={name}
          onChange={(e) => { setName(e.target.value); setError(null); }}
          placeholder="Group name"
          spellCheck={false}
        />
        <datalist id="group-modal-suggestions">
          {meta.allGroups.map((g) => <option key={g} value={g} />)}
        </datalist>
        {error && <div className="modal__error">{error}</div>}
        <div className="modal__actions">
          <button className="inspector__btn" onClick={close}>Cancel</button>
          <button className="inspector__btn inspector__btn--primary" onClick={submit}>
            {request.mode === 'rename' ? 'Rename group' : 'Create group'}
          </button>
        </div>
      </div>
    </div>
  );
}
