import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n';
import { COLORS } from '../mapstyle';
import { useRecorder } from '../recorder';
import { saveTrack } from '../store';
import { carMode, position, useStoreValue } from '../uistate';
import { createWaypointAt } from './WaypointsPanel';
import { mapInstance } from './MapView';
import { fetchWeather, wmo, WindArrow } from './WeatherPanel';
import { IconClose, IconLocate, IconMinus, IconPlus, IconRecord } from './icons';

/**
 * Big-button driving mode (a stand-in for CarPlay / Android Auto, which a web app cannot use):
 * follows the position heading-up, keeps the screen on, large speed readout and controls.
 */
export function CarMode() {
  const on = useStoreValue(carMode);
  const pos = useStoreValue(position);
  const rec = useRecorder();
  const [wx, setWx] = useState<string>('');

  useEffect(() => {
    if (!on) return;
    let lock: WakeLockSentinel | null = null;
    navigator.wakeLock?.request('screen').then((l) => { lock = l; }).catch(() => {});
    document.body.classList.add('car-mode');
    return () => { lock?.release().catch(() => {}); document.body.classList.remove('car-mode'); };
  }, [on]);

  useEffect(() => {
    if (!on || !pos) return;
    if (wx) return;
    fetchWeather(pos.coords.latitude, pos.coords.longitude).then((w) => {
      setWx(`${wmo(w.current.weather_code).icon} ${Math.round(w.current.temperature_2m)}° · ${Math.round(w.current.wind_speed_10m)} km/h|${w.current.wind_direction_10m}`);
    }).catch(() => {});
  }, [on, !!pos]);

  if (!on) return null;
  const speed = pos?.coords.speed != null ? Math.round(pos.coords.speed * 3.6) : null;
  const [wxText, wxDir] = wx.split('|');

  const toggleRec = async () => {
    if (rec.state === 'idle') { rec.start(); return; }
    if (rec.state === 'paused') { rec.resume(); return; }
    const coords = rec.stop();
    if (coords.length > 1) {
      await saveTrack({
        name: `${t('tabRecord')} ${new Date(coords[0][3] || Date.now()).toLocaleString()}`,
        createdAt: coords[0][3] || Date.now(), coords, color: COLORS.track, visible: true, source: 'recorded',
      });
    }
  };

  return (
    <>
      <div class="car-speed">
        <b>{speed ?? '–'}</b><small>km/h</small>
        {wxText && <div class="small muted" style={{ marginTop: 4 }}>{wxText} {wxDir && <WindArrow deg={+wxDir} size={12} />}</div>}
      </div>
      <div class="car-panel">
        <button class={rec.state === 'recording' ? 'rec' : ''} onClick={toggleRec}>
          <IconRecord />{rec.state === 'recording' ? t('stop') : rec.state === 'paused' ? t('resume') : t('record')}
        </button>
        <button onClick={() => { const p = position.get(); if (p) createWaypointAt(p.coords.longitude, p.coords.latitude, p.coords.altitude); }}>
          <span style={{ fontSize: 22, lineHeight: 1 }}>＋</span>{t('markHere')}
        </button>
        <button onClick={() => { carMode.set(true); const p = position.get(); if (p) mapInstance?.easeTo({ center: [p.coords.longitude, p.coords.latitude], zoom: 15 }); }}>
          <IconLocate />{t('center')}
        </button>
        <button class="exit" onClick={() => carMode.set(false)}><IconClose />{t('exit')}</button>
      </div>
      <div class="fab-col">
        <div class="fab-stack">
          <button aria-label="+" onClick={() => mapInstance?.zoomIn()}><IconPlus /></button>
          <button aria-label="-" onClick={() => mapInstance?.zoomOut()}><IconMinus /></button>
        </div>
      </div>
    </>
  );
}
