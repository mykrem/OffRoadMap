/**
 * Direction the user is facing / travelling, for the compass.
 * - Moving (> ~5 km/h with a GPS course): the GPS course over ground – reliable in a car,
 *   not affected by the vehicle's metal or magnets.
 * - Standing still: the phone's magnetic compass (DeviceOrientation). iOS asks for permission,
 *   which must be requested from a tap.
 */
import { createStore, position } from './uistate';

export type HeadingSource = 'gps' | 'compass';
export interface Heading { deg: number; source: HeadingSource; accuracy: number | null; at: number }

export const heading = createStore<Heading | null>(null);
/** 'off' → not started, 'on' → listening, 'denied' / 'unsupported' → only GPS course. */
export const compassState = createStore<'off' | 'on' | 'denied' | 'unsupported'>('off');

const MOVING_SPEED = 1.4; // m/s
const GPS_FRESH = 5000;
let lastGps = 0;

function screenAngle() {
  const a = (screen.orientation && typeof screen.orientation.angle === 'number') ? screen.orientation.angle : (window as any).orientation;
  return Number(a) || 0;
}

const norm = (d: number) => ((d % 360) + 360) % 360;

// light smoothing so the cone and the map do not jitter (shortest way round 0/360)
function smooth(prev: number | undefined, next: number, k: number) {
  if (prev === undefined) return next;
  const diff = ((next - prev + 540) % 360) - 180;
  return norm(prev + diff * k);
}

function onOrientation(e: DeviceOrientationEvent & { webkitCompassHeading?: number; webkitCompassAccuracy?: number }) {
  if (Date.now() - lastGps < GPS_FRESH) return; // moving: GPS course wins
  let deg: number | null = null;
  let acc: number | null = null;
  if (typeof e.webkitCompassHeading === 'number' && !Number.isNaN(e.webkitCompassHeading)) {
    // iOS: already clockwise from north, relative to the top of the device in portrait
    deg = e.webkitCompassHeading + screenAngle();
    acc = typeof e.webkitCompassAccuracy === 'number' && e.webkitCompassAccuracy >= 0 ? e.webkitCompassAccuracy : null;
  } else if (e.absolute && typeof e.alpha === 'number') {
    // Android (deviceorientationabsolute): alpha is counter-clockwise from north
    deg = 360 - e.alpha + screenAngle();
  }
  if (deg === null) return;
  const prev = heading.get();
  heading.set({ deg: smooth(prev?.source === 'compass' ? prev.deg : undefined, norm(deg), 0.35), source: 'compass', accuracy: acc, at: Date.now() });
}

position.subscribe(() => {
  const p = position.get();
  const h = p?.coords.heading;
  if (!p || h == null || Number.isNaN(h) || (p.coords.speed ?? 0) < MOVING_SPEED) return;
  lastGps = Date.now();
  heading.set({ deg: norm(h), source: 'gps', accuracy: null, at: lastGps });
});

/** Start the magnetic compass. Call from a tap (iOS permission prompt). */
export async function startCompass(): Promise<boolean> {
  if (compassState.get() === 'on') return true;
  const DOE = (window as any).DeviceOrientationEvent;
  if (!DOE) { compassState.set('unsupported'); return false; }
  if (typeof DOE.requestPermission === 'function') {
    try {
      if ((await DOE.requestPermission()) !== 'granted') { compassState.set('denied'); return false; }
    } catch { compassState.set('denied'); return false; }
  }
  const w: Window = window;
  const absolute = 'ondeviceorientationabsolute' in window;
  if (absolute) w.addEventListener('deviceorientationabsolute', onOrientation as EventListener);
  else w.addEventListener('deviceorientation', onOrientation as EventListener);
  compassState.set('on');
  return true;
}

export function stopCompass() {
  window.removeEventListener('deviceorientationabsolute', onOrientation as EventListener);
  window.removeEventListener('deviceorientation', onOrientation as EventListener);
  if (compassState.get() === 'on') compassState.set('off');
}

const DIRS_HU = ['É', 'ÉK', 'K', 'DK', 'D', 'DNy', 'Ny', 'ÉNy'];
const DIRS_EN = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export const cardinal = (deg: number, hu: boolean) => (hu ? DIRS_HU : DIRS_EN)[Math.round(norm(deg) / 45) % 8];
