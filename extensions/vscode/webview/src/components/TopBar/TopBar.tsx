import { useEffect, useRef, useState } from 'react';
import type { StoryMapStore } from '../../state/storyMapStore';
import { savePrefs } from '../../state/storyMapStore';
import { useStoreSelector } from '../../state/createStore';
import { selectDerivedMeta } from '../../state/selectors';
import { useHost } from '../../host/hostAdapter';
import { shortFileName } from '../../domain/colors';
import {
  IconBack,
  IconBuild,
  IconChevronDown,
  IconClose,
  IconForward,
  IconLayers,
  IconLayout,
  IconPlay,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconSettings,
  IconSidebar,
  IconWarn,
  IconWatch,
} from '../Icons';
import LensSelector from './LensSelector';

export default function TopBar({
  store,
  onNewPassage,
}: {
  store: StoryMapStore;
  onNewPassage: () => void;
}) {
  const host = useHost();
  const drawerOpen = useStoreSelector(store, (s) => s.drawerOpen);
  const canGoBack = useStoreSelector(store, (s) => s.canGoBack);
  const canGoForward = useStoreSelector(store, (s) => s.canGoForward);
  const graphData = useStoreSelector(store, (s) => s.graphData);
  const profile = useStoreSelector(store, (s) => s.profile);
  const watchActive = useStoreSelector(store, (s) => s.watchActive);
  const activeFileFilter = useStoreSelector(store, (s) => s.activeFileFilter);
  const activeVariable = useStoreSelector(store, (s) => s.activeVariable);
  const searchQuery = useStoreSelector(store, (s) => s.searchQuery);
  const selectedTags = useStoreSelector(store, (s) => s.selectedTags);
  const colorLens = useStoreSelector(store, (s) => s.colorLens);

  const meta = selectDerivedMeta(graphData);
  const [openMenu, setOpenMenu] = useState<'arrange' | 'view' | null>(null);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openMenu) return;
    const onDown = (e: MouseEvent) => {
      if (!barRef.current?.contains(e.target as Node)) setOpenMenu(null);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [openMenu]);

  const toggleDrawer = () => {
    store.setState((s) => ({ drawerOpen: !s.drawerOpen }));
    savePrefs(host, store.getState());
  };

  const dispatchArrange = (target: 'all' | 'selection', dir: 'LR' | 'TB') => {
    store.setState({ canvasCommand: { kind: 'arrange', target, dir, ts: Date.now() } });
    setOpenMenu(null);
  };

  const dispatchGridPack = (groupBy: 'none' | 'group' | 'tag' | 'file') => {
    store.setState({ canvasCommand: { kind: 'gridPack', groupBy, ts: Date.now() } });
    setOpenMenu(null);
  };

  const filterActive =
    searchQuery.trim() !== '' || selectedTags.size > 0 || !!activeFileFilter;

  return (
    <header className="km-topbar" ref={barRef}>
      <div className="km-topbar__group">
        <button
          className={`km-btn km-btn--icon${drawerOpen ? ' km-btn--active' : ''}`}
          title="Toggle Workspace Drawer"
          onClick={toggleDrawer}
        >
          <IconSidebar />
        </button>
        <div className="km-topbar__sep" />
        <button
          className="km-btn km-btn--subtle"
          title="New passage at view center"
          onClick={onNewPassage}
        >
          <IconPlus /> New
        </button>
        <button
          className={`km-btn${filterActive ? ' km-btn--active' : ''}`}
          title="Find passages (/)"
          onClick={() => store.setState({ findOpen: true })}
        >
          <IconSearch /> Find
        </button>
        <button
          className="km-btn km-btn--icon"
          title="Back (Alt+Left)"
          disabled={!canGoBack}
          onClick={() => store.setState({ canvasCommand: { kind: 'historyBack', ts: Date.now() } })}
        >
          <IconBack />
        </button>
        <button
          className="km-btn km-btn--icon"
          title="Forward (Alt+Right)"
          disabled={!canGoForward}
          onClick={() => store.setState({ canvasCommand: { kind: 'historyForward', ts: Date.now() } })}
        >
          <IconForward />
        </button>
      </div>

      <div className="km-topbar__group km-topbar__group--center">
        <div className="km-dropdown-wrap">
          <button
            className={`km-btn${openMenu === 'arrange' ? ' km-btn--active' : ''}`}
            onClick={() => setOpenMenu((m) => (m === 'arrange' ? null : 'arrange'))}
          >
            <IconLayout /> Arrange <IconChevronDown />
          </button>
          {openMenu === 'arrange' && (
            <div className="km-dropdown" role="menu">
              <div className="km-dropdown__label">Hierarchical (Dagre)</div>
              <button className="km-dropdown__item" onClick={() => dispatchArrange('all', 'LR')}>
                <span>Auto-Arrange Left → Right</span>
              </button>
              <button className="km-dropdown__item" onClick={() => dispatchArrange('all', 'TB')}>
                <span>Auto-Arrange Top → Bottom</span>
              </button>
              <div className="km-dropdown__sep" />
              <div className="km-dropdown__label">Grid Pack</div>
              <button className="km-dropdown__item" onClick={() => dispatchGridPack('group')}>
                <span>Cluster by Group</span>
              </button>
              <button className="km-dropdown__item" onClick={() => dispatchGridPack('file')}>
                <span>Cluster by Source File</span>
              </button>
              <button className="km-dropdown__item" onClick={() => dispatchGridPack('tag')}>
                <span>Cluster by Primary Tag</span>
              </button>
              <div className="km-dropdown__sep" />
              <button
                className="km-dropdown__item"
                onClick={() => {
                  store.setState({ canvasCommand: { kind: 'fit', ts: Date.now() } });
                  setOpenMenu(null);
                }}
              >
                <span>Zoom to Fit</span>
                <span className="km-dropdown__hint">F</span>
              </button>
              <button
                className="km-dropdown__item"
                onClick={() => {
                  store.setState({ canvasCommand: { kind: 'saveAll', ts: Date.now() } });
                  setOpenMenu(null);
                }}
              >
                <span>Save All Positions</span>
              </button>
            </div>
          )}
        </div>

        <div className="km-dropdown-wrap">
          <button
            className={`km-btn${openMenu === 'view' || colorLens !== 'default' ? ' km-btn--active' : ''}`}
            onClick={() => setOpenMenu((m) => (m === 'view' ? null : 'view'))}
          >
            <IconLayers /> View <IconChevronDown />
          </button>
          {openMenu === 'view' && (
            <LensSelector store={store} onClose={() => setOpenMenu(null)} />
          )}
        </div>

        {activeFileFilter && (
          <button
            className="km-pill km-pill--filter"
            title="Clear source file filter"
            onClick={() => store.setState({ activeFileFilter: null })}
          >
            File: {shortFileName(activeFileFilter)}
            <span className="km-pill__x"><IconClose size={10} /></span>
          </button>
        )}

        {activeVariable && (
          <button
            className="km-pill km-pill--filter"
            title="Clear variable highlight"
            onClick={() => store.setState({ activeVariable: null, colorLens: 'default' })}
          >
            Var: {activeVariable}
            <span className="km-pill__x"><IconClose size={10} /></span>
          </button>
        )}
      </div>

      <div className="km-topbar__group">
        {profile?.story_name && (
          <span className="km-story-title" title={`${profile.story_name} (${profile.format})`}>
            {profile.story_name}
          </span>
        )}
        {meta.issueCounts.total > 0 && (
          <button
            className="km-pill km-pill--warn"
            title={`${meta.issueCounts.broken} broken link(s), ${meta.issueCounts.unreachable} unreachable passage(s)`}
            onClick={() =>
              store.setState({
                drawerOpen: true,
                drawerTab: 'passages',
                passageSortKey: 'issues',
                passageSortAsc: true,
                passageIssueFilter: 'all',
              })
            }
          >
            <IconWarn size={11} /> {meta.issueCounts.total}
          </button>
        )}
        <button
          className="km-btn km-btn--icon"
          title="Refresh graph"
          onClick={() => host.send({ command: 'refreshGraph' })}
        >
          <IconRefresh />
        </button>
        <button
          className="km-btn"
          title="Story Settings (Title, Start, Format, IFID, Tag Colors)"
          onClick={() => store.setState({ storySettingsOpen: true })}
        >
          <IconSettings /> Story
        </button>
        <div className="km-topbar__sep" />
        <button
          className={`km-btn${watchActive ? ' km-btn--watch-on' : ''}`}
          title="Toggle Watch (auto-rebuild on save)"
          onClick={() => host.send({ command: 'toggleWatch' })}
        >
          <IconWatch /> {watchActive ? 'Watching' : 'Watch'}
        </button>
        <button
          className="km-btn km-btn--subtle"
          title="Build story via Tweego"
          onClick={() => host.send({ command: 'buildStory' })}
        >
          <IconBuild /> Build
        </button>
        <button
          className="km-btn km-btn--play"
          title="Build & Play story in browser"
          onClick={() => host.send({ command: 'playStory' })}
        >
          <IconPlay size={11} /> Play
        </button>
      </div>
    </header>
  );
}
