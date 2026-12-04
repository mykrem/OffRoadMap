/**
 * Route planner: online via BRouter on the Pi, offline in the phone from the downloaded vector tiles.
 *
 * Offline routing builds a small road graph from the z12–14 tiles of the "offroad" overlay
 * (tracks, with access + difficulty tags) and the basemap "roads" layer (paved network),
 * then runs A*. Vertices are on the global tile grid, so roads continue across tile edges;
 * dangling ends are snapped onto nearby segments to recover T-junctions lost to simplification.
 */
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { api, ApiError } from './api';
import { getTile } from './offline';
import { haversine } from './geo';
import type { Vehicle } from './mapstyle';

export type LonLat = [number, number];
export interface RouteOptions { vehicle: Vehicle; preferDirt: boolean; avoidHard: boolean; legalOnly: boolean }
export interface Leg { coords: [number, number, number | null][]; source: 'online' | 'offline' | 'straight' | 'track'; length: number; error?: string }

const ILLEGAL = new Set(['no', 'private', 'forestry', 'agricultural', 'military', 'discouraged', 'use_sidepath', 'delivery']);
const PAVED = new Set(['paved', 'asphalt', 'concrete', 'concrete:plates', 'concrete:lanes', 'paving_stones', 'sett', 'chipseal']);
const NARROW = new Set(['path', 'bridleway', 'footway', 'cycleway', 'steps', 'pedestrian', 'byway']);

function lineLength(c: [number, number, ...unknown[]][]) {
  let d = 0;
  for (let i = 1; i < c.length; i++) d += haversine([c[i - 1][0], c[i - 1][1]], [c[i][0], c[i][1]]);
  return d;
}

export function straightLeg(a: LonLat, b: LonLat, error?: string): Leg {
  return { coords: [[a[0], a[1], null], [b[0], b[1], null]], source: 'straight', length: haversine(a, b), error };
}

export async function computeLeg(a: LonLat, b: LonLat, opt: RouteOptions): Promise<Leg> {
  let onlineError: string | undefined;
  if (navigator.onLine) {
    try {
      const vehicle = opt.vehicle === 'moto' ? 'moto' : opt.vehicle === 'atv' ? 'atv' : '4x4';
      const r = await api<{ coordinates: [number, number, number?][]; length: number | null }>('/api/route', {
        body: { points: [a, b], vehicle, preferDirt: opt.preferDirt, avoidHard: opt.avoidHard },
      });
      const coords = r.coordinates.map((c) => [c[0], c[1], c[2] ?? null] as [number, number, number | null]);
      return { coords, source: 'online', length: r.length ?? lineLength(coords) };
    } catch (err) {
      onlineError = err instanceof ApiError ? err.code : String(err);
    }
  }
  try {
    const coords = await offlineRoute(a, b, opt);
    if (coords) return { coords: coords.map((c) => [c[0], c[1], null]), source: 'offline', length: lineLength(coords) };
    return straightLeg(a, b, 'no_route');
  } catch (err) {
    return straightLeg(a, b, (err as Error).message || onlineError);
  }
}

// ------------------------------------------------------------------ offline graph
const EXTENT = 4096;

function lonLatToWorld(lon: number, lat: number, z: number): [number, number] {
  const n = 2 ** z * EXTENT;
  const x = ((lon + 180) / 360) * n;
  const s = Math.sin((lat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
  return [x, y];
}

function worldToLonLat(x: number, y: number, z: number): LonLat {
  const n = 2 ** z * EXTENT;
  const lon = (x / n) * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  return [lon, lat];
}

/** Liang–Barsky clip of a segment to a box; null if outside. */
function clip(x0: number, y0: number, x1: number, y1: number, minX: number, minY: number, maxX: number, maxY: number) {
  let t0 = 0, t1 = 1;
  const dx = x1 - x0, dy = y1 - y0;
  const p = [-dx, dx, -dy, dy];
  const q = [x0 - minX, maxX - x0, y0 - minY, maxY - y0];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) { if (q[i] < 0) return null; continue; }
    const r = q[i] / p[i];
    if (p[i] < 0) { if (r > t1) return null; if (r > t0) t0 = r; }
    else { if (r < t0) return null; if (r < t1) t1 = r; }
  }
  return [x0 + t0 * dx, y0 + t0 * dy, x0 + t1 * dx, y0 + t1 * dy];
}

class Graph {
  xs: number[] = [];
  ys: number[] = [];
  adj: { to: number; w: number }[][] = [];
  segs: [number, number, number][] = []; // a, b, cost factor
  private ids = new Map<string, number>();
  constructor(public z: number, public metersPerUnit: number) {}

  node(x: number, y: number) {
    // snap to a 2-unit grid (≈ 1–2 m at z14) so tile-edge points from both tiles meet
    const gx = Math.round(x / 2) * 2, gy = Math.round(y / 2) * 2;
    const key = `${gx},${gy}`;
    let id = this.ids.get(key);
    if (id == null) {
      id = this.xs.length;
      this.ids.set(key, id);
      this.xs.push(gx); this.ys.push(gy); this.adj.push([]);
    }
    return id;
  }

  edge(a: number, b: number, factor: number, record = true) {
    if (a === b) return;
    const d = Math.hypot(this.xs[a] - this.xs[b], this.ys[a] - this.ys[b]) * this.metersPerUnit;
    this.adj[a].push({ to: b, w: d * factor });
    this.adj[b].push({ to: a, w: d * factor });
    if (record) this.segs.push([a, b, factor]);
  }

  private grid: Map<string, number[]> | null = null;
  private static CELL = 128;

  /** Spatial grid over the recorded segments (call once all tiles are loaded). */
  index() {
    const C = Graph.CELL;
    const grid = new Map<string, number[]>();
    this.segs.forEach(([a, b], i) => {
      const x0 = Math.floor(Math.min(this.xs[a], this.xs[b]) / C), x1 = Math.floor(Math.max(this.xs[a], this.xs[b]) / C);
      const y0 = Math.floor(Math.min(this.ys[a], this.ys[b]) / C), y1 = Math.floor(Math.max(this.ys[a], this.ys[b]) / C);
      for (let cx = x0; cx <= x1; cx++) {
        for (let cy = y0; cy <= y1; cy++) {
          const k = `${cx},${cy}`;
          const list = grid.get(k);
          if (list) list.push(i); else grid.set(k, [i]);
        }
      }
    });
    this.grid = grid;
  }

  private candidates(x: number, y: number, r: number): Iterable<number> {
    if (!this.grid) return this.segs.keys();
    const C = Graph.CELL;
    const out = new Set<number>();
    for (let cx = Math.floor((x - r) / C); cx <= Math.floor((x + r) / C); cx++) {
      for (let cy = Math.floor((y - r) / C); cy <= Math.floor((y + r) / C); cy++) {
        for (const i of this.grid.get(`${cx},${cy}`) || []) out.add(i);
      }
    }
    return out;
  }

  /** Nearest point on any segment to (x, y): returns segment index and the projected point. */
  nearest(x: number, y: number, maxDist: number, exclude?: number) {
    let best = -1, bx = 0, by = 0, bd = maxDist * maxDist;
    for (const i of this.candidates(x, y, maxDist)) {
      const [a, b] = this.segs[i];
      if (a === exclude || b === exclude) continue;
      const ax = this.xs[a], ay = this.ys[a], dx = this.xs[b] - ax, dy = this.ys[b] - ay;
      if (Math.min(ax, ax + dx) - maxDist > x || Math.max(ax, ax + dx) + maxDist < x) continue;
      if (Math.min(ay, ay + dy) - maxDist > y || Math.max(ay, ay + dy) + maxDist < y) continue;
      const ll = dx * dx + dy * dy || 1e-9;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / ll));
      const px = ax + t * dx, py = ay + t * dy;
      const d = (px - x) ** 2 + (py - y) ** 2;
      if (d < bd) { bd = d; best = i; bx = px; by = py; }
    }
    return best < 0 ? null : { seg: best, x: bx, y: by };
  }

  /** Insert a node on a segment and connect it to both ends. */
  split(seg: number, x: number, y: number) {
    const [a, b, f] = this.segs[seg];
    const n = this.node(x, y);
    this.edge(a, n, f, false);
    this.edge(n, b, f, false);
    return n;
  }
}

function costFactor(p: Record<string, unknown>, layer: 'offroad' | 'roads', opt: RouteOptions): number | null {
  const s = (k: string) => (p[k] == null ? '' : String(p[k]));
  if (layer === 'roads') {
    const kind = s('kind');
    const detail = s('kind_detail');
    if (kind === 'path' || NARROW.has(detail) || detail === 'track' || kind === 'rail' || kind === 'ferry') return null;
    const base = kind === 'highway' ? 1 : kind === 'major_road' ? 1.05 : kind === 'minor_road' ? 1.2 : 1.4;
    return opt.preferDirt ? base * 1.6 : base;
  }
  const highway = s('highway');
  const narrow = NARROW.has(highway);
  const vtag = opt.vehicle === 'moto' ? s('motorcycle') : opt.vehicle === 'atv' ? s('atv') || s('ohv') : s('motorcar');
  const access = vtag || s('motor_vehicle') || s('vehicle') || s('access');
  if (narrow && opt.vehicle !== 'moto' && opt.vehicle !== 'atv' && !['yes', 'permissive', 'designated'].includes(s('motorcar') || s('motor_vehicle'))) return null;
  if (opt.legalOnly && ILLEGAL.has(access)) return null;
  const tt = s('tracktype');
  const sm = s('smoothness');
  let difficulty = 0;
  if (['very_horrible', 'impassable'].includes(sm)) difficulty = 3;
  else if (['yes', 'recommended'].includes(s('4wd_only')) || tt === 'grade5' || ['very_bad', 'horrible'].includes(sm)) difficulty = 2;
  else if (['grade3', 'grade4'].includes(tt) || sm === 'bad' || narrow) difficulty = 1;
  const paved = PAVED.has(s('surface'));
  let f = paved ? 1.15 : [1.25, 1.6, 2.4, 4][difficulty];
  if (opt.avoidHard) f *= [1, 1.2, 4, 20][difficulty];
  if (paved && opt.preferDirt) f *= 1.5;
  if (!ILLEGAL.has(access) && access) f *= 0.95;
  return f;
}

async function buildGraph(a: LonLat, b: LonLat, opt: RouteOptions) {
  const dist = haversine(a, b);
  const pad = Math.max(0.25 * dist, 1500);
  const dLat = pad / 111320;
  const dLon = pad / (111320 * Math.cos(((a[1] + b[1]) / 2) * Math.PI / 180));
  const bbox = [Math.min(a[0], b[0]) - dLon, Math.min(a[1], b[1]) - dLat, Math.max(a[0], b[0]) + dLon, Math.max(a[1], b[1]) + dLat];
  let z = 14;
  let tiles: [number, number][] = [];
  for (; z >= 11; z--) {
    const [x0, y1] = lonLatToWorld(bbox[0], bbox[1], z).map((v) => Math.floor(v / EXTENT));
    const [x1, y0] = lonLatToWorld(bbox[2], bbox[3], z).map((v) => Math.floor(v / EXTENT));
    tiles = [];
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) tiles.push([x, y]);
    if (tiles.length <= 160) break;
  }
  if (tiles.length > 160) throw new Error('too_far');
  const lat = (a[1] + b[1]) / 2;
  const mpu = (40075016.7 * Math.cos((lat * Math.PI) / 180)) / (2 ** z * EXTENT);
  const g = new Graph(z, mpu);
  let anyData = false;
  for (const [tx, ty] of tiles) {
    for (const layer of ['offroad', 'basemap'] as const) {
      const buf = await getTile(layer, z, tx, ty);
      if (!buf || !buf.byteLength) continue;
      const vt = new VectorTile(new PbfReader(new Uint8Array(buf)));
      const vl = vt.layers[layer === 'offroad' ? 'offroad' : 'roads'];
      if (!vl) continue;
      anyData = true;
      const scale = EXTENT / vl.extent;
      const ox = tx * EXTENT, oy = ty * EXTENT;
      for (let i = 0; i < vl.length; i++) {
        const f = vl.feature(i);
        if (f.type !== 2) continue;
        const factor = costFactor(f.properties, layer === 'offroad' ? 'offroad' : 'roads', opt);
        if (factor == null) continue;
        for (const line of f.loadGeometry()) {
          for (let k = 1; k < line.length; k++) {
            const c = clip(
              ox + line[k - 1].x * scale, oy + line[k - 1].y * scale, ox + line[k].x * scale, oy + line[k].y * scale,
              ox, oy, ox + EXTENT, oy + EXTENT,
            );
            if (!c) continue;
            g.edge(g.node(c[0], c[1]), g.node(c[2], c[3]), factor);
          }
        }
      }
    }
  }
  if (!anyData) throw new Error('no_offline_data');
  g.index();
  // reconnect dangling ends (T-junctions lost to tile simplification), within ~12 m
  const snap = 12 / mpu;
  const nodeCount = g.xs.length;
  for (let n = 0; n < nodeCount; n++) {
    if (g.adj[n].length !== 1) continue;
    const hit = g.nearest(g.xs[n], g.ys[n], snap, n);
    if (!hit) continue;
    const [sa, sb] = g.segs[hit.seg];
    if (sa === g.adj[n][0].to || sb === g.adj[n][0].to) continue;
    const m = g.split(hit.seg, hit.x, hit.y);
    g.edge(n, m, 1.5, false);
  }
  return g;
}

/** A* with a binary heap. */
function astar(g: Graph, s: number, t: number, minFactor: number): number[] | null {
  const n = g.xs.length;
  const dist = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const heap: [number, number][] = [];
  const push = (item: [number, number]) => {
    heap.push(item);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  const h = (i: number) => Math.hypot(g.xs[i] - g.xs[t], g.ys[i] - g.ys[t]) * g.metersPerUnit * minFactor;
  dist[s] = 0;
  push([h(s), s]);
  while (heap.length) {
    const [, u] = pop();
    if (u === t) break;
    for (const e of g.adj[u]) {
      const nd = dist[u] + e.w;
      if (nd < dist[e.to]) {
        dist[e.to] = nd;
        prev[e.to] = u;
        push([nd + h(e.to), e.to]);
      }
    }
  }
  if (!Number.isFinite(dist[t])) return null;
  const path: number[] = [];
  for (let v = t; v !== -1; v = prev[v]) path.push(v);
  return path.reverse();
}

export async function offlineRoute(a: LonLat, b: LonLat, opt: RouteOptions): Promise<LonLat[] | null> {
  const g = await buildGraph(a, b, opt);
  const maxSnap = 600 / g.metersPerUnit;
  const attach = (p: LonLat) => {
    const [x, y] = lonLatToWorld(p[0], p[1], g.z);
    const hit = g.nearest(x, y, maxSnap);
    return hit ? g.split(hit.seg, hit.x, hit.y) : null;
  };
  const s = attach(a);
  const t = attach(b);
  if (s == null || t == null) throw new Error('no_road_nearby');
  const path = astar(g, s, t, 1);
  if (!path) return null;
  const coords = path.map((i) => worldToLonLat(g.xs[i], g.ys[i], g.z));
  return [a, ...coords, b];
}
