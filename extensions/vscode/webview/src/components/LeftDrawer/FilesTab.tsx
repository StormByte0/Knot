import type { WorkspaceFileInfo } from '../../protocol/workspaceTypes';
import type { StoryMapStore } from '../../state/storyMapStore';
import { useStoreSelector } from '../../state/createStore';
import { useHost } from '../../host/hostAdapter';
import { hashColor } from '../../domain/colors';
import { IconEye, IconSort } from '../Icons';

const KIND_META: Record<WorkspaceFileInfo['kind'], { label: string; fallbackColor: string }> = {
  twee: { label: 'Twee Sources', fallbackColor: '#4f8cff' },
  js: { label: 'Scripts', fallbackColor: '#e5c07b' },
  css: { label: 'Stylesheets', fallbackColor: '#c678dd' },
};

export default function FilesTab({ store }: { store: StoryMapStore }) {
  const host = useHost();
  const tweeFiles = useStoreSelector(store, (s) => s.tweeFiles);
  const jsFiles = useStoreSelector(store, (s) => s.jsFiles);
  const cssFiles = useStoreSelector(store, (s) => s.cssFiles);
  const activeFileFilter = useStoreSelector(store, (s) => s.activeFileFilter);
  const selectedNodes = useStoreSelector(store, (s) => s.selectedNodes);
  const colorLens = useStoreSelector(store, (s) => s.colorLens);

  const selectedFile = selectedNodes.length === 1 ? selectedNodes[0].data.file : undefined;
  const sections: Array<{ kind: WorkspaceFileInfo['kind']; files: WorkspaceFileInfo[] }> = [
    { kind: 'twee', files: tweeFiles },
    { kind: 'js', files: jsFiles },
    { kind: 'css', files: cssFiles },
  ];

  const total = tweeFiles.length + jsFiles.length + cssFiles.length;
  if (total === 0) {
    return (
      <div className="km-drawer__empty">
        No .twee, .js, or .css source files found in the workspace.
      </div>
    );
  }

  return (
    <div className="km-drawer__scroll">
      {sections.map(({ kind, files }) =>
        files.length === 0 ? null : (
          <div key={kind} className="km-file-sec">
            <div className="km-file-sec__head">
              <span>{KIND_META[kind].label}</span>
              <span>{files.length}</span>
            </div>
            {files.map((f) => {
              const isFiltered = activeFileFilter === f.uri;
              const isSelectedOwner = selectedFile === f.uri;
              const dotColor =
                kind === 'twee' && colorLens === 'file'
                  ? hashColor(f.uri)
                  : KIND_META[kind].fallbackColor;
              return (
                <div
                  key={f.uri}
                  className={[
                    'km-file-row',
                    isSelectedOwner && 'km-file-row--active',
                    isFiltered && 'km-file-row--filtered',
                  ].filter(Boolean).join(' ')}
                >
                  <button
                    className="km-file-row__main"
                    title={`Open ${f.name}`}
                    onClick={() => host.send({ command: 'openFile', file: f.uri })}
                  >
                    <span className="km-file-row__dot" style={{ background: dotColor }} />
                    <span className="km-file-row__name">{f.name}</span>
                    {kind === 'twee' && (
                      <span className="km-file-row__count">{f.passageCount}</span>
                    )}
                  </button>
                  {kind === 'twee' && (
                    <>
                      <button
                        className={`km-file-row__act${isFiltered ? ' km-file-row__act--on' : ''}`}
                        title={isFiltered ? 'Show all files' : 'Highlight this file on canvas'}
                        onClick={() =>
                          store.setState({ activeFileFilter: isFiltered ? null : f.uri })
                        }
                      >
                        <IconEye size={12} />
                      </button>
                      <button
                        className="km-file-row__act"
                        title={`Sort passages inside ${f.name}`}
                        onClick={() => store.setState({ sortFileModal: { file: f } })}
                      >
                        <IconSort size={12} />
                      </button>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        ),
      )}
    </div>
  );
}
