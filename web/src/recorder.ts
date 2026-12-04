import { useEffect, useState } from 'preact/hooks';
import { getMeta, setMeta, type Coord } from './db';
import { haversine, trackStats } from './geo';

export type RecState = 'idle' | 'recording' | 'paused';

interface Persisted { state: RecState; coords: Coord[]; startedAt: number }

/** GPS track recorder. The track in progress survives reloads (stored in IndexedDB). */
class Recorder {
  state: RecState = 'idle';
  coords: Coord[] = [];
  startedAt = 0;
  last: GeolocationPosition | null = null;
  error = '';
  private watchId: number | null = null;
  private wakeLock: WakeLockSentinel | null = null;
  private listeners = new Set<() => void>();
  private saveTimer: number | undefined;
  version = 0;

  constructor() {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.state === 'recording') this.acquireWakeLock();
    });
  }

  subscribe(fn: () => void) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  private emit() { this.version++; for (const l of this.listeners) l(); }

  async restore() {
    const saved = await getMeta<Persisted | null>('recording', null);
    if (saved && saved.state !== 'idle') {
      this.coords = saved.coords;
      this.startedAt = saved.startedAt;
      this.state = 'paused';
      this.emit();
    }
  }

  private persist(now = false) {
    clearTimeout(this.saveTimer);
    const run = () => setMeta('recording', { state: this.state, coords: this.coords, startedAt: this.startedAt } satisfies Persisted);
    if (now) run(); else this.saveTimer = window.setTimeout(run, 3000);
  }

  private async acquireWakeLock() {
    try { this.wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* not supported */ }
  }

  private startWatch() {
    if (!('geolocation' in navigator)) { this.error = 'no-geolocation'; return; }
    this.watchId = navigator.geolocation.watchPosition(
      (pos) => this.onPosition(pos),
      (err) => { this.error = err.code === err.PERMISSION_DENIED ? 'denied' : err.message; this.emit(); },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 30_000 },
    );
    this.acquireWakeLock();
  }

  private stopWatch() {
    if (this.watchId != null) navigator.geolocation.clearWatch(this.watchId);
    this.watchId = null;
    this.wakeLock?.release().catch(() => {});
    this.wakeLock = null;
  }

  private onPosition(pos: GeolocationPosition) {
    this.last = pos;
    this.error = '';
    if (this.state !== 'recording') { this.emit(); return; }
    const { longitude, latitude, altitude, accuracy } = pos.coords;
    if (accuracy > 50) { this.emit(); return; }
    const prev = this.coords[this.coords.length - 1];
    const c: Coord = [longitude, latitude, altitude ?? null, pos.timestamp];
    if (prev) {
      const d = haversine([prev[0], prev[1]], [c[0], c[1]]);
      const dt = pos.timestamp - (prev[3] || 0);
      // drop jitter while standing still
      if (d < Math.max(3, accuracy * 0.5) && dt < 30_000) { this.emit(); return; }
    }
    this.coords.push(c);
    this.persist();
    this.emit();
  }

  start() {
    this.coords = [];
    this.startedAt = Date.now();
    this.state = 'recording';
    this.startWatch();
    this.persist(true);
    this.emit();
  }

  pause() {
    this.state = 'paused';
    this.stopWatch();
    this.persist(true);
    this.emit();
  }

  resume() {
    this.state = 'recording';
    this.startWatch();
    this.persist(true);
    this.emit();
  }

  /** Stops and returns the recorded coordinates. */
  stop(): Coord[] {
    const coords = this.coords;
    this.stopWatch();
    this.state = 'idle';
    this.coords = [];
    setMeta('recording', null);
    this.emit();
    return coords;
  }

  stats() { return trackStats(this.coords); }
}

export const recorder = new Recorder();

export function useRecorder() {
  const [, set] = useState(0);
  useEffect(() => recorder.subscribe(() => set(recorder.version)), []);
  return recorder;
}
