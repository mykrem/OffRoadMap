import type { Coord } from './db';

export type BBox = [number, number, number, number];

export function haversine(a: [number, number], b: [number, number]) {
  const R = 6371008.8;
  const toRad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * toRad;
  const dLon = (b[0] - a[0]) * toRad;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * toRad) * Math.cos(b[1] * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

export interface TrackStats {
  distance: number;
  duration: number;
  ascent: number;
  descent: number;
  minEle: number | null;
  maxEle: number | null;
}

export function trackStats(coords: Coord[]): TrackStats {
  let distance = 0;
  let ascent = 0;
  let descent = 0;
  let minEle: number | null = null;
  let maxEle: number | null = null;
  let refEle: number | null = null;
  for (let i = 0; i < coords.length; i++) {
    const c = coords[i];
    if (i > 0) distance += haversine([coords[i - 1][0], coords[i - 1][1]], [c[0], c[1]]);
    const ele = c[2];
    if (ele != null) {
      minEle = minEle == null ? ele : Math.min(minEle, ele);
      maxEle = maxEle == null ? ele : Math.max(maxEle, ele);
      // hysteresis to ignore GPS altitude noise
      if (refEle == null) refEle = ele;
      else if (ele - refEle >= 5) { ascent += ele - refEle; refEle = ele; }
      else if (refEle - ele >= 5) { descent += refEle - ele; refEle = ele; }
    }
  }
  const times = coords.map((c) => c[3]).filter((t): t is number => t != null);
  const duration = times.length > 1 ? times[times.length - 1] - times[0] : 0;
  return { distance, duration, ascent, descent, minEle, maxEle };
}

export function coordsBBox(coords: [number, number][]): BBox {
  const b: BBox = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of coords) {
    b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y);
    b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y);
  }
  return b;
}

export function tileBounds(z: number, x: number, y: number): BBox {
  const n = 2 ** z;
  const lon = (xx: number) => (xx / n) * 360 - 180;
  const lat = (yy: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * yy) / n))) * 180) / Math.PI;
  return [lon(x), lat(y + 1), lon(x + 1), lat(y)];
}

export const intersects = (a: BBox, b: BBox) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
export const contains = (outer: BBox, inner: BBox) =>
  outer[0] <= inner[0] && outer[1] <= inner[1] && outer[2] >= inner[2] && outer[3] >= inner[3];

export function fmtCoord(lat: number, lon: number) {
  return `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
}
