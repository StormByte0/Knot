import type { StoryMapStore } from '../../state/storyMapStore';
import { savePrefs } from '../../state/storyMapStore';
import { useStoreSelector } from '../../state/createStore';
import { useHost } from '../../host/hostAdapter';
import FilesTab from './FilesTab';
import PassagesTab from './PassagesTab';

export default function WorkspaceDrawer({ store }: { store: StoryMapStore }) {
  const host = useHost();
  const open = useStoreSelector(store, (s) => s.drawerOpen);
  const tab = useStoreSelector(store, (s) => s.drawerTab);
  const tweeCount = useStoreSelector(store, (s) => s.tweeFiles.length);
  const passageCount = useStoreSelector(
    store,
    (s) => s.graphData?.nodes.filter((n) => !n.is_placeholder).length ?? 0,
  );

  if (!open) return null;

  const setTab = (next: 'files' | 'passages') => {
    store.setState({ drawerTab: next });
    savePrefs(host, store.getState());
  };

  return (
    <aside className="km-drawer" aria-label="Workspace Drawer">
      <div className="km-drawer__tabs" role="tablist">
        <button
          role="tab"
          aria-selected={tab === 'files'}
          className={`km-drawer__tab${tab === 'files' ? ' km-drawer__tab--active' : ''}`}
          onClick={() => setTab('files')}
        >
          Files <span className="km-drawer__tab-count">{tweeCount}</span>
        </button>
        <button
          role="tab"
          aria-selected={tab === 'passages'}
          className={`km-drawer__tab${tab === 'passages' ? ' km-drawer__tab--active' : ''}`}
          onClick={() => setTab('passages')}
        >
          Passages <span className="km-drawer__tab-count">{passageCount}</span>
        </button>
      </div>
      {tab === 'files' ? <FilesTab store={store} /> : <PassagesTab store={store} />}
    </aside>
  );
}
