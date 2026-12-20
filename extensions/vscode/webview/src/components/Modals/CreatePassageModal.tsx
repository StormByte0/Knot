import { useEffect, useRef, useState } from 'react';
import type { CreateModalState, StoryMapStore } from '../../state/storyMapStore';
import { selectDefaultTargetFile, selectDerivedMeta } from '../../state/selectors';
import { useStoreSelector } from '../../state/createStore';
import { useHost } from '../../host/hostAdapter';
import { validatePassageName, validateRelativeTweePath, validateTag } from '../../domain/validation';
import { IconClose } from '../Icons';

export default function CreatePassageModal({
  store,
  request,
}: {
  store: StoryMapStore;
  request: CreateModalState;
}) {
  const host = useHost();
  const graphData = useStoreSelector(store, (s) => s.graphData);
  const tweeFiles = useStoreSelector(store, (s) => s.tweeFiles);
  const sourceDir = useStoreSelector(store, (s) => s.sourceDir);
  const meta = selectDerivedMeta(graphData);
  const defaultFile = selectDefaultTargetFile(graphData, tweeFiles);

  const [name, setName] = useState(request.prefillName ?? '');
  const [tags, setTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState('');
  const [group, setGroup] = useState('');
  const [target, setTarget] = useState(defaultFile ?? tweeFiles[0]?.uri ?? '__new__');
  const [newFile, setNewFile] = useState('');
  const [linkFrom, setLinkFrom] = useState(request.linkFrom ?? '');
  const [error, setError] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    nameRef.current?.focus();
    if (request.prefillName) nameRef.current?.select();
  }, [request.prefillName]);

  const close = () => store.setState({ createModal: null });

  const addTag = (raw: string) => {
    const trimmed = raw.trim();
    setTagDraft('');
    if (!trimmed || tags.includes(trimmed)) return;
    if (validateTag(trimmed)) return;
    setTags([...tags, trimmed]);
  };

  const submit = () => {
    const nameErr = validatePassageName(name, meta.allPassageNameSet);
    if (nameErr) { setError(nameErr); return; }

    if (target === '__new__') {
      const fileErr = validateRelativeTweePath(newFile);
      if (fileErr) { setError(fileErr); return; }
      host.send({
        command: 'createPassage',
        name,
        tags,
        position: { x: Math.round(request.x), y: Math.round(request.y) },
        new_file: newFile.trim().replace(/\\/g, '/'),
        group: group.trim() || undefined,
        link_from: linkFrom.trim() || undefined,
      });
    } else {
      host.send({
        command: 'createPassage',
        name,
        tags,
        position: { x: Math.round(request.x), y: Math.round(request.y) },
        target_file: target,
        group: group.trim() || undefined,
        link_from: linkFrom.trim() || undefined,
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
          if (e.key === 'Enter' && (e.target as HTMLElement).dataset.noSubmit !== '1') {
            e.preventDefault();
            submit();
          }
        }}
      >
        <div className="modal__title">New passage</div>
        <div className="modal__subtitle">
          Placed at ({Math.round(request.x)}, {Math.round(request.y)})
          {request.linkFrom ? ` · linked from '${request.linkFrom}'` : ''}
        </div>

        <label className="modal__label">Passage Name</label>
        <input
          ref={nameRef}
          className="modal__input"
          value={name}
          onChange={(e) => { setName(e.target.value); setError(null); }}
          placeholder="e.g. Tavern Entrance"
          spellCheck={false}
        />

        <label className="modal__label">Tags</label>
        <div className="inspector__chips">
          {tags.map((t) => (
            <span className="inspector__chip" key={t}>
              {t}
              <button className="inspector__chip-x" onClick={() => setTags(tags.filter((x) => x !== t))}>
                <IconClose size={10} />
              </button>
            </span>
          ))}
          <input
            className="inspector__chip-input"
            data-no-submit="1"
            list="create-tag-suggestions"
            value={tagDraft}
            placeholder={tags.length === 0 ? 'Add tag (Enter)…' : ''}
            onChange={(e) => setTagDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTag(tagDraft); }
              else if (e.key === 'Backspace' && !tagDraft && tags.length > 0) setTags(tags.slice(0, -1));
            }}
            onBlur={() => addTag(tagDraft)}
          />
          <datalist id="create-tag-suggestions">
            {meta.allTags.map((t) => <option key={t} value={t} />)}
          </datalist>
        </div>

        <div className="modal__grid-2">
          <div>
            <label className="modal__label">Group (optional)</label>
            <input
              className="modal__input"
              list="create-group-suggestions"
              value={group}
              onChange={(e) => setGroup(e.target.value)}
              placeholder="Act 1"
            />
            <datalist id="create-group-suggestions">
              {meta.allGroups.map((g) => <option key={g} value={g} />)}
            </datalist>
          </div>
          <div>
            <label className="modal__label">Link from (optional)</label>
            <input
              className="modal__input"
              list="create-passage-suggestions"
              value={linkFrom}
              onChange={(e) => setLinkFrom(e.target.value)}
              placeholder="Appends [[name]]"
            />
            <datalist id="create-passage-suggestions">
              {meta.allPassageNames.map((p) => <option key={p} value={p} />)}
            </datalist>
          </div>
        </div>

        <label className="modal__label">Target Source File</label>
        <select
          className="modal__select"
          value={target}
          onChange={(e) => { setTarget(e.target.value); setError(null); }}
        >
          {tweeFiles.map((f) => (
            <option key={f.uri} value={f.uri}>
              {f.name} ({f.passageCount} passages)
            </option>
          ))}
          <option value="__new__">+ Create new .twee file…</option>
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
              placeholder={sourceDir ? `${sourceDir}/chapter1.twee` : 'chapter1.twee'}
              spellCheck={false}
            />
          </>
        )}

        {error && <div className="modal__error">{error}</div>}
        <div className="modal__actions">
          <button className="inspector__btn" onClick={close}>Cancel</button>
          <button className="inspector__btn inspector__btn--primary" onClick={submit}>
            Create passage
          </button>
        </div>
      </div>
    </div>
  );
}
