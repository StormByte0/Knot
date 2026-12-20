import type { CardDetailMode, ColorLens } from '../../protocol/workspaceTypes';
import type { StoryMapStore } from '../../state/storyMapStore';
import { savePrefs } from '../../state/storyMapStore';
import { useStoreSelector } from '../../state/createStore';
import { useHost } from '../../host/hostAdapter';
import { IconCheck } from '../Icons';

const LENSES: Array<{ id: ColorLens; label: string; desc: string }> = [
  { id: 'default', label: 'Default / Tag Colors', desc: 'Node override → tag-colors → category' },
  { id: 'file', label: 'By Source File', desc: 'Color passages by owning .twee file' },
  { id: 'group', label: 'By Group', desc: 'Color passages by assigned group' },
  { id: 'connectivity', label: 'Connectivity Heat', desc: 'Hubs glow warm; leaves stay cool' },
  { id: 'variable', label: 'Variable Footprint', desc: 'Orange writes · blue reads · purple both' },
];

export default function LensSelector({
  store,
  onClose,
}: {
  store: StoryMapStore;
  onClose: () => void;
}) {
  const host = useHost();
  const colorLens = useStoreSelector(store, (s) => s.colorLens);
  const detailMode = useStoreSelector(store, (s) => s.detailMode);
  const snapEnabled = useStoreSelector(store, (s) => s.snapEnabled);
  const showMiniMap = useStoreSelector(store, (s) => s.showMiniMap);
  const showLegend = useStoreSelector(store, (s) => s.showLegend);

  const update = (patch: Partial<{ colorLens: ColorLens; detailMode: CardDetailMode; snapEnabled: boolean; showMiniMap: boolean; showLegend: boolean }>) => {
    store.setState(patch);
    savePrefs(host, store.getState());
  };

  return (
    <div className="km-dropdown" role="menu">
      <div className="km-dropdown__label">Card Style</div>
      <div className="km-segmented">
        <button
          className={`km-segmented__btn${detailMode === 'compact' ? ' km-segmented__btn--on' : ''}`}
          onClick={() => update({ detailMode: 'compact' })}
        >
          Compact
        </button>
        <button
          className={`km-segmented__btn${detailMode === 'detailed' ? ' km-segmented__btn--on' : ''}`}
          onClick={() => update({ detailMode: 'detailed' })}
        >
          Detailed Cards
        </button>
      </div>

      <div className="km-dropdown__sep" />
      <div className="km-dropdown__label">Color Lens</div>
      {LENSES.map((l) => (
        <button
          key={l.id}
          className={`km-dropdown__item${colorLens === l.id ? ' km-dropdown__item--active' : ''}`}
          title={l.desc}
          onClick={() => { update({ colorLens: l.id }); onClose(); }}
        >
          <span>{l.label}</span>
          {colorLens === l.id && <IconCheck size={12} />}
        </button>
      ))}

      <div className="km-dropdown__sep" />
      <div className="km-dropdown__label">Canvas</div>
      <button className="km-dropdown__item" onClick={() => update({ snapEnabled: !snapEnabled })}>
        <span>Snap to Grid</span>
        {snapEnabled && <IconCheck size={12} />}
      </button>
      <button className="km-dropdown__item" onClick={() => update({ showMiniMap: !showMiniMap })}>
        <span>Minimap</span>
        {showMiniMap && <IconCheck size={12} />}
      </button>
      <button className="km-dropdown__item" onClick={() => update({ showLegend: !showLegend })}>
        <span>Legend</span>
        {showLegend && <IconCheck size={12} />}
      </button>
    </div>
  );
}
