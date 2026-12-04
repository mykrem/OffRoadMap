import { useEffect, useState } from 'preact/hooks';
import { api } from './api';
import { idb, getMeta, setMeta, uuid, type Item, type TrackData, type WaypointData } from './db';

/** In-memory mirror of the IndexedDB items store, with change notifications and background sync. */
const items = new Map<string, Item>();
const listeners = new Set<() => void>();
let loaded = false;
let version = 0;

export const syncState = { lastSync: 0, syncing: false, error: '' as string, pending: 0 };

function emit() {
  version++;
  syncState.pending = [...items.values()].filter((i) => i.dirty).length;
  for (const l of listeners) l();
}

export function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Re-render the component whenever items or sync state change. */
export function useStore() {
  const [, setV] = useState(version);
  useEffect(() => subscribe(() => setV(version)), []);
  return { tracks: tracks(), waypoints: waypoints(), syncState };
}

export async function loadItems() {
  const all = await (await idb()).getAll('items');
  items.clear();
  for (const it of all) items.set(it.id, it);
  loaded = true;
  syncState.lastSync = await getMeta('lastSync', 0);
  emit();
}

export function tracks() {
  return [...items.values()].filter((i): i is Extract<Item, { kind: 'track' }> => i.kind === 'track' && !i.deleted)
    .sort((a, b) => b.data.createdAt - a.data.createdAt);
}

export function waypoints() {
  return [...items.values()].filter((i): i is Extract<Item, { kind: 'waypoint' }> => i.kind === 'waypoint' && !i.deleted)
    .sort((a, b) => b.data.createdAt - a.data.createdAt);
}

async function put(item: Item) {
  items.set(item.id, item);
  await (await idb()).put('items', item);
  emit();
  scheduleSync();
}

export function saveTrack(data: TrackData, id = uuid()) {
  return put({ id, kind: 'track', data, updatedAt: Date.now(), deleted: false, dirty: 1 }).then(() => id);
}

export function saveWaypoint(data: WaypointData, id = uuid()) {
  return put({ id, kind: 'waypoint', data, updatedAt: Date.now(), deleted: false, dirty: 1 }).then(() => id);
}

export async function deleteItem(id: string) {
  const it = items.get(id);
  if (!it) return;
  await put({ ...it, deleted: true, updatedAt: Date.now(), dirty: 1 } as Item);
}

// ------------------------------------------------------------------ sync
let timer: number | undefined;
let inflight: Promise<void> | null = null;

export function scheduleSync(delay = 1500) {
  clearTimeout(timer);
  timer = window.setTimeout(() => { syncNow().catch(() => {}); }, delay);
}

export function syncNow(): Promise<void> {
  if (inflight) return inflight;
  inflight = doSync().finally(() => { inflight = null; });
  return inflight;
}

async function doSync() {
  if (!loaded || !navigator.onLine) return;
  syncState.syncing = true;
  syncState.error = '';
  emit();
  try {
    const db = await idb();
    const since = await getMeta('syncRev', 0);
    const dirty = [...items.values()].filter((i) => i.dirty);
    const res = await api<{ rev: number; accepted: string[]; items: (Item & { rev: number })[] }>('/api/sync', {
      body: {
        since,
        changes: dirty.map((i) => ({ id: i.id, kind: i.kind, data: i.data, updatedAt: i.updatedAt, deleted: i.deleted })),
      },
    });
    const tx = db.transaction('items', 'readwrite');
    for (const d of dirty) {
      const cur = items.get(d.id);
      // only clear the dirty flag if nothing changed locally while the request was in flight
      if (cur && cur.updatedAt === d.updatedAt) {
        const clean = { ...cur, dirty: 0 } as Item;
        items.set(clean.id, clean);
        tx.store.put(clean);
      }
    }
    for (const remote of res.items) {
      const local = items.get(remote.id);
      if (local?.dirty && local.updatedAt > remote.updatedAt) continue;
      const it = { id: remote.id, kind: remote.kind, data: remote.data, updatedAt: remote.updatedAt, deleted: remote.deleted, dirty: 0 } as Item;
      items.set(it.id, it);
      tx.store.put(it);
    }
    await tx.done;
    await setMeta('syncRev', res.rev);
    syncState.lastSync = Date.now();
    await setMeta('lastSync', syncState.lastSync);
    await uploadPhotos();
  } catch (err) {
    syncState.error = (err as Error).message;
  } finally {
    syncState.syncing = false;
    emit();
  }
}

async function uploadPhotos() {
  const db = await idb();
  const photos = await db.getAll('photos');
  for (const p of photos.filter((x) => !x.uploaded)) {
    const res = await fetch(`/api/photos/${p.id}`, { method: 'PUT', body: p.blob, headers: { 'content-type': p.blob.type || 'image/jpeg' } });
    if (res.ok) await db.put('photos', { ...p, uploaded: 1 });
  }
}

/** Store a photo locally (resized) and queue it for upload. Returns its id. */
export async function addPhoto(file: File): Promise<string> {
  const blob = await resizeImage(file, 1600, 0.82);
  const id = uuid();
  await (await idb()).put('photos', { id, blob, uploaded: 0 });
  scheduleSync();
  return id;
}

export async function photoUrl(id: string): Promise<string> {
  const p = await (await idb()).get('photos', id);
  return p ? URL.createObjectURL(p.blob) : `/api/photos/${id}`;
}

async function resizeImage(file: File, maxSide: number, quality: number): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve) => canvas.toBlob((b) => resolve(b || file), 'image/jpeg', quality));
  } catch {
    return file;
  }
}

window.addEventListener('online', () => scheduleSync(500));
setInterval(() => scheduleSync(0), 5 * 60_000);
