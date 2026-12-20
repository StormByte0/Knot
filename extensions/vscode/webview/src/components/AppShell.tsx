import { Component, useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { HostContext, type StoryMapHost } from '../host/hostAdapter';
import { createStoryMapStore } from '../state/storyMapStore';
import { useStoreSelector } from '../state/createStore';
import TopBar from './TopBar/TopBar';
import WorkspaceDrawer from './LeftDrawer/WorkspaceDrawer';
import GraphCanvas from './Canvas/GraphCanvas';
import InspectorPanel from './Inspector/InspectorPanel';
import LegendPopover from './Overlays/LegendPopover';
import FindPalette from './Overlays/FindPalette';
import CreatePassageModal from './Modals/CreatePassageModal';
import MovePassagesModal from './Modals/MovePassagesModal';
import DuplicatePassageModal from './Modals/DuplicatePassageModal';
import GroupModal from './Modals/GroupModal';
import SortFileModal from './Modals/SortFileModal';
import StorySettingsModal from './Modals/StorySettingsModal';

class ErrorBoundary extends Component<{ children: ReactNode; host: StoryMapHost }, { error: string | null }> {
  state = { error: null as string | null };
  static getDerivedStateFromError(error: Error) {
    return { error: error.stack || error.message || String(error) };
  }
  componentDidCatch(error: Error, info: React.ErrorInfo) {
    this.props.host.send({
      command: 'log',
      level: 'error',
      message: `[ErrorBoundary] ${error.stack || error.message}\n${info.componentStack}`,
    });
  }
  render() {
    if (this.state.error) {
      return (
        <div style={{ padding: 20, fontFamily: 'monospace', color: '#fca5a5', whiteSpace: 'pre-wrap' }}>
          <div style={{ fontWeight: 700, marginBottom: 8 }}>Story Map Error</div>
          {this.state.error}
        </div>
      );
    }
    return this.props.children;
  }
}

function StoryMapWorkspace({ store, host }: { store: ReturnType<typeof createStoryMapStore>; host: StoryMapHost }) {
  const viewportRef = useRef({ x: 0, y: 0, zoom: 1 });
  const createModal = useStoreSelector(store, (s) => s.createModal);
  const moveModal = useStoreSelector(store, (s) => s.moveModal);
  const groupModal = useStoreSelector(store, (s) => s.groupModal);
  const duplicateModal = useStoreSelector(store, (s) => s.duplicateModal);
  const sortFileModal = useStoreSelector(store, (s) => s.sortFileModal);
  const storySettingsOpen = useStoreSelector(store, (s) => s.storySettingsOpen);

  useEffect(() => {
    const unsub = host.subscribe((msg) => {
      switch (msg.command) {
        case 'updateGraph':
          store.setState({ graphData: msg.data });
          break;
        case 'focusNode':
          store.setState({
            canvasCommand: { kind: 'focusNode', name: msg.passageName, pushHistory: false, ts: Date.now() },
          });
          break;
        case 'restoreViewport':
          store.setState({ restoreViewport: { x: msg.x, y: msg.y, zoom: msg.zoom, ts: Date.now() } });
          break;
        case 'updateWorkspaceFiles':
          store.setState({
            tweeFiles: msg.tweeFiles ?? [],
            jsFiles: msg.jsFiles ?? [],
            cssFiles: msg.cssFiles ?? [],
            sourceDir: msg.sourceDir ?? '',
          });
          break;
        case 'updateProjectInfo':
          store.setState({
            profile: msg.profile ?? null,
            watchActive: !!msg.watchActive,
          });
          break;
        case 'ifidGenerated':
          store.setState({ lastGeneratedIfid: { ifid: msg.ifid, ts: Date.now() } });
          break;
      }
    });
    host.send({ command: 'refreshGraph' });
    return unsub;
  }, [host, store]);

  const handleNewAtCenter = useCallback(() => {
    const rect = document.querySelector('.storymap-inner')?.getBoundingClientRect();
    const cx = rect ? rect.width / 2 : window.innerWidth / 2;
    const cy = rect ? rect.height / 2 : window.innerHeight / 2;
    const vp = viewportRef.current;
    store.setState({
      createModal: {
        x: Math.round((cx - vp.x) / vp.zoom - 80),
        y: Math.round((cy - vp.y) / vp.zoom - 18),
      },
    });
  }, [store]);

  return (
    <div className="km-app">
      <TopBar store={store} onNewPassage={handleNewAtCenter} />
      <div className="km-body">
        <WorkspaceDrawer store={store} />
        <div className="km-canvas-stage">
          <GraphCanvas store={store} onViewportKnown={(vp) => { viewportRef.current = vp; }} />
          <InspectorPanel store={store} />
          <LegendPopover store={store} />
        </div>
      </div>

      <FindPalette store={store} />
      {createModal && <CreatePassageModal store={store} request={createModal} />}
      {moveModal && <MovePassagesModal store={store} passages={moveModal} />}
      {groupModal && <GroupModal store={store} request={groupModal} />}
      {duplicateModal && <DuplicatePassageModal store={store} request={duplicateModal} />}
      {sortFileModal && <SortFileModal store={store} request={sortFileModal} />}
      {storySettingsOpen && <StorySettingsModal store={store} />}
    </div>
  );
}

export default function AppShell({ host }: { host: StoryMapHost }) {
  const store = useMemo(() => createStoryMapStore(host), [host]);
  return (
    <ErrorBoundary host={host}>
      <HostContext.Provider value={host}>
        <StoryMapWorkspace store={store} host={host} />
      </HostContext.Provider>
    </ErrorBoundary>
  );
}
