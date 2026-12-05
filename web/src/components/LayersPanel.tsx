import { lang, t } from '../i18n';
import { LEGEND_GROUPS, poiName, poiSvg } from '../poiicons';
import { COLORS, type ColorBy, type Flavor, type MapSettings, type Vehicle } from '../mapstyle';
import type { Overlays } from './MapView';
import { Sheet, Toggle } from './ui';
import { VehicleIcon } from './icons';

export const VEHICLES: { id: Vehicle; key: 'veh4x4' | 'vehUtv' | 'vehAtv' | 'vehMoto' }[] = [
  { id: '4x4', key: 'veh4x4' },
  { id: 'utv', key: 'vehUtv' },
  { id: 'atv', key: 'vehAtv' },
  { id: 'moto', key: 'vehMoto' },
];

export function LayersPanel(props: {
  settings: MapSettings; setSettings: (s: MapSettings) => void;
  overlays: Overlays; setOverlays: (o: Overlays) => void;
  hasTerrain: boolean; hasNatura: boolean;
  onClose: () => void;
}) {
  const o = props.overlays;
  const s = props.settings;
  const set = (k: keyof Overlays) => (v: boolean) => props.setOverlays({ ...o, [k]: v });
  const flavorLabel = (f: Flavor) => (f === 'terrain' ? t('styleTerrain') : f === 'light' ? t('styleLight') : f === 'dark' ? t('styleDark') : t('styleGrayscale'));
  return (
    <Sheet title={t('layersTitle')} onClose={props.onClose}>
      <h3>{t('baseStyle')}</h3>
      <div class="segmented">
        {(['terrain', 'light', 'dark', 'grayscale'] as Flavor[]).map((f) => (
          <button class={s.flavor === f ? 'active' : ''} onClick={() => props.setSettings({ ...s, flavor: f })}>{flavorLabel(f)}</button>
        ))}
      </div>

      <h3>{t('vehicle')}</h3>
      <div class="chips">
        {VEHICLES.map((v) => (
          <button class={`chip ${s.vehicle === v.id ? 'active' : ''}`} onClick={() => props.setSettings({ ...s, vehicle: v.id })}>
            <VehicleIcon v={v.id} size={18} />{t(v.key)}
          </button>
        ))}
      </div>

      <h3>{t('colorBy')}</h3>
      <div class="segmented">
        {(['difficulty', 'access'] as ColorBy[]).map((c) => (
          <button class={s.colorBy === c ? 'active' : ''} onClick={() => props.setSettings({ ...s, colorBy: c })}>
            {c === 'difficulty' ? t('colorDifficulty') : t('colorAccess')}
          </button>
        ))}
      </div>
      <ul class="legend" style={{ marginTop: 8 }}>
        {s.colorBy === 'difficulty' ? (
          <>
            <li><i style={{ background: COLORS.easy }} />{t('diffEasy')}</li>
            <li><i style={{ background: COLORS.moderate }} />{t('diffModerate')}</li>
            <li><i style={{ background: COLORS.difficult, boxShadow: '0 0 0 1px #fff' }} />{t('diffDifficult')}</li>
            <li><i style={{ background: COLORS.extreme }} />{t('diffExtreme')}</li>
            <li><i class="dashed" />{t('legendClosedDashed')}</li>
          </>
        ) : (
          <>
            <li><i style={{ background: COLORS.legal }} />{t('legendLegal')}</li>
            <li><i style={{ background: COLORS.destination }} />{t('legendDestination')}</li>
            <li><i style={{ background: COLORS.seasonal }} />{t('legendSeasonal')}</li>
            <li><i style={{ background: COLORS.illegal }} />{t('legendIllegal')}</li>
            <li><i style={{ background: COLORS.unknown }} />{t('legendUnknown')}</li>
            <li><i class="dashed" />{t('legendRoughDashed')}</li>
          </>
        )}
      </ul>

      <h3>{t('groupOffroad')}</h3>
      <div class="group">
        <Toggle label={t('overlayOffroad')} checked={o.offroad} onChange={set('offroad')} />
        <Toggle label={t('overlayBarriers')} checked={o.barriers} onChange={set('barriers')} />
        <Toggle label={t('overlayFords')} checked={o.fords} onChange={set('fords')} />
        <Toggle label={t('overlayPois')} checked={o.pois} onChange={set('pois')} />
      </div>
      <details class="poi-legend">
        <summary>{t('poiLegend')}</summary>
        {LEGEND_GROUPS.map((g) => (
          <ul>
            {g.map((k) => (
              <li key={k}><span dangerouslySetInnerHTML={{ __html: poiSvg(k, 24) }} />{poiName(k, lang === 'hu')}</li>
            ))}
          </ul>
        ))}
      </details>

      <h3>{t('groupRelief')}</h3>
      <div class="group">
        <Toggle label={t('overlayHillshade')} checked={o.hillshade} onChange={set('hillshade')} />
        <Toggle label={t('overlayContours')} checked={o.contours} onChange={set('contours')} />
      </div>
      {!props.hasTerrain && <p class="muted small">{t('noTerrain')}</p>}

      <h3>{t('groupAreas')}</h3>
      <div class="group">
        <Toggle label={t('overlayAreas')} checked={o.areas} onChange={set('areas')} />
        <Toggle label={t('overlayNatura')} checked={o.natura2000} onChange={set('natura2000')} />
      </div>
      <ul class="legend" style={{ marginTop: 8 }}>
        <li><i class="area" style={{ background: '#34a853' }} />{t('areaProtected')}</li>
        <li><i class="area" style={{ background: '#2e9e4f', outline: '2px solid #237a3c' }} />{t('areaNatura')}</li>
        <li><i class="area" style={{ background: '#8e5b3a' }} />{t('areaMilitary')}</li>
        <li><i class="area" style={{ background: '#ff3b30' }} />{t('areaPrivate')}</li>
      </ul>
      {!props.hasNatura && <p class="muted small">{t('natura2000Missing')}</p>}

      <h3>{t('groupMine')}</h3>
      <div class="group">
        <Toggle label={t('overlayCommunity')} checked={o.community} onChange={set('community')} />
        <Toggle label={t('overlayTracks')} checked={o.tracks} onChange={set('tracks')} />
        <Toggle label={t('overlayWaypoints')} checked={o.waypoints} onChange={set('waypoints')} />
        <Toggle label={t('overlayMembers')} checked={o.members} onChange={set('members')} />
        <Toggle label={t('overlayRegions')} checked={o.regions} onChange={set('regions')} />
      </div>
      <ul class="legend" style={{ marginTop: 8 }}>
        <li><i class="dot" style={{ background: '#ff3b30' }} />{t('overlayBarriers')}</li>
        <li><i class="dot" style={{ background: '#5ac8fa', boxShadow: '0 0 0 1px #0b4f6c' }} />{t('overlayFords')}</li>
      </ul>
      <p class="muted small">{t('legalNote')}</p>
    </Sheet>
  );
}
