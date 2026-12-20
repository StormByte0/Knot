import { useEffect, useRef, useState } from 'react';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import type { PassageCardData } from '../../protocol/graphTypes';
import { useHost } from '../../host/hostAdapter';
import { IconFlag, IconLink, IconPlus, IconWarn } from '../Icons';

export default function PassageNode({ data }: NodeProps<Node<PassageCardData>>) {
  const host = useHost();
  const d = data;
  const detailed = d.detailMode === 'detailed' && !d.is_placeholder;
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (renaming) {
      setDraft(d.label);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    }
  }, [renaming, d.label]);

  const commitRename = () => {
    const trimmed = draft.trim();
    setRenaming(false);
    if (!trimmed || trimmed === d.label) return;
    host.send({ command: 'renamePassage', name: d.label, new_name: trimmed });
  };

  const cls = [
    'pn',
    detailed ? 'pn--detailed' : 'pn--compact',
    d.is_start && 'pn--start',
    d.is_entry && 'pn--entry',
    d.is_unreachable && 'pn--unreachable',
    d.is_placeholder && 'pn--ghost',
    d.dimmed && 'pn--dimmed',
    d.highlighted && 'pn--highlighted',
    d.focused && 'pn--focused',
  ].filter(Boolean).join(' ');

  const style: React.CSSProperties = { '--node-color': d.color } as React.CSSProperties;
  if (d.size_w != null) {
    style.width = `${d.size_w}px`;
    style.minWidth = `${d.size_w}px`;
  }
  if (d.size_h != null) {
    style.height = `${d.size_h}px`;
    style.minHeight = `${d.size_h}px`;
  }

  const labelEl = renaming ? (
    <input
      ref={inputRef}
      className="pn__rename-input"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); commitRename(); }
        if (e.key === 'Escape') { e.preventDefault(); setRenaming(false); }
      }}
      onBlur={commitRename}
      onMouseDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      spellCheck={false}
    />
  ) : (
    <span
      className="pn__label"
      title={d.is_placeholder ? `${d.label} — click to create` : `${d.label} (double-click to rename)`}
      onDoubleClick={(e) => {
        if (d.is_placeholder) return;
        e.stopPropagation();
        setRenaming(true);
      }}
    >
      {d.label}
    </span>
  );

  const badges = (
    <span className="pn__badges">
      {d.is_start && <span className="pn__badge pn__badge--start" title="Start passage"><IconFlag size={9} /></span>}
      {d.is_entry && <span className="pn__badge pn__badge--entry" title={`Manual link from '${d.manual_link_source ?? '?'}'`}><IconLink size={9} /></span>}
      {d.has_broken_out && <span className="pn__badge pn__badge--broken" title="Contains broken link">!</span>}
      {d.is_dead_end && <span className="pn__badge pn__badge--dead-end" title="Dead end (0 outgoing links)"><IconWarn size={9} /></span>}
      {d.is_placeholder && <span className="pn__badge pn__badge--ghost" title="Missing passage"><IconPlus size={9} /></span>}
      {d.varRole === 'write' && <span className="pn__badge pn__badge--var-w" title="Writes variable">W</span>}
      {d.varRole === 'read' && <span className="pn__badge pn__badge--var-r" title="Reads variable">R</span>}
      {d.varRole === 'both' && <span className="pn__badge pn__badge--var-b" title="Reads & writes variable">RW</span>}
      {!detailed && d.tags.length > 0 && (
        <span className="pn__badge pn__badge--tags" title={d.tags.join(', ')}>
          {d.tags.length}
        </span>
      )}
    </span>
  );

  return (
    <div className={cls} style={style}>
      <Handle type="target" position={Position.Top} className="pn__handle" />
      {detailed ? (
        <>
          <div className="pn__head">{labelEl}{badges}</div>
          <div className="pn__excerpt">{d.excerpt || 'Empty passage'}</div>
          {d.tags.length > 0 && (
            <div className="pn__tag-row">
              {d.tags.slice(0, 3).map((t) => (
                <span key={t} className="pn__tag-pill">{t}</span>
              ))}
              {d.tags.length > 3 && <span className="pn__tag-pill">+{d.tags.length - 3}</span>}
            </div>
          )}
          <div className="pn__foot">
            <span>{d.fileShort}</span>
            <span>{d.in_degree}→{d.out_degree} · {d.var_writes.length + d.var_reads.length}v</span>
          </div>
        </>
      ) : (
        <>
          {labelEl}
          {badges}
        </>
      )}
      <Handle type="source" position={Position.Bottom} className="pn__handle" />
    </div>
  );
}
