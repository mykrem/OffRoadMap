import { addProtocol } from 'maplibre-gl';
import { PMTiles, type Source, type RangeResponse } from 'pmtiles';
import { api } from './api';
import { idb, uuid, type OfflineRegion, type Pack } from './db';
import { contains, intersects, tileBounds, type BBox } from './geo';

/** Packs are stored as 8 MB chunks, so even a whole country never has to sit in memory. */
export const CHUNK = 8 * 1024 * 1024;

/** pmtiles Source backed by a single Blob (packs from older app versions). */
class BlobSource implements Source {
  constructor(private key: string, private blob: Blob) {}
  getKey() { return this.key; }
  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    return { data: await this.blob.slice(offset, offset + length).arrayBuffer() };
  }
}

/** pmtiles Source reading from the IndexedDB chunk store. */
class ChunkedSource implements Source {
  private cache = new Map<number, Promise<Blob>>();
  constructor(private packId: string) {}
  getKey() { return this.packId; }
  private chunk(idx: number) {
    let p = this.cache.get(idx);
    if (!p) {
      p = idb().then((db) => db.get('chunks', [this.packId, idx])).then((c) => {
        if (!c) throw new Error(`missing chunk ${this.packId}#${idx}`);
        return c.blob;
      });
      this.cache.set(idx, p);
      if (this.cache.size > 64) this.cache.delete(this.cache.keys().next().value!);
    }
    return p;
  }
  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    const first = Math.floor(offset / CHUNK);
    const last = Math.floor((offset + length - 1) / CHUNK);
    const parts: Blob[] = [];
    for (let i = first; i <= last; i++) {
      const blob = await this.chunk(i);
      const from = i === first ? offset - i * CHUNK : 0;
      const to = i === last ? offset + length - i * CHUNK : CHUNK;
      parts.push(blob.slice(from, to));
    }
    return { data: await new Blob(parts).arrayBuffer() };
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
const notify = () => { for (const l of listeners) l(); };

export function setTileVersion(v: number | string) { tileVersion = String(v); }

export async function loadPacks() {
  const all = await (await idb()).getAll('packs');
  packs = all
    .filter((p) => p.blob || p.complete)
    .map((p) => ({
      id: p.id, layer: p.layer, bounds: p.bounds, maxzoom: p.maxzoom,
      pm: new PMTiles(p.blob ? new BlobSource(p.id, p.blob) : new ChunkedSource(p.id)),
    }))
    // smaller (more detailed / more local) packs first
    .sort((a, b) => area(a.bounds) - area(b.bounds));
  notify();
}

const area = (b: BBox) => (b[2] - b[0]) * (b[3] - b[1]);

/** A tile from the offline packs, else from the server; null if not available. */
export async function getTile(layer: string, z: number, x: number, y: number, signal?: AbortSignal): Promise<ArrayBuffer | null> {
  const tb = tileBounds(z, x, y);
  let covered = false;
  for (const p of packs) {
    if (p.layer !== layer || z > p.maxzoom || !intersects(tb, p.bounds)) continue;
    try {
      const r = await p.pm.getZxy(z, x, y, signal);
      if (r?.data?.byteLength) return r.data;
    } catch (err) {
      if (signal?.aborted) throw err;
    }
    if (contains(p.bounds, tb)) covered = true;
  }
  if (covered || !navigator.onLine) return null;
  try {
    const res = await fetch(`/tiles/${layer}/${z}/${x}/${y}?v=${tileVersion}`, { signal, credentials: 'same-origin' });
    if (res.status === 200) return await res.arrayBuffer();
  } catch (err) {
    if (signal?.aborted) throw err;
  }
  return null;
}

/** Highest zoom available offline for a layer at a point (null = none). */
export function offlineMaxZoom(layer: string, lon: number, lat: number): number | null {
  let best: number | null = null;
  for (const p of packs) {
    if (p.layer !== layer) continue;
    const b = p.bounds;
    if (lon >= b[0] && lon <= b[2] && lat >= b[1] && lat <= b[3]) best = Math.max(best ?? 0, p.maxzoom);
  }
  return best;
}

/**
 * orm://<layer>/<z>/<x>/<y>
 * 1. offline packs on the phone, 2. the server (cached by the service worker), 3. empty tile.
 */
export function registerTileProtocol() {
  addProtocol('orm', async (params, abort) => {
    const m = params.url.match(/^orm:\/\/(\w+)\/(\d+)\/(\d+)\/(\d+)/);
    if (!m) throw new Error(`bad tile url ${params.url}`);
    const data = await getTile(m[1], +m[2], +m[3], +m[4], abort.signal);
    // a fresh buffer every time: MapLibre transfers it to the worker, which detaches it
    return { data: data ?? new ArrayBuffer(0) };
  });
}

// ------------------------------------------------------------------ regions
export async function listRegions(): Promise<OfflineRegion[]> {
  return (await (await idb()).getAll('regions')).sort((a, b) => b.createdAt - a.createdAt);
}

export interface PreparedPack { id: string; layer: string; source: string; bounds: BBox; maxzoom: number; size: number }
export interface ServerRegion { id: string; name: string; bbox: BBox; basemapSize: number; terrainSize: number; updatedAt: number | null }

export const listServerRegions = () => api<ServerRegion[]>('/api/regions');

export function prepareArea(bbox: BBox, maxzoom: number, terrain = true) {
  return api<{ packs: PreparedPack[] }>('/api/offline/prepare', { body: { bbox, maxzoom, terrain } });
}

export function prepareCountry(regionId: string, maxzoom: number, terrain = true) {
  return api<{ packs: PreparedPack[] }>('/api/offline/prepare', { body: { regionId, maxzoom, terrain } });
}

/** Create the region record (status partial) and its pack records, then download. */
export async function startDownload(
  name: string, bbox: BBox, maxzoom: number, prepared: PreparedPack[], serverRegionId: string | undefined,
  onProgress: (done: number, total: number) => void, signal?: AbortSignal,
) {
  const regionId = uuid();
  const db = await idb();
  const tx = db.transaction(['packs', 'regions'], 'readwrite');
  const packIds: string[] = [];
  for (const p of prepared) {
    const id = `${regionId}:${p.layer}:${p.source}`;
    packIds.push(id);
    tx.objectStore('packs').put({
      id, regionId, layer: p.layer, source: p.source, serverId: p.id, bounds: p.bounds, maxzoom: p.maxzoom,
      size: p.size, downloaded: 0, complete: false,
    });
  }
  const region: OfflineRegion = {
    id: regionId, name, bbox, maxzoom, size: prepared.reduce((s, p) => s + p.size, 0), createdAt: Date.now(),
    packIds, serverRegionId, status: 'partial',
  };
  tx.objectStore('regions').put(region);
  await tx.done;
  notify();
  await resumeDownload(regionId, onProgress, signal);
  return region;
}

/** Continue an interrupted download (also used for the first run). */
export async function resumeDownload(regionId: string, onProgress: (done: number, total: number) => void, signal?: AbortSignal) {
  const db = await idb();
  const region = await db.get('regions', regionId);
  if (!region) throw new Error('region not found');
  let packList = await db.getAllFromIndex('packs', 'regionId', regionId);

  // server extracts expire after a few hours: ask the server again; ids are deterministic
  if (packList.some((p) => !p.complete)) {
    const fresh = region.serverRegionId
      ? await prepareCountry(region.serverRegionId, region.maxzoom)
      : await prepareArea(region.bbox, region.maxzoom);
    for (const p of packList) {
      const f = fresh.packs.find((x) => x.layer === p.layer && x.source === p.source);
      if (!f || p.complete) continue;
      if (f.id !== p.serverId || f.size !== p.size) {
        // data changed on the server: restart this pack
        await deleteChunks(p.id);
        Object.assign(p, { serverId: f.id, size: f.size, bounds: f.bounds, maxzoom: f.maxzoom, downloaded: 0 });
        await db.put('packs', p);
      }
    }
    packList = await db.getAllFromIndex('packs', 'regionId', regionId);
  }

  const total = packList.reduce((s, p) => s + (p.size || 0), 0);
  let done = packList.reduce((s, p) => s + (p.complete ? p.size || 0 : p.downloaded || 0), 0);
  onProgress(done, total);
  const wake = await navigator.wakeLock?.request('screen').catch(() => null);
  try {
    for (const p of packList) {
      if (p.complete || p.blob) continue;
      await downloadPack(p, (n) => { done += n; onProgress(done, total); }, signal);
    }
  } finally {
    wake?.release().catch(() => {});
  }
  await db.put('regions', { ...region, status: 'complete', size: total });
  await prefetchMapAssets();
  await loadPacks();
}

async function downloadPack(p: Pack, onBytes: (n: number) => void, signal?: AbortSignal) {
  const db = await idb();
  let offset = p.downloaded || 0; // always a multiple of CHUNK
  const headers: Record<string, string> = offset ? { range: `bytes=${offset}-` } : {};
  const res = await fetch(`/api/offline/file/${p.serverId}`, { credentials: 'same-origin', signal, headers });
  if (offset && res.status === 200) offset = 0; // server ignored the range: start over
  else if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
  if (offset === 0 && p.downloaded) { await deleteChunks(p.id); }

  const reader = res.body!.getReader();
  let parts: Uint8Array[] = [];
  let buffered = 0;
  const flush = async () => {
    if (!buffered) return;
    await db.put('chunks', { packId: p.id, idx: Math.floor(offset / CHUNK), blob: new Blob(parts as BlobPart[]) });
    offset += buffered;
    parts = [];
    buffered = 0;
    p.downloaded = offset;
    await db.put('packs', p);
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    let v = value;
    while (v.byteLength) {
      const take = Math.min(v.byteLength, CHUNK - buffered);
      parts.push(v.subarray(0, take));
      buffered += take;
      v = v.subarray(take);
      onBytes(take);
      if (buffered === CHUNK) await flush();
    }
  }
  await flush();
  p.complete = true;
  p.size = offset;
  await db.put('packs', p);
}

async function deleteChunks(packId: string) {
  const db = await idb();
  await db.delete('chunks', IDBKeyRange.bound([packId, 0], [packId, Number.MAX_SAFE_INTEGER]));
}

export async function deleteRegion(id: string) {
  const db = await idb();
  const keys = await db.getAllKeysFromIndex('packs', 'regionId', id);
  for (const k of keys) await deleteChunks(k);
  const tx = db.transaction(['packs', 'regions'], 'readwrite');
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
