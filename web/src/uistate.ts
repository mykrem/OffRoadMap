import { useEffect, useState } from 'preact/hooks';
import type { Feature } from 'geojson';
import type { Leg } from './router';

/** Small observable store for map tools shared between the map and the panels. */
export function createStore<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(v: T) { value = v; for (const l of listeners) l(); },
    subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
  };
}

export function useStoreValue<T>(s: { get: () => T; subscribe: (fn: () => void) => () => void }) {
  const [v, setV] = useState(s.get());
  useEffect(() => s.subscribe(() => setV(s.get())), []);
  return v;
}

/** Last known GPS position (from the locate button or the recorder). */
export const position = createStore<GeolocationPosition | null>(null);

/** Distance measuring tool. */
export const measure = createStore<{ active: boolean; points: [number, number][] }>({ active: false, points: [] });

/** Waypoint / place to navigate to (straight-line bearing and distance). */
export const navTarget = createStore<{ name: string; lon: number; lat: number } | null>(null);

/** Feature highlighted from the Discover list. */
export const highlight = createStore<Feature | null>(null);

export function bearing(from: [number, number], to: [number, number]) {
  const r = Math.PI / 180;
  const y = Math.sin((to[0] - from[0]) * r) * Math.cos(to[1] * r);
  const x = Math.cos(from[1] * r) * Math.sin(to[1] * r) - Math.sin(from[1] * r) * Math.cos(to[1] * r) * Math.cos((to[0] - from[0]) * r);
  return (Math.atan2(y, x) / r + 360) % 360;
}

/** Route planner state. */
export interface PlannerState {
  active: boolean;
  points: [number, number][];
  legs: Leg[];
  mode: 'route' | 'straight';
  busy: boolean;
}
export const planner = createStore<PlannerState>({ active: false, points: [], legs: [], mode: 'route', busy: false });

/** Live positions of group members. */
export interface MemberPosition {
  userId: string; username: string; groups: string[];
  lat: number; lon: number; heading: number | null; speed: number | null; updatedAt: number;
}
export const members = createStore<MemberPosition[]>([]);

/** Car mode (big buttons, follow + heading-up). */
export const carMode = createStore<boolean>(false);

/** GPS button mode: not following / follow north-up / follow heading-up (map turns with you). */
export const locMode = createStore<'off' | 'follow' | 'heading'>('off');
