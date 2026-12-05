import { useEffect, useState } from 'preact/hooks';
import { fmtDistance, t } from '../i18n';
import { fmtCoord, haversine } from '../geo';
import { measure, useStoreValue } from '../uistate';
import { syncNow } from '../store';
import { mapInstance } from './MapView';
import { Sheet } from './ui';
import { IconCar, IconCommunity, IconCompassTool, IconGroup, IconLayers, IconRoute, IconWeather } from './icons';

export function measureTotal(points: [number, number][]) {
  let d = 0;
  for (let i = 1; i < points.length; i++) d += haversine(points[i - 1], points[i]);
  return d;
}

export function ToolsPanel(props: {
  onClose: () => void; onLayers: () => void; onRoute: () => void; onGroups: () => void; onWeather: () => void; onCar: () => void; onCommunity: () => void; onCompass: () => void;
}) {
  const ms = useStoreValue(measure);
  const [center, setCenter] = useState(mapInstance?.getCenter());
  const [coord, setCoord] = useState('');

  useEffect(() => {
    const m = mapInstance;
    const f = () => setCenter(m?.getCenter());
    m?.on('move', f);
    return () => { m?.off('move', f); };
  }, []);

  const go = () => {
    const m = coord.match(/(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)/);
    if (m) mapInstance?.flyTo({ center: [+m[2], +m[1]], zoom: Math.max(mapInstance.getZoom(), 14) });
  };

  const Row = (p: { icon: () => preact.JSX.Element; color: string; label: string; hint: string; onClick: () => void }) => (
    <li onClick={p.onClick} style={{ cursor: 'pointer' }}>
      <span class="cat-icon" style={{ background: p.color }}><p.icon /></span>
      <div class="grow"><b>{p.label}</b><div class="muted small">{p.hint}</div></div>
      <span class="muted">›</span>
    </li>
  );

  return (
    <Sheet title={t('navTools')} onClose={props.onClose}>
      <ul class="list tools">
        <Row icon={IconRoute} color="#5e5ce6" label={t('plannerTitle')} hint={t('plannerShort')} onClick={props.onRoute} />
        <Row icon={IconCommunity} color="#bf5af2" label={t('communityTitle')} hint={t('communityShort')} onClick={props.onCommunity} />
        <Row icon={IconGroup} color="#34c759" label={t('groupsTitle')} hint={t('groupsShort')} onClick={props.onGroups} />
        <Row icon={IconCompassTool} color="#ff3b30" label={t('compassTitle')} hint={t('compassShort')} onClick={props.onCompass} />
        <Row icon={IconWeather} color="#0a84ff" label={t('weatherTitle')} hint={t('weatherShort')} onClick={props.onWeather} />
        <Row icon={IconCar} color="#ff9f0a" label={t('carMode')} hint={t('carModeShort')} onClick={props.onCar} />
        <Row icon={IconLayers} color="#8e8e93" label={t('layersLegend')} hint={t('layersShort')} onClick={props.onLayers} />
      </ul>

      <h3>{t('measureTool')}</h3>
      <div class="group" style={{ padding: '10px 14px' }}>
        {!ms.active ? (
          <button class="btn primary" onClick={() => { measure.set({ active: true, points: [] }); props.onClose(); }}>{t('start')}</button>
        ) : (
          <>
            <p style={{ margin: '0 0 8px' }}><b class="big-num">{fmtDistance(measureTotal(ms.points))}</b> <span class="muted">({ms.points.length} pt)</span></p>
            <div class="row">
              <button class="btn" onClick={() => measure.set({ ...ms, points: ms.points.slice(0, -1) })}>{t('undo')}</button>
              <button class="btn danger" onClick={() => measure.set({ active: false, points: [] })}>{t('stop')}</button>
            </div>
          </>
        )}
        <p class="muted small" style={{ marginBottom: 0 }}>{t('measureHint')}</p>
      </div>

      <h3>{t('gotoCoord')}</h3>
      <div class="form-row">
        <input placeholder="47.4979, 19.0402" value={coord} inputMode="decimal" onInput={(e) => setCoord((e.target as HTMLInputElement).value)} />
        <button class="btn primary" onClick={go}>{t('go')}</button>
      </div>
      {center && (
        <p class="muted small">{t('mapCenter')}: {fmtCoord(center.lat, center.lng)}
          {' '}<button class="btn small" onClick={() => navigator.clipboard?.writeText(fmtCoord(center.lat, center.lng))}>{t('copy')}</button>
        </p>
      )}
      <div class="row wrap">
        <button class="btn" onClick={() => syncNow()}>{t('syncNow')}</button>
      </div>
    </Sheet>
  );
}

/** Small floating card while measuring. */
export function MeasureHud() {
  const ms = useStoreValue(measure);
  if (!ms.active) return null;
  return (
    <div class="hud measure">
      <b>{fmtDistance(measureTotal(ms.points))}</b>
      <button onClick={() => measure.set({ ...ms, points: ms.points.slice(0, -1) })}>↶</button>
      <button onClick={() => measure.set({ active: false, points: [] })}>✕</button>
    </div>
  );
}
