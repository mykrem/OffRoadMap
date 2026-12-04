/** Route planner actions (state lives in uistate.planner, the map draws it). */
import { computeLeg, straightLeg, type LonLat, type RouteOptions } from './router';
import { planner } from './uistate';
import { saveTrack } from './store';
import type { Coord } from './db';

export const plannerOptions: RouteOptions = { vehicle: '4x4', preferDirt: true, avoidHard: false, legalOnly: true };

let gen = 0;

async function legFor(a: LonLat, b: LonLat) {
  return planner.get().mode === 'straight' ? straightLeg(a, b) : computeLeg(a, b, plannerOptions);
}

export function startPlanner() {
  planner.set({ ...planner.get(), active: true });
}

export function stopPlanner() {
  gen++;
  planner.set({ active: false, points: [], legs: [], mode: planner.get().mode, busy: false });
}

export async function addPlannerPoint(p: LonLat) {
  const st = planner.get();
  const points = [...st.points, p];
  if (points.length === 1) { planner.set({ ...st, points }); return; }
  const my = ++gen;
  planner.set({ ...st, points, busy: true });
  const leg = await legFor(points[points.length - 2], p);
  if (my !== gen) return;
  const cur = planner.get();
  planner.set({ ...cur, legs: [...cur.legs, leg], busy: false });
}

export function undoPlannerPoint() {
  gen++;
  const st = planner.get();
  planner.set({ ...st, points: st.points.slice(0, -1), legs: st.legs.slice(0, Math.max(0, st.points.length - 2)), busy: false });
}

export function clearPlanner() {
  gen++;
  planner.set({ ...planner.get(), points: [], legs: [], busy: false });
}

export function setPlannerMode(mode: 'route' | 'straight') {
  planner.set({ ...planner.get(), mode });
}

/** Recompute all legs (after changing the vehicle / options, or reversing). */
export async function recomputePlanner(points = planner.get().points) {
  const my = ++gen;
  planner.set({ ...planner.get(), points, legs: [], busy: points.length > 1 });
  const legs = [];
  for (let i = 1; i < points.length; i++) {
    legs.push(await legFor(points[i - 1], points[i]));
    if (my !== gen) return;
    planner.set({ ...planner.get(), legs: [...legs] });
  }
  planner.set({ ...planner.get(), busy: false });
}

export function reversePlanner() {
  return recomputePlanner([...planner.get().points].reverse());
}

export function plannerTotals() {
  const st = planner.get();
  const length = st.legs.reduce((s, l) => s + l.length, 0);
  let ascent = 0;
  for (const l of st.legs) {
    for (let i = 1; i < l.coords.length; i++) {
      const a = l.coords[i - 1][2], b = l.coords[i][2];
      if (a != null && b != null && b > a) ascent += b - a;
    }
  }
  return { length, ascent, offline: st.legs.some((l) => l.source === 'offline'), straight: st.legs.some((l) => l.source === 'straight') };
}

export async function savePlannedRoute(name: string) {
  const st = planner.get();
  const coords: Coord[] = [];
  for (const l of st.legs) {
    for (const c of l.coords) {
      const last = coords[coords.length - 1];
      if (last && last[0] === c[0] && last[1] === c[1]) continue;
      coords.push([c[0], c[1], c[2], null]);
    }
  }
  if (coords.length < 2) return null;
  return saveTrack({ name, createdAt: Date.now(), coords, source: 'planned', visible: true });
}

/** Join one of my own tracks into the plan: route to its start, then follow it. */
export async function appendTrack(coords: Coord[], reverse = false) {
  if (coords.length < 2) return;
  const c = reverse ? [...coords].reverse() : coords;
  const start: LonLat = [c[0][0], c[0][1]];
  const end: LonLat = [c[c.length - 1][0], c[c.length - 1][1]];
  const st = planner.get();
  const my = ++gen;
  const legs = [...st.legs];
  const points = [...st.points];
  if (points.length) {
    planner.set({ ...st, busy: true });
    legs.push(await legFor(points[points.length - 1], start));
    if (my !== gen) return;
  }
  points.push(start);
  let length = 0;
  for (let i = 1; i < c.length; i++) {
    const dx = (c[i][0] - c[i - 1][0]) * 111320 * Math.cos((c[i][1] * Math.PI) / 180);
    const dy = (c[i][1] - c[i - 1][1]) * 111320;
    length += Math.hypot(dx, dy);
  }
  legs.push({ coords: c.map((x) => [x[0], x[1], x[2]] as [number, number, number | null]), source: 'track', length });
  points.push(end);
  planner.set({ ...planner.get(), active: true, points, legs, busy: false });
}
