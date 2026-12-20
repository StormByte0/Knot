import type {
  EdgeKind,
  KnotGraphResponse,
  NodeCategory,
  PassageCardData,
} from '../protocol/graphTypes';
import type {
  AlignAxis,
  CardDetailMode,
  ColorLens,
  DistributeAxis,
  FocusDirection,
  GridPackGroupBy,
  PassageIssueFilter,
  PassageSortKey,
  ProjectProfileSummary,
  WorkspaceFileInfo,
} from '../protocol/workspaceTypes';
import type { StoryMapHost } from '../host/hostAdapter';
import { createStore } from './createStore';

export interface SelectedPassage {
  id: string;
  data: PassageCardData;
}

export interface FocusModeState {
  root: string;
  depth: number;
  direction: FocusDirection;
}

export interface CreateModalState {
  x: number;
  y: number;
  prefillName?: string;
  linkFrom?: string;
}

export interface MoveModalEntry {
  name: string;
  file: string;
}

export interface GroupModalState {
  mode: 'create' | 'rename';
  members: string[];
  prefill?: string;
  oldName?: string;
}

export interface DuplicateModalState {
  sourceName: string;
  sourceFile: string;
  x: number;
  y: number;
}

export interface SortFileModalState {
  file: WorkspaceFileInfo;
}

export interface StoryMapState {
  graphData: KnotGraphResponse | null;
  tweeFiles: WorkspaceFileInfo[];
  jsFiles: WorkspaceFileInfo[];
  cssFiles: WorkspaceFileInfo[];
  sourceDir: string;
  profile: ProjectProfileSummary | null;
  watchActive: boolean;
  lastGeneratedIfid: { ifid: string; ts: number } | null;

  // Selection
  selectedNodes: SelectedPassage[];
  inspectorFocus: {
    field: 'rename' | 'reachable' | 'delete' | 'tags' | 'color' | 'group';
    ts: number;
  } | null;

  // Filters & lenses
  searchQuery: string;
  selectedTags: ReadonlySet<string>;
  activeFileFilter: string | null;
  activeVariable: string | null;
  hiddenEdgeKinds: ReadonlySet<EdgeKind>;
  hiddenNodeKinds: ReadonlySet<NodeCategory>;
  colorLens: ColorLens;
  detailMode: CardDetailMode;

  // View toggles
  drawerOpen: boolean;
  drawerTab: 'files' | 'passages';
  passageSortKey: PassageSortKey;
  passageSortAsc: boolean;
  passageIssueFilter: PassageIssueFilter;
  showMiniMap: boolean;
  showLegend: boolean;
  snapEnabled: boolean;
  findOpen: boolean;
  focusMode: FocusModeState | null;

  // Canvas commands (monotonic sequence triggers)
  canvasCommand:
    | { kind: 'fit'; ts: number }
    | { kind: 'saveAll'; ts: number }
    | { kind: 'clearSelection'; ts: number }
    | { kind: 'selectIds'; ids: string[]; ts: number }
    | { kind: 'focusNode'; name: string; pushHistory: boolean; ts: number }
    | { kind: 'arrange'; target: 'all' | 'selection'; dir: 'LR' | 'TB'; ids?: string[]; ts: number }
    | { kind: 'gridPack'; groupBy: GridPackGroupBy; ts: number }
    | { kind: 'align'; axis: AlignAxis; ts: number }
    | { kind: 'distribute'; axis: DistributeAxis; ts: number }
    | { kind: 'historyBack'; ts: number }
    | { kind: 'historyForward'; ts: number }
    | null;
  restoreViewport: { x: number; y: number; zoom: number; ts: number } | null;
  canGoBack: boolean;
  canGoForward: boolean;

  // Modals
  createModal: CreateModalState | null;
  moveModal: MoveModalEntry[] | null;
  groupModal: GroupModalState | null;
  duplicateModal: DuplicateModalState | null;
  sortFileModal: SortFileModalState | null;
  storySettingsOpen: boolean;
}

const PREFS_KEY = 'knot.storymap.prefs.v3';

interface PersistedPrefs {
  drawerOpen?: boolean;
  drawerTab?: 'files' | 'passages';
  showMiniMap?: boolean;
  showLegend?: boolean;
  snapEnabled?: boolean;
  colorLens?: ColorLens;
  detailMode?: CardDetailMode;
}

function loadPrefs(host: StoryMapHost): PersistedPrefs {
  try {
    const raw = host.getLocal(PREFS_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as PersistedPrefs;
  } catch {
    return {};
  }
}

export function savePrefs(host: StoryMapHost, state: StoryMapState): void {
  const prefs: PersistedPrefs = {
    drawerOpen: state.drawerOpen,
    drawerTab: state.drawerTab,
    showMiniMap: state.showMiniMap,
    showLegend: state.showLegend,
    snapEnabled: state.snapEnabled,
    colorLens: state.colorLens,
    detailMode: state.detailMode,
  };
  try {
    host.setLocal(PREFS_KEY, JSON.stringify(prefs));
  } catch { /* ignore */ }
}

export function createStoryMapStore(host: StoryMapHost) {
  const prefs = loadPrefs(host);
  return createStore<StoryMapState>({
    graphData: null,
    tweeFiles: [],
    jsFiles: [],
    cssFiles: [],
    sourceDir: '',
    profile: null,
    watchActive: false,
    lastGeneratedIfid: null,

    selectedNodes: [],
    inspectorFocus: null,

    searchQuery: '',
    selectedTags: new Set<string>(),
    activeFileFilter: null,
    activeVariable: null,
    hiddenEdgeKinds: new Set<EdgeKind>(),
    hiddenNodeKinds: new Set<NodeCategory>(),
    colorLens: prefs.colorLens ?? 'default',
    detailMode: prefs.detailMode ?? 'compact',

    drawerOpen: prefs.drawerOpen ?? true,
    drawerTab: prefs.drawerTab ?? 'files',
    passageSortKey: 'name',
    passageSortAsc: true,
    passageIssueFilter: 'all',
    showMiniMap: prefs.showMiniMap ?? true,
    showLegend: prefs.showLegend ?? false,
    snapEnabled: prefs.snapEnabled ?? true,
    findOpen: false,
    focusMode: null,

    canvasCommand: null,
    restoreViewport: null,
    canGoBack: false,
    canGoForward: false,

    createModal: null,
    moveModal: null,
    groupModal: null,
    duplicateModal: null,
    sortFileModal: null,
    storySettingsOpen: false,
  });
}

export type StoryMapStore = ReturnType<typeof createStoryMapStore>;

export function toggleSetItem<T>(set: ReadonlySet<T>, item: T): ReadonlySet<T> {
  const next = new Set(set);
  if (next.has(item)) next.delete(item);
  else next.add(item);
  return next;
}
