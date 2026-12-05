import { useEffect } from 'preact/hooks';
import { fmtDistance, lang, t } from '../i18n';
import { fmtCoord, haversine } from '../geo';
import { cardinal, compassState, heading, startCompass } from '../heading';
import { bearing, navTarget, position, useStoreValue } from '../uistate';
import { geolocateControl } from './MapView';
import { Sheet } from './ui';

const LABELS_HU = ['É', 'K', 'D', 'Ny'];
const LABELS_EN = ['N', 'E', 'S', 'W'];

/** Compass rose: ticks every 5°, numbers every 30°, rotates so the heading is at the top. */
function Rose(props: { deg: number | null; target: number | null }) {
  const hu = lang === 'hu';
  const r = 120;
  const ticks = [];
  for (let a = 0; a < 360; a += 5) {
    const major = a % 30 === 0;
    const len = a % 90 === 0 ? 16 : major ? 12 : 6;
    ticks.push(<line x1="0" y1={-r} x2="0" y2={-r + len} stroke="currentColor" stroke-width={major ? 2 : 1} opacity={major ? 0.9 : 0.45} transform={`rotate(${a})`} />);
    if (major && a % 90 !== 0) {
      ticks.push(<text x="0" y={-r + 30} text-anchor="middle" font-size="12" fill="currentColor" opacity="0.6" transform={`rotate(${a})`}>{a}</text>);
    }
  }
  const labels = (hu ? LABELS_HU : LABELS_EN).map((l, i) => (
    <text x="0" y={-r + 38} text-anchor="middle" font-size="19" font-weight="700" fill={i === 0 ? '#ff3b30' : 'currentColor'} transform={`rotate(${i * 90})`}>{l}</text>
  ));
  return (
    <div class="compass-rose">
      <svg class="rose" width="260" height="260" viewBox="-130 -130 260 260" style={{ transform: `rotate(${-(props.deg ?? 0)}deg)` }}>
        <circle r={r + 6} fill="var(--surface)" />
        {ticks}
        {labels}
        {props.target !== null && (
          <g transform={`rotate(${props.target})`}>
            <path d={`M0 ${-r - 4} l8 14 h-16 z`} fill="#ff7a1a" />
          </g>
        )}
      </svg>
      <div class="lubber" />
      <div class="compass-readout">
        <div>
          <b>{props.deg === null ? '–' : `${Math.round(props.deg) % 360}°`}</b>
          <span>{props.deg === null ? '' : cardinal(props.deg, hu)}</span>
        </div>
      </div>
    </div>
  );
}

export function CompassPanel(props: { onClose: () => void }) {
  const h = useStoreValue(heading);
  const state = useStoreValue(compassState);
  const pos = useStoreValue(position);
  const target = useStoreValue(navTarget);

  useEffect(() => {
    // Android / desktop start without a prompt; iOS needs the button below
    if (!(window as any).DeviceOrientationEvent?.requestPermission) startCompass();
    if (!position.get()) geolocateControl?.trigger();
  }, []);

  const fresh = h && Date.now() - h.at < 15000 ? h : null;
  const here: [number, number] | null = pos ? [pos.coords.longitude, pos.coords.latitude] : null;
  const tb = here && target ? bearing(here, [target.lon, target.lat]) : null;
  const c = pos?.coords;

  return (
    <Sheet title={t('compassTitle')} onClose={props.onClose}>
      <Rose deg={fresh?.deg ?? null} target={tb} />
      <p class="compass-src muted small">
        {fresh ? (fresh.source === 'gps' ? t('sourceGps') : t('sourceCompass')) : t('compassWaiting')}
        {fresh?.accuracy != null && ` · ±${Math.round(fresh.accuracy)}°`}
      </p>
      {(state === 'off' || state === 'denied') && (
        <button class="btn primary" style={{ width: '100%' }} onClick={() => startCompass()}>{t('compassEnable')}</button>
      )}
      {state === 'denied' && <p class="error small">{t('compassDenied')}</p>}
      {state === 'unsupported' && <p class="muted small">{t('compassUnsupported')}</p>}

      <dl class="kv" style={{ marginTop: 14 }}>
        <dt>{t('coordinates')}</dt><dd>{c ? fmtCoord(c.latitude, c.longitude) : '–'}</dd>
        <dt>{t('elevation')}</dt><dd>{c?.altitude != null ? `${Math.round(c.altitude)} m` : '–'}</dd>
        <dt>{t('speed')}</dt><dd>{c?.speed != null ? `${Math.round(c.speed * 3.6)} km/h` : '–'}</dd>
        <dt>{t('accuracy')}</dt><dd>{c ? `±${Math.round(c.accuracy)} m` : '–'}</dd>
        {target && here && tb !== null && (
          <>
            <dt>{target.name}</dt>
            <dd>{fmtDistance(haversine(here, [target.lon, target.lat]))} · {cardinal(tb, lang === 'hu')} {Math.round(tb)}°</dd>
          </>
        )}
      </dl>
      <p class="muted small">{t('compassHint')}</p>
    </Sheet>
  );
}
