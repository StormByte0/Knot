import { useEffect, useRef, useState } from 'react';
import type { WorkspaceFileInfo } from '../types';

/** One passage queued for a file move (name + the file it lives in now). */
export interface MovePassageEntry {
  name: string;
  file: string;
}

interface MovePassageModalProps {
  /** Passages to move (1 for the single-node menu, N for multi-select). */
  passages: MovePassageEntry[];
  /** Every .twee/.tw file in the workspace (the target picker). */
  tweeFiles: WorkspaceFileInfo[];
  onCancel: () => void;
  onMove: (targetUri: string) => void;
}

export default function MovePassageModal({
  passages,
  tweeFiles,
  onCancel,
  onMove,
}: MovePassageModalProps) {
  const single = passages.length === 1;

  // Display name of the (primary) source file: the navigator's
  // workspace-relative name when known, else the URI tail.
  const fromName = (() => {
    const uri = passages[0]?.file ?? '';
    const info = tweeFiles.find(f => f.uri === uri);
    if (info) return info.name;
    return uri.split('/').pop() || uri;
  })();

  // Default target: the twee file with the most passages that isn't the
  // (primary) source — StoryData's file is deliberately NOT preferred
  // here, since moving bulk content into the metadata file is rarely
  // what an author wants.
  const defaultTarget = (() => {
    const candidates = tweeFiles.filter(f => !single || f.uri !== passages[0]?.file);
    if (candidates.length === 0) return undefined;
    return [...candidates].sort((a, b) => b.passageCount - a.passageCount)[0].uri;
  })();

  const [target, setTarget] = useState<string>(defaultTarget ?? tweeFiles[0]?.uri ?? '');
  const [error, setError] = useState<string | null>(null);
  const selectRef = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    selectRef.current?.focus();
  }, []);

  const submit = () => {
    if (!target) {
      setError('Pick a target file');
      return;
    }
    onMove(target);
  };

  return (
    <div
      className="modal-backdrop"
      onMouseDown={e => { if (e.target === e.currentTarget) onCancel(); }}
    >
      <div
        className="modal modal--compact"
        onKeyDown={e => {
          if (e.key === 'Escape') onCancel();
          if (e.key === 'Enter') { e.preventDefault(); submit(); }
        }}
      >
        <div className="modal__title">
          {single ? 'Move passage to file' : `Move ${passages.length} passages to file`}
        </div>
        <div className="modal__subtitle">
          {single
            ? `From ${fromName} — the passage keeps its links, tags and canvas position.`
            : `Every selected passage moves to one file. Links, tags and canvas positions stay untouched.`}
        </div>

        <label className="modal__label">Target file</label>
        {tweeFiles.length === 0 ? (
          <div className="modal__error">No .twee files in the workspace to move to.</div>
        ) : (
          <select
            ref={selectRef}
            className="modal__input modal__select"
            value={target}
            onChange={e => { setTarget(e.target.value); setError(null); }}
          >
            {tweeFiles.map(f => (
              <option
                key={f.uri}
                value={f.uri}
                disabled={single && f.uri === passages[0]?.file}
              >
                {f.name} ({f.passageCount} passages)
                {single && f.uri === passages[0]?.file ? ' — current' : ''}
              </option>
            ))}
          </select>
        )}

        <div className="modal__hint">
          Only the passage's file changes — no links are rewritten, nothing is
          renamed. Save the layout (context menu → Save layout) afterwards if
          you want the move persisted together with fresh positions.
        </div>

        {error && <div className="modal__error">{error}</div>}

        <div className="modal__actions">
          <button className="inspector__btn" onClick={onCancel}>Cancel</button>
          <button
            className="inspector__btn inspector__btn--primary"
            disabled={!target}
            onClick={submit}
          >
            {single ? 'Move passage' : `Move ${passages.length} passages`}
          </button>
        </div>
      </div>
    </div>
  );
}
