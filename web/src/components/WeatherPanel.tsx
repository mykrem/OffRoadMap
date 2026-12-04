import { useEffect, useState } from 'preact/hooks';
import { api } from '../api';
import { lang, t } from '../i18n';
import { position } from '../uistate';
import { mapInstance } from './MapView';
import { Sheet } from './ui';

interface Weather {
  fetchedAt: number;
  current: {
    temperature_2m: number; apparent_temperature: number; weather_code: number; wind_speed_10m: number;
    wind_direction_10m: number; wind_gusts_10m: number; precipitation: number; is_day: number;
  };
  hourly: { time: string[]; temperature_2m: number[]; weather_code: number[]; wind_speed_10m: number[]; wind_direction_10m: number[]; wind_gusts_10m: number[]; precipitation_probability: number[] };
  daily: {
    time: string[]; weather_code: number[]; temperature_2m_max: number[]; temperature_2m_min: number[]; precipitation_sum: number[];
    precipitation_probability_max: number[]; wind_speed_10m_max: number[]; wind_gusts_10m_max: number[]; sunrise: string[]; sunset: string[];
  };
}

const CODES: [number[], string, string, string][] = [
  [[0], '☀️', 'Derült', 'Clear'],
  [[1], '🌤', 'Többnyire derült', 'Mostly clear'],
  [[2], '⛅', 'Részben felhős', 'Partly cloudy'],
  [[3], '☁️', 'Borult', 'Overcast'],
  [[45, 48], '🌫', 'Köd', 'Fog'],
  [[51, 53, 55, 56, 57], '🌦', 'Szitálás', 'Drizzle'],
  [[61, 63, 65, 66, 67], '🌧', 'Eső', 'Rain'],
  [[71, 73, 75, 77], '🌨', 'Havazás', 'Snow'],
  [[80, 81, 82], '🌦', 'Zápor', 'Showers'],
  [[85, 86], '🌨', 'Hózápor', 'Snow showers'],
  [[95, 96, 99], '⛈', 'Zivatar', 'Thunderstorm'],
];
export function wmo(code: number) {
  const c = CODES.find(([codes]) => codes.includes(code)) || CODES[3];
  return { icon: c[1], text: lang === 'hu' ? c[2] : c[3] };
}

const DIRS_HU = ['É', 'ÉK', 'K', 'DK', 'D', 'DNy', 'Ny', 'ÉNy'];
const DIRS_EN = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export const windDir = (deg: number) => (lang === 'hu' ? DIRS_HU : DIRS_EN)[Math.round(deg / 45) % 8];

/** Arrow pointing where the wind blows to. */
export function WindArrow(props: { deg: number; size?: number }) {
  const s = props.size ?? 16;
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" style={{ transform: `rotate(${props.deg + 180}deg)`, verticalAlign: '-3px' }}>
      <path d="M12 3 18 19 12 15 6 19Z" fill="currentColor" />
    </svg>
  );
}

const CACHE = 'weatherCache';

export async function fetchWeather(lat: number, lon: number): Promise<Weather> {
  try {
    const w = await api<Weather>(`/api/weather?lat=${lat.toFixed(3)}&lon=${lon.toFixed(3)}`);
    localStorage.setItem(CACHE, JSON.stringify({ lat, lon, w }));
    return w;
  } catch (err) {
    const c = JSON.parse(localStorage.getItem(CACHE) || 'null');
    if (c) return c.w;
    throw err;
  }
}

export function WeatherPanel(props: { onClose: () => void }) {
  const [w, setW] = useState<Weather | null>(null);
  const [err, setErr] = useState('');
  const [where, setWhere] = useState<'gps' | 'map'>(position.get() ? 'gps' : 'map');

  useEffect(() => {
    const p = position.get();
    const c = mapInstance?.getCenter();
    const lat = where === 'gps' && p ? p.coords.latitude : c?.lat;
    const lon = where === 'gps' && p ? p.coords.longitude : c?.lng;
    if (lat == null || lon == null) return;
    setErr('');
    fetchWeather(lat, lon).then(setW).catch(() => setErr(t('weatherError')));
  }, [where]);

  const now = Date.now();
  const hours = w ? w.hourly.time.map((tm, i) => ({ tm, i })).filter(({ tm }) => new Date(tm).getTime() > now - 3600_000).slice(0, 24) : [];
  const dayName = (d: string) => new Date(d).toLocaleDateString(lang === 'hu' ? 'hu-HU' : 'en-GB', { weekday: 'short' });

  return (
    <Sheet title={t('weatherTitle')} onClose={props.onClose}>
      <div class="segmented">
        <button class={where === 'gps' ? 'active' : ''} disabled={!position.get()} onClick={() => setWhere('gps')}>{t('myPosition')}</button>
        <button class={where === 'map' ? 'active' : ''} onClick={() => setWhere('map')}>{t('mapCenter')}</button>
      </div>
      {err && <p class="error">{err}</p>}
      {!w && !err && <p class="muted">{t('loading')}</p>}
      {w && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, margin: '16px 4px 8px' }}>
            <span style={{ fontSize: 48, lineHeight: 1 }}>{wmo(w.current.weather_code).icon}</span>
            <div>
              <div class="big-num" style={{ fontSize: 40 }}>{Math.round(w.current.temperature_2m)}°</div>
              <div class="muted">{wmo(w.current.weather_code).text} · {t('feelsLike')} {Math.round(w.current.apparent_temperature)}°</div>
            </div>
          </div>
          <div class="stats">
            <div><small>{t('wind')}</small><b><WindArrow deg={w.current.wind_direction_10m} /> {Math.round(w.current.wind_speed_10m)}</b> <small style={{ display: 'inline' }}>km/h {windDir(w.current.wind_direction_10m)}</small></div>
            <div><small>{t('gusts')}</small><b>{Math.round(w.current.wind_gusts_10m)}</b> <small style={{ display: 'inline' }}>km/h</small></div>
            <div><small>{t('precip')}</small><b>{w.current.precipitation}</b> <small style={{ display: 'inline' }}>mm</small></div>
          </div>

          <h3>{t('next24h')}</h3>
          <div class="weather-row">
            {hours.map(({ tm, i }) => (
              <div key={tm}>
                <small class="muted">{tm.slice(11, 13)}h</small>
                <div class="w-ico">{wmo(w.hourly.weather_code[i]).icon}</div>
                <b>{Math.round(w.hourly.temperature_2m[i])}°</b>
                <small class="muted"><WindArrow deg={w.hourly.wind_direction_10m[i]} size={11} /> {Math.round(w.hourly.wind_speed_10m[i])}</small>
                {w.hourly.precipitation_probability[i] > 0 && <div class="small" style={{ color: '#0a84ff' }}>{w.hourly.precipitation_probability[i]}%</div>}
              </div>
            ))}
          </div>

          <h3>{t('next5d')}</h3>
          <ul class="list compact">
            {w.daily.time.map((d, i) => (
              <li key={d}>
                <span style={{ width: 36 }}>{dayName(d)}</span>
                <span style={{ fontSize: 20 }}>{wmo(w.daily.weather_code[i]).icon}</span>
                <div class="grow small muted">
                  {w.daily.precipitation_probability_max[i]}% · {w.daily.precipitation_sum[i]} mm · {Math.round(w.daily.wind_speed_10m_max[i])}/{Math.round(w.daily.wind_gusts_10m_max[i])} km/h
                </div>
                <b style={{ fontVariantNumeric: 'tabular-nums' }}>{Math.round(w.daily.temperature_2m_min[i])}° / {Math.round(w.daily.temperature_2m_max[i])}°</b>
              </li>
            ))}
          </ul>
          <p class="muted small">{t('weatherSource')} · {new Date(w.fetchedAt).toLocaleTimeString(lang === 'hu' ? 'hu-HU' : 'en-GB', { hour: '2-digit', minute: '2-digit' })}</p>
        </>
      )}
    </Sheet>
  );
}
