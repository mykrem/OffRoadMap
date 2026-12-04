import { t } from '../i18n';
import { COLORS, type Flavor } from '../mapstyle';
import type { Overlays } from './MapView';
import { Sheet, Toggle } from './ui';

export function LayersPanel(props: {
  flavor: Flavor; setFlavor: (f: Flavor) => void;
  overlays: Overlays; setOverlays: (o: Overlays) => void;
  onClose: () => void;
}) {
  const o = props.overlays;
  const set = (k: keyof Overlays) => (v: boolean) => props.setOverlays({ ...o, [k]: v });
  return (
    <Sheet title={t('layersTitle')} onClose={props.onClose}>
      <h3>{t('baseStyle')}</h3>
      <div class="segmented">
        {(['terrain', 'light', 'dark', 'grayscale'] as Flavor[]).map((f) => (
          <button class={props.flavor === f ? 'active' : ''} onClick={() => props.setFlavor(f)}>
            {f === 'terrain' ? t('styleTerrain') : f === 'light' ? t('styleLight') : f === 'dark' ? t('styleDark') : t('styleGrayscale')}
          </button>
        ))}
      </div>
      <h3>Overlay</h3>
      <Toggle label={t('overlayOffroad')} checked={o.offroad} onChange={set('offroad')} />
      <Toggle label={t('overlayBarriers')} checked={o.barriers} onChange={set('barriers')} />
      <Toggle label={t('overlayFords')} checked={o.fords} onChange={set('fords')} />
      <Toggle label={t('overlayPois')} checked={o.pois} onChange={set('pois')} />
      <Toggle label={t('overlayTracks')} checked={o.tracks} onChange={set('tracks')} />
      <Toggle label={t('overlayWaypoints')} checked={o.waypoints} onChange={set('waypoints')} />
      <Toggle label={t('overlayRegions')} checked={o.regions} onChange={set('regions')} />

      <h3>{t('legend')}</h3>
      <ul class="legend">
        <li><i style={{ background: COLORS.legal }} />{t('legendLegal')}</li>
        <li><i style={{ background: COLORS.destination }} />{t('legendDestination')}</li>
        <li><i style={{ background: COLORS.illegal }} />{t('legendIllegal')}</li>
        <li><i style={{ background: COLORS.unknown }} />{t('legendUnknown')}</li>
        <li><i class="casing" />{t('legend4wd')}</li>
        <li><i class="dashed" />{t('legendDashed')}</li>
        <li><i class="dot" style={{ background: '#b91c1c' }} />{t('overlayBarriers')}</li>
        <li><i class="dot" style={{ background: '#0ea5e9' }} />{t('overlayFords')}</li>
      </ul>
      <p class="muted small">{t('legalNote')}</p>
    </Sheet>
  );
}
