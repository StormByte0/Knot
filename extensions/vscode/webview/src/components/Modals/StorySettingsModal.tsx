import { useEffect, useState } from 'react';
import type { StoryMapStore } from '../../state/storyMapStore';
import { selectDerivedMeta } from '../../state/selectors';
import { useStoreSelector } from '../../state/createStore';
import { useHost } from '../../host/hostAdapter';
import { IconClose } from '../Icons';

export default function StorySettingsModal({ store }: { store: StoryMapStore }) {
  const host = useHost();
  const graphData = useStoreSelector(store, (s) => s.graphData);
  const profile = useStoreSelector(store, (s) => s.profile);
  const lastIfid = useStoreSelector(store, (s) => s.lastGeneratedIfid);
  const meta = selectDerivedMeta(graphData);

  const currentStart = graphData?.nodes.find((n) => n.is_start)?.label ?? '';

  const [title, setTitle] = useState(profile?.story_name ?? '');
  const [startPassage, setStartPassage] = useState(currentStart);
  const [format, setFormat] = useState(profile?.format ?? 'SugarCube');
  const [formatVersion, setFormatVersion] = useState(profile?.format_version ?? '');
  const [ifid, setIfid] = useState(profile?.ifid ?? '');
  const [tagColors, setTagColors] = useState<Record<string, string>>(
    () => ({ ...(graphData?.tag_colors ?? {}) }),
  );
  const [newTagName, setNewTagName] = useState('');

  useEffect(() => {
    if (lastIfid?.ifid) setIfid(lastIfid.ifid);
  }, [lastIfid]);

  const close = () => store.setState({ storySettingsOpen: false });

  const submit = () => {
    host.send({
      command: 'updateStorySettings',
      story_title: title.trim() || undefined,
      start_passage: startPassage.trim() || undefined,
      format: format.trim() || undefined,
      format_version: formatVersion.trim() || undefined,
      ifid: ifid.trim() || undefined,
      tag_colors: tagColors,
    });
    close();
  };

  const allKnownTags = [...new Set([...meta.allTags, ...Object.keys(tagColors)])].sort();

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div
        className="modal modal--wide"
        onKeyDown={(e) => {
          if (e.key === 'Escape') close();
        }}
      >
        <div className="modal__title">Story Settings (StoryTitle &amp; StoryData)</div>
        <div className="modal__subtitle">
          Edits Twine 2 standard StoryTitle and StoryData JSON directly. Changes are Tweego-compatible.
        </div>

        <label className="modal__label">Story Title</label>
        <input
          className="modal__input"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Untitled Story"
        />

        <div className="modal__grid-2">
          <div>
            <label className="modal__label">Start Passage</label>
            <select
              className="modal__select"
              value={startPassage}
              onChange={(e) => setStartPassage(e.target.value)}
            >
              {meta.allPassageNames.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="modal__label">Story Format</label>
            <div className="modal__row">
              <select
                className="modal__select"
                value={format}
                onChange={(e) => setFormat(e.target.value)}
              >
                <option value="SugarCube">SugarCube</option>
                <option value="Harlowe">Harlowe</option>
                <option value="Chapbook">Chapbook</option>
                <option value="Snowman">Snowman</option>
              </select>
              <input
                className="modal__input"
                style={{ width: 92 }}
                value={formatVersion}
                onChange={(e) => setFormatVersion(e.target.value)}
                placeholder="2.37.3"
                title="Pinned format-version"
              />
            </div>
          </div>
        </div>

        <label className="modal__label">IFID</label>
        <div className="modal__row">
          <input
            className="modal__input"
            value={ifid}
            onChange={(e) => setIfid(e.target.value)}
            placeholder="XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX"
            spellCheck={false}
          />
          <button
            className="inspector__btn"
            style={{ flexShrink: 0 }}
            onClick={() => host.send({ command: 'generateIfid' })}
          >
            Generate
          </button>
          <button
            className="inspector__btn"
            style={{ flexShrink: 0 }}
            onClick={() => host.send({ command: 'configureStoryFormats' })}
          >
            Formats…
          </button>
        </div>

        <label className="modal__label">Twine Tag Colors (StoryData tag-colors)</label>
        <div className="modal__tag-colors">
          {allKnownTags.length === 0 ? (
            <div className="modal__hint">No tags yet. Add one below to assign a default color.</div>
          ) : (
            allKnownTags.map((tag) => {
              const color = tagColors[tag];
              return (
                <div className="modal__tag-color-row" key={tag}>
                  <span>{tag}</span>
                  <div className="modal__row">
                    <input
                      type="color"
                      className="inspector__color-custom"
                      value={color && /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#3a7ca5'}
                      onChange={(e) => setTagColors({ ...tagColors, [tag]: e.target.value })}
                    />
                    {color && (
                      <button
                        className="km-btn km-btn--icon"
                        title={`Clear color for '${tag}'`}
                        onClick={() => {
                          const next = { ...tagColors };
                          delete next[tag];
                          setTagColors(next);
                        }}
                      >
                        <IconClose size={10} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
        <div className="modal__row">
          <input
            className="modal__input"
            placeholder="Add tag color rule…"
            value={newTagName}
            onChange={(e) => setNewTagName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && newTagName.trim()) {
                const t = newTagName.trim();
                if (!/\s|[[\]{}]/.test(t)) {
                  setTagColors({ ...tagColors, [t]: tagColors[t] ?? '#3a7ca5' });
                  setNewTagName('');
                }
              }
            }}
          />
          <button
            className="inspector__btn"
            style={{ flexShrink: 0 }}
            onClick={() => {
              const t = newTagName.trim();
              if (t && !/\s|[[\]{}]/.test(t)) {
                setTagColors({ ...tagColors, [t]: tagColors[t] ?? '#3a7ca5' });
                setNewTagName('');
              }
            }}
          >
            Add
          </button>
        </div>

        {profile && (
          <div className="modal__hint">
            Workspace: {profile.document_count} files · {profile.passage_count} passages ·{' '}
            {profile.total_word_count.toLocaleString()} words · {profile.total_links} links ·{' '}
            {profile.variable_count} variables
          </div>
        )}

        <div className="modal__actions">
          <button className="inspector__btn" onClick={close}>Cancel</button>
          <button className="inspector__btn inspector__btn--primary" onClick={submit}>
            Save Story Settings
          </button>
        </div>
      </div>
    </div>
  );
}
