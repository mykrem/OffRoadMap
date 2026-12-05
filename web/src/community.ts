/**
 * Community map: routes shared by the users of this server.
 * Loaded from the Pi, cached in IndexedDB so the layer also works offline.
 */
import type { FeatureCollection, LineString } from 'geojson';
import { api } from './api';
import { getMeta, setMeta } from './db';
import { createStore } from './uistate';
import type { Vehicle } from './mapstyle';

export interface CommunityProps {
  id: string;
  name: string;
  description: string;
  vehicle: Vehicle;
  difficulty: number;
  length: number;
  author: string;
  mine: boolean;
  reported: boolean;
  reports?: number;
  created: number;
}

export type CommunityFC = FeatureCollection<LineString, CommunityProps>;

const EMPTY: CommunityFC = { type: 'FeatureCollection', features: [] };
export const community = createStore<CommunityFC>(EMPTY);

/** Currently opened community route (set by a tap on the map or the list). */
export const communitySelected = createStore<string | null>(null);

/** Route waiting to be shared (opens the share sheet). */
export interface ShareDraft { name: string; coords: [number, number][] }
export const shareDraft = createStore<ShareDraft | null>(null);

interface Cached { etag: string | null; data: CommunityFC }
let loading: Promise<void> | null = null;

export function loadCommunity(force = false): Promise<void> {
  if (loading && !force) return loading;
  loading = (async () => {
    const cached = await getMeta<Cached | null>('community', null);
    if (cached && community.get() === EMPTY) community.set(cached.data);
    if (!navigator.onLine) return;
    try {
      const res = await fetch('/api/community', {
        credentials: 'same-origin',
        headers: cached?.etag && !force ? { 'if-none-match': cached.etag } : {},
      });
      if (res.status === 200) {
        const data = (await res.json()) as CommunityFC;
        await setMeta('community', { etag: res.headers.get('etag'), data });
        community.set(data);
      }
    } catch { /* offline: keep the cached copy */ }
  })();
  return loading;
}

export async function shareRoute(body: { name: string; description: string; vehicle: Vehicle; difficulty: number; coordinates: [number, number][] }) {
  const r = await api<{ id: string; length: number }>('/api/community', { method: 'POST', body });
  await loadCommunity(true);
  return r;
}

export async function updateRoute(id: string, body: Partial<Pick<CommunityProps, 'name' | 'description' | 'vehicle' | 'difficulty'>>) {
  await api(`/api/community/${id}`, { method: 'PUT', body });
  await loadCommunity(true);
}

export async function deleteRoute(id: string) {
  await api(`/api/community/${id}`, { method: 'DELETE' });
  await loadCommunity(true);
}

export async function reportRoute(id: string, reason: string) {
  await api(`/api/community/${id}/report`, { method: 'POST', body: { reason } });
  await loadCommunity(true);
}

export async function clearReports(id: string) {
  await api(`/api/community/${id}/reports`, { method: 'DELETE' });
  await loadCommunity(true);
}
