import { addProtocol } from 'maplibre-gl';
import { PMTiles, type Source, type RangeResponse } from 'pmtiles';
import { api } from './api';
import { idb, uuid, type OfflineRegion, type Pack } from './db';
import { contains, intersects, tileBounds, type BBox } from './geo';

/** pmtiles Source backed by a Blob stored in IndexedDB. */
class BlobSource implements Source {
  constructor(private key: string, private blob: Blob) {}
  getKey() { return this.key; }
  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    return { data: await this.blob.slice(offset, offset + length).arrayBuffer() };
  }
}

interface LoadedPack { id: string; layer: string; bounds: BBox; maxzoom: number; pm: PMTiles }
let packs: LoadedPack[] = [];
let tileVersion = '0';
const listeners = new Set<() => void>();

export function onPacksChanged(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function setTileVersion(v: number | string) { tileVersion = String(v); }

export async function loadPacks() {
  const all = await (await idb()).getAll('packs');
  packs = all.map((p) => ({
    id: p.id, layer: p.layer, bounds: p.bounds, maxzoom: p.maxzoom,
    pm: new PMTiles(new BlobSource(p.id, p.blob)),
  }));
  for (const l of listeners) l();
}

const EMPTY = { data: new ArrayBuffer(0) };

/**
 * orm://<layer>/<z>/<x>/<y>
 * 1. offline packs on the phone, 2. the server (cached by the service worker), 3. empty tile.
 */
export function registerTileProtocol() {
  addProtocol('orm', async (params, abort) => {
    const m = params.url.match(/^orm:\/\/(\w+)\/(\d+)\/(\d+)\/(\d+)/);
    if (!m) throw new Error(`bad tile url ${params.url}`);
    const layer = m[1];
    const z = +m[2], x = +m[3], y = +m[4];
    const tb = tileBounds(z, x, y);
    let covered = false;
    for (const p of packs) {
      if (p.layer !== layer || z > p.maxzoom || !intersects(tb, p.bounds)) continue;
      try {
        const r = await p.pm.getZxy(z, x, y, abort.signal);
        if (r?.data?.byteLength) return { data: r.data };
      } catch (err) {
        if (abort.signal.aborted) throw err;
      }
      if (contains(p.bounds, tb)) covered = true;
    }
    if (covered || !navigator.onLine) return EMPTY;
    try {
      const res = await fetch(`/tiles/${layer}/${z}/${x}/${y}?v=${tileVersion}`, { signal: abort.signal, credentials: 'same-origin' });
      if (res.status === 200) return { data: await res.arrayBuffer() };
    } catch (err) {
      if (abort.signal.aborted) throw err;
    }
    return EMPTY;
  });
}

// ------------------------------------------------------------------ regions
export async function listRegions(): Promise<OfflineRegion[]> {
  return (await (await idb()).getAll('regions')).sort((a, b) => b.createdAt - a.createdAt);
}

export interface PreparedPack { id: string; layer: string; source: string; bounds: BBox; maxzoom: number; size: number }

export function prepareRegion(bbox: BBox, maxzoom: number) {
  return api<{ packs: PreparedPack[] }>('/api/offline/prepare', { body: { bbox, maxzoom } });
}

async function fetchBlob(url: string, onBytes: (n: number) => void, signal?: AbortSignal): Promise<Blob> {
  const res = await fetch(url, { credentials: 'same-origin', signal });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
  const reader = res.body.getReader();
  const chunks: BlobPart[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    // copy into a Blob part right away so large downloads do not pile up as JS buffers
    chunks.push(new Blob([value]));
    onBytes(value.byteLength);
  }
  return new Blob(chunks, { type: 'application/octet-stream' });
}

export async function downloadRegion(
  name: string, bbox: BBox, maxzoom: number, prepared: PreparedPack[],
  onProgress: (done: number, total: number) => void, signal?: AbortSignal,
) {
  const total = prepared.reduce((s, p) => s + p.size, 0);
  let done = 0;
  const regionId = uuid();
  const stored: Pack[] = [];
  for (const p of prepared) {
    const blob = await fetchBlob(`/api/offline/file/${p.id}`, (n) => { done += n; onProgress(done, total); }, signal);
    stored.push({ id: `${regionId}:${p.layer}:${p.source}`, regionId, layer: p.layer, bounds: p.bounds, maxzoom: p.maxzoom, blob });
  }
  const db = await idb();
  const tx = db.transaction(['packs', 'regions'], 'readwrite');
  for (const p of stored) tx.objectStore('packs').put(p);
  const region: OfflineRegion = { id: regionId, name, bbox, maxzoom, size: done, createdAt: Date.now(), packIds: stored.map((p) => p.id) };
  tx.objectStore('regions').put(region);
  await tx.done;
  await prefetchMapAssets();
  await loadPacks();
  return region;
}

export async function deleteRegion(id: string) {
  const db = await idb();
  const tx = db.transaction(['packs', 'regions'], 'readwrite');
  const keys = await tx.objectStore('packs').index('regionId').getAllKeys(id);
  for (const k of keys) tx.objectStore('packs').delete(k);
  tx.objectStore('regions').delete(id);
  await tx.done;
  await loadPacks();
}

/** Make sure fonts and sprites needed for labels are in the service-worker cache. */
export async function prefetchMapAssets() {
  const fonts = ['Noto Sans Regular', 'Noto Sans Medium', 'Noto Sans Italic'];
  const ranges = ['0-255', '256-511', '512-767', '768-1023', '1024-1279', '8192-8447'];
  const urls: string[] = [];
  for (const f of fonts) for (const r of ranges) urls.push(`/map-assets/fonts/${encodeURIComponent(f)}/${r}.pbf`);
  for (const flavor of ['light', 'dark', 'grayscale']) {
    for (const suffix of ['.json', '.png', '@2x.json', '@2x.png']) urls.push(`/map-assets/sprites/v4/${flavor}${suffix}`);
  }
  await Promise.allSettled(urls.map((u) => fetch(u)));
}

export async function storageInfo() {
  const est = await navigator.storage?.estimate?.();
  const persisted = await navigator.storage?.persisted?.();
  return { usage: est?.usage ?? 0, quota: est?.quota ?? 0, persisted: !!persisted };
}

export async function requestPersistence() {
  try { return await navigator.storage?.persist?.(); } catch { return false; }
}
