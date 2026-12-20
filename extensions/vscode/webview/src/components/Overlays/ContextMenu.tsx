import { IconCheck } from '../Icons';

export interface ContextMenuState {
  x: number;
  y: number;
  kind: 'node' | 'pane' | 'group' | 'ghost';
  nodeId?: string;
  graphX?: number;
  graphY?: number;
  isStart?: boolean;
  selectionCount?: number;
  memberCount?: number;
  ghostName?: string;
  minimapOn?: boolean;
  legendOn?: boolean;
  snapOn?: boolean;
  focusActive?: boolean;
}

export interface ContextMenuActions {
  onOpen(nodeId: string): void;
  onPlayFrom(nodeId: string): void;
  onRename(nodeId: string): void;
  onDuplicate(nodeId: string): void;
  onNewLinkedFrom(nodeId: string): void;
  onMoveToFile(nodeId: string): void;
  onSetStart(nodeId: string): void;
  onManualLink(): void;
  onFocusReachable(nodeId: string): void;
  onEditTags(): void;
  onEditColor(): void;
  onEditGroup(): void;
  onGroupSelected(): void;
  onArrangeSelection(dir: 'LR' | 'TB'): void;
  onArrangeStory(dir: 'LR' | 'TB'): void;
  onSelectGroupMembers(groupId: string): void;
  onArrangeGroup(groupId: string): void;
  onMoveGroupToFile(groupId: string): void;
  onRenameGroup(groupId: string): void;
  onDissolveGroup(groupId: string): void;
  onDelete(): void;
  onExitFocus(): void;
  onNewPassageHere(x: number, y: number): void;
  onNewPassageAtCenter(): void;
  onCreateGhost(nodeId: string): void;
  onFitView(): void;
  onSelectAll(): void;
  onClearSelection(): void;
  onFind(): void;
  onSaveLayout(): void;
  onRefresh(): void;
  onToggleMiniMap(): void;
  onToggleLegend(): void;
  onToggleSnap(): void;
}

export default function ContextMenu({
  menu,
  actions,
  onClose,
}: {
  menu: ContextMenuState;
  actions: ContextMenuActions;
  onClose: () => void;
}) {
  const item = (
    label: string,
    handler: () => void,
    opts?: { danger?: boolean; hint?: string; disabled?: boolean; checked?: boolean },
  ) => (
    <button
      key={label}
      className={`ctx-item${opts?.danger ? ' ctx-item--danger' : ''}`}
      disabled={opts?.disabled}
      onClick={() => { handler(); onClose(); }}
    >
      <span className="ctx-item__label">
        {opts?.checked !== undefined && (
          <span className="ctx-item__check">{opts.checked ? <IconCheck size={11} /> : null}</span>
        )}
        <span>{label}</span>
      </span>
      {opts?.hint && <span className="ctx-item__hint">{opts.hint}</span>}
    </button>
  );

  const sep = (k: string) => <div key={k} className="ctx-sep" />;
  const head = (text: string, k: string) => <div key={k} className="ctx-label">{text}</div>;
  const multi = (menu.selectionCount ?? 1) > 1;

  return (
    <div
      className="ctx-menu"
      style={{
        left: Math.min(menu.x, Math.max(8, window.innerWidth - 240)),
        top: Math.min(menu.y, Math.max(8, window.innerHeight - 360)),
      }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {menu.kind === 'node' ? (
        multi ? (
          <>
            {head(`${menu.selectionCount} passages selected`, 'mh')}
            {item('Open primary', () => actions.onOpen(menu.nodeId!), { hint: 'Enter' })}
            {sep('ms1')}
            {head('Organize & Bulk Edit', 'mb')}
            {item('Add / remove tags…', () => actions.onEditTags())}
            {item('Set color…', () => actions.onEditColor())}
            {item(`Group selected (${menu.selectionCount})…`, () => actions.onGroupSelected(), { hint: 'G' })}
            {item(`Move ${menu.selectionCount} to file…`, () => actions.onMoveToFile(menu.nodeId!))}
            {item('Arrange selection (LR)', () => actions.onArrangeSelection('LR'))}
            {item('Arrange selection (TB)', () => actions.onArrangeSelection('TB'))}
            {sep('ms2')}
            {item(`Delete ${menu.selectionCount} passages`, () => actions.onDelete(), { hint: 'Del', danger: true })}
          </>
        ) : (
          <>
            {item('Open in editor', () => actions.onOpen(menu.nodeId!), { hint: 'Enter' })}
            {item('Play from here', () => actions.onPlayFrom(menu.nodeId!))}
            {sep('ns1')}
            {item('New linked passage…', () => actions.onNewLinkedFrom(menu.nodeId!))}
            {item('Duplicate passage…', () => actions.onDuplicate(menu.nodeId!), { hint: 'Ctrl+D' })}
            {item('Rename…', () => actions.onRename(menu.nodeId!), { hint: 'F2' })}
            {item('Move to file…', () => actions.onMoveToFile(menu.nodeId!))}
            {sep('ns2')}
            {item('Set as start passage', () => actions.onSetStart(menu.nodeId!), { disabled: menu.isStart })}
            {item('Manual link (reachable)…', () => actions.onManualLink())}
            {item('Focus local graph', () => actions.onFocusReachable(menu.nodeId!))}
            {item('Tags & color…', () => actions.onEditTags())}
            {sep('ns3')}
            {item('Delete passage', () => actions.onDelete(), { hint: 'Del', danger: true })}
          </>
        )
      ) : menu.kind === 'group' ? (
        <>
          {head(`Group "${menu.nodeId}" · ${menu.memberCount ?? 0}`, 'gh')}
          {item('Select members', () => actions.onSelectGroupMembers(menu.nodeId!))}
          {item('Arrange group (LR)', () => actions.onArrangeGroup(menu.nodeId!))}
          {item('Move group to file…', () => actions.onMoveGroupToFile(menu.nodeId!))}
          {sep('gs1')}
          {item('Rename group…', () => actions.onRenameGroup(menu.nodeId!), { hint: '2×click' })}
          {item('Dissolve group', () => actions.onDissolveGroup(menu.nodeId!), { danger: true })}
        </>
      ) : menu.kind === 'ghost' ? (
        <>
          {head('Missing passage', 'ghh')}
          {item(`Create "${menu.ghostName}" here`, () => actions.onCreateGhost(menu.nodeId!), { hint: 'Click' })}
        </>
      ) : (
        <>
          {head('Create', 'pc')}
          {item('New passage here', () => actions.onNewPassageHere(menu.graphX ?? 0, menu.graphY ?? 0), { hint: '2×click' })}
          {item('New passage at center', () => actions.onNewPassageAtCenter())}
          {item('Find passages…', () => actions.onFind(), { hint: '/' })}
          {sep('ps1')}
          {head('View', 'pv')}
          {menu.focusActive && item('Exit focus view', () => actions.onExitFocus(), { hint: 'Esc' })}
          {item('Zoom to fit', () => actions.onFitView(), { hint: 'F' })}
          {item('Select all passages', () => actions.onSelectAll(), { hint: 'Ctrl+A' })}
          {item('Clear selection', () => actions.onClearSelection(), {
            hint: 'Esc',
            disabled: (menu.selectionCount ?? 0) === 0,
          })}
          {sep('ps2')}
          {head('Layout', 'pl')}
          {item('Auto-arrange (LR)', () => actions.onArrangeStory('LR'))}
          {item('Auto-arrange (TB)', () => actions.onArrangeStory('TB'))}
          {item('Snap to grid', () => actions.onToggleSnap(), { checked: !!menu.snapOn })}
          {item('Save layout', () => actions.onSaveLayout())}
          {item('Refresh graph', () => actions.onRefresh())}
          {sep('ps3')}
          {item('Minimap', () => actions.onToggleMiniMap(), { checked: !!menu.minimapOn })}
          {item('Legend', () => actions.onToggleLegend(), { checked: !!menu.legendOn })}
        </>
      )}
    </div>
  );
}
