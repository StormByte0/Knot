import { useState } from 'react';
import { validateTag } from '../../domain/validation';
import { IconClose } from '../Icons';

export default function TagChipEditor({
  tags,
  allTags,
  tagColors,
  inputRef,
  placeholder = 'Add tag…',
  onAdd,
  onRemove,
  onSetTagColor,
}: {
  tags: readonly string[];
  allTags: readonly string[];
  tagColors?: Readonly<Record<string, string>>;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  placeholder?: string;
  onAdd: (tag: string) => void;
  onRemove: (tag: string) => void;
  onSetTagColor?: (tag: string, color: string) => void;
}) {
  const [draft, setDraft] = useState('');

  const commit = (raw: string) => {
    const trimmed = raw.trim();
    setDraft('');
    if (!trimmed || tags.includes(trimmed)) return;
    if (validateTag(trimmed)) return;
    onAdd(trimmed);
  };

  return (
    <div
      className="inspector__chips"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          e.currentTarget.querySelector('input')?.focus();
        }
      }}
    >
      {tags.map((tag) => {
        const c = tagColors?.[tag];
        return (
          <span className="inspector__chip" key={tag}>
            {onSetTagColor && (
              <label className="inspector__chip-dot" style={{ background: c ?? 'transparent' }} title={`Set color for tag '${tag}'`}>
                <input
                  type="color"
                  style={{ display: 'none' }}
                  value={c && /^#[0-9a-fA-F]{6}$/.test(c) ? c : '#3a7ca5'}
                  onChange={(e) => onSetTagColor(tag, e.target.value)}
                />
              </label>
            )}
            {tag}
            <button
              className="inspector__chip-x"
              title={`Remove tag '${tag}'`}
              onClick={() => onRemove(tag)}
            >
              <IconClose size={10} />
            </button>
          </span>
        );
      })}
      <input
        ref={inputRef}
        className="inspector__chip-input"
        list="inspector-tag-suggestions"
        placeholder={tags.length === 0 ? placeholder : ''}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault();
            commit(draft);
          } else if (e.key === 'Backspace' && !draft && tags.length > 0) {
            e.preventDefault();
            onRemove(tags[tags.length - 1]);
          }
        }}
        onBlur={() => commit(draft)}
        spellCheck={false}
      />
      <datalist id="inspector-tag-suggestions">
        {allTags.filter((t) => !tags.includes(t)).map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>
    </div>
  );
}
