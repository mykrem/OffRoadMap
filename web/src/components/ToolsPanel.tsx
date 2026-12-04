import { useEffect, useState } from 'preact/hooks';
import { fmtDistance, t } from '../i18n';
import { fmtCoord, haversine } from '../geo';
import { measure, useStoreValue } from '../uistate';
import { syncNow } from '../store';
import { mapInstance } from './MapView';
import { Sheet } from './ui';

export function measureTotal(points: [number, number][]) {
  let d = 0;
  for (let i = 1; i < points.length; i++) d += haversine(points[i - 1], points[i]);
  return d;
}

export function ToolsPanel(props: { onClose: () => void; onLayers: () => void }) {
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

  return (
    <Sheet title={t('navTools')} onClose={props.onClose}>
      <section>
        <h3>📏 {t('measureTool')}</h3>
        {!ms.active ? (
          <button class="btn primary" onClick={() => { measure.set({ active: true, points: [] }); props.onClose(); }}>{t('start')}</button>
        ) : (
          <>
            <p><b class="big-num">{fmtDistance(measureTotal(ms.points))}</b> <span class="muted">({ms.points.length} pt)</span></p>
            <div class="row">
              <button class="btn" onClick={() => measure.set({ ...ms, points: ms.points.slice(0, -1) })}>↶ {t('undo')}</button>
              <button class="btn danger" onClick={() => measure.set({ active: false, points: [] })}>{t('stop')}</button>
            </div>
          </>
        )}
        <p class="muted small">{t('measureHint')}</p>
      </section>
      <section>
        <h3>⌖ {t('gotoCoord')}</h3>
        <div class="form-row">
          <input placeholder="47.4979, 19.0402" value={coord} inputMode="decimal" onInput={(e) => setCoord((e.target as HTMLInputElement).value)} />
          <button class="btn primary" onClick={go}>{t('go')}</button>
        </div>
        {center && (
          <p class="muted small">{t('mapCenter')}: {fmtCoord(center.lat, center.lng)}
            {' '}<button class="btn small" onClick={() => navigator.clipboard?.writeText(fmtCoord(center.lat, center.lng))}>{t('copy')}</button>
          </p>
        )}
      </section>
      <section>
        <div class="row wrap">
          <button class="btn" onClick={props.onLayers}>🗺 {t('layersLegend')}</button>
          <button class="btn" onClick={() => syncNow()}>⟳ {t('syncNow')}</button>
          <button class="btn" onClick={() => mapInstance?.easeTo({ pitch: mapInstance.getPitch() > 5 ? 0 : 55 })}>2D / 3D</button>
        </div>
      </section>
    </Sheet>
  );
}

/** Small floating card while measuring. */
export function MeasureHud() {
  const ms = useStoreValue(measure);
  if (!ms.active) return null;
  return (
    <div class="hud measure">
      📏 <b>{fmtDistance(measureTotal(ms.points))}</b>
      <button onClick={() => measure.set({ ...ms, points: ms.points.slice(0, -1) })}>↶</button>
      <button onClick={() => measure.set({ active: false, points: [] })}>✕</button>
    </div>
  );
}
