import { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { Node, NodeProps } from '@xyflow/react';
import type { GroupBoxData } from '../../protocol/graphTypes';

export interface GroupActions {
  beginGroupDrag(groupId: string): void;
  dragGroupBy(groupId: string, dx: number, dy: number): void;
  endGroupDrag(groupId: string): void;
  commitGroupRename(groupId: string, newName: string): void;
}

export const GroupActionsContext = createContext<GroupActions | null>(null);

export default function GroupNode({ id, data }: NodeProps<Node<GroupBoxData>>) {
  const actions = useContext(GroupActionsContext);
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const readOnly = !!data.readOnly;

  useEffect(() => {
    if (renaming) {
      setDraft(data.label);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [renaming, data.label]);

  const commit = () => {
    const trimmed = draft.trim();
    setRenaming(false);
    if (!trimmed || trimmed === data.label) return;
    actions?.commitGroupRename(id, trimmed);
  };

  return (
    <div
      className={`gn${readOnly ? ' gn--zone' : ''}`}
      style={data.color ? { borderColor: data.color } : undefined}
    >
      <div
        className="gn__label"
        onPointerDown={(e) => {
          if (readOnly || renaming) return;
          e.stopPropagation();
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          actions?.beginGroupDrag(id);
        }}
        onPointerMove={(e) => {
          if (readOnly || renaming || e.buttons === 0) return;
          actions?.dragGroupBy(id, e.movementX, e.movementY);
        }}
        onPointerUp={(e) => {
          if (readOnly) return;
          try { (e.target as HTMLElement).releasePointerCapture(e.pointerId); } catch { /* ignore */ }
          actions?.endGroupDrag(id);
        }}
        onDoubleClick={(e) => {
          if (readOnly) return;
          e.stopPropagation();
          setRenaming(true);
        }}
        title={readOnly ? data.label : 'Drag to move group · double-click to rename · right-click for actions'}
      >
        {renaming ? (
          <input
            ref={inputRef}
            className="gn__rename-input"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') { e.preventDefault(); commit(); }
              if (e.key === 'Escape') { e.preventDefault(); setRenaming(false); }
            }}
            onBlur={commit}
            onMouseDown={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            spellCheck={false}
          />
        ) : (
          data.label
        )}
        {!readOnly && <span className="gn__count">{data.memberIds.length}</span>}
      </div>
    </div>
  );
}
