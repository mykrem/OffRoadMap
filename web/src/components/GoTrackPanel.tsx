import { fmtDistance, t } from '../i18n';
import { heading } from '../heading';
import { haversine } from '../geo';
import { useStore } from '../store';
import { bearing, navTarget, position, useStoreValue } from '../uistate';
import { geolocateControl } from './MapView';
import { RecordPanel } from './RecordPanel';
import { Sheet } from './ui';

const DIRS_HU = ['É', 'ÉK', 'K', 'DK', 'D', 'DNy', 'Ny', 'ÉNy'];
const DIRS_EN = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export const compassDir = (deg: number, hu: boolean) => (hu ? DIRS_HU : DIRS_EN)[Math.round(deg / 45) % 8];

export function startNavigation(target: { name: string; lon: number; lat: number }) {
  navTarget.set(target);
  // make sure we get position updates
  if (!position.get()) geolocateControl?.trigger();
}

export function GoTrackPanel(props: { onClose: () => void }) {
  const { waypoints } = useStore();
  const target = useStoreValue(navTarget);

  return (
    <Sheet title={t('navGo')} onClose={props.onClose}>
      <RecordPanel embedded onClose={props.onClose} />
      <section>
        <h3>🧭 {t('navigateTo')}</h3>
        {target ? (
          <div class="row">
            <b class="grow">{target.name}</b>
            <button class="btn danger" onClick={() => navTarget.set(null)}>{t('stopNav')}</button>
          </div>
        ) : (
          <select value="" onChange={(e) => {
            const w = waypoints.find((x) => x.id === (e.target as HTMLSelectElement).value);
            if (w) startNavigation({ name: w.data.name, lon: w.data.lon, lat: w.data.lat });
          }}>
            <option value="">{t('chooseTarget')}</option>
            {waypoints.map((w) => <option value={w.id}>{w.data.name}</option>)}
          </select>
        )}
      </section>
    </Sheet>
  );
}

/** Distance / direction to the navigation target, shown over the map. */
export function NavHud(props: { hu: boolean }) {
  const target = useStoreValue(navTarget);
  const pos = useStoreValue(position);
  const head = useStoreValue(heading);
  if (!target) return null;
  if (!pos) return <div class="hud nav">🧭 {target.name} · …</div>;
  const here: [number, number] = [pos.coords.longitude, pos.coords.latitude];
  const d = haversine(here, [target.lon, target.lat]);
  const b = bearing(here, [target.lon, target.lat]);
  return (
    <div class="hud nav">
      <span class="arrow" style={{ transform: `rotate(${(head && Date.now() - head.at < 15000 ? b - head.deg : b) - 90}deg)` }}>➤</span>
      <span class="nav-name">{target.name}</span>
      <b>{fmtDistance(d)}</b>
      <span>{compassDir(b, props.hu)} {Math.round(b)}°</span>
      <button onClick={() => navTarget.set(null)}>✕</button>
    </div>
  );
}
