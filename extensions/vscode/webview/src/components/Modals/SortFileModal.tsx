import { useState } from 'react';
import type { FileSortMode } from '../../protocol/workspaceTypes';
import type { SortFileModalState, StoryMapStore } from '../../state/storyMapStore';
import { useHost } from '../../host/hostAdapter';

export default function SortFileModal({
  store,
  request,
}: {
  store: StoryMapStore;
  request: SortFileModalState;
}) {
  const host = useHost();
  const [mode, setMode] = useState<FileSortMode>('alpha');
  const [pinSpecial, setPinSpecial] = useState(true);

  const close = () => store.setState({ sortFileModal: null });
  const submit = () => {
    host.send({
      command: 'sortFilePassages',
      file_uri: request.file.uri,
      mode,
      pin_special: pinSpecial,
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
        <div className="modal__title">Sort passages in {request.file.name}</div>
        <div className="modal__subtitle">
          Physically reorders the {request.file.passageCount} passage blocks inside this .twee file while preserving all body text, comments, and line endings.
        </div>

        <label className="modal__label">Sort Order</label>
        <select
          className="modal__select"
          value={mode}
          onChange={(e) => setMode(e.target.value as FileSortMode)}
        >
          <option value="alpha">Alphabetical (A → Z)</option>
          <option value="position">Canvas Position (top → bottom, left → right)</option>
          <option value="group">Group Name (then A → Z)</option>
        </select>

        <label className="modal__check">
          <input
            type="checkbox"
            checked={pinSpecial}
            onChange={(e) => setPinSpecial(e.target.checked)}
          />
          Keep StoryTitle, StoryData, and special passages pinned at top
        </label>

        <div className="modal__actions">
          <button className="inspector__btn" onClick={close}>Cancel</button>
          <button className="inspector__btn inspector__btn--primary" onClick={submit}>
            Sort file
          </button>
        </div>
      </div>
    </div>
  );
}
