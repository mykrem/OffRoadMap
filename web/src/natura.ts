/** Natura 2000 overlay: fetched from the Pi once, then kept in IndexedDB for offline use. */
import type { FeatureCollection } from 'geojson';
import { getMeta, setMeta } from './db';

interface Cached { etag: string | null; data: FeatureCollection }
let memo: FeatureCollection | null = null;

export async function loadNatura(): Promise<FeatureCollection | null> {
  if (memo) return memo;
  const cached = await getMeta<Cached | null>('natura2000', null);
  if (navigator.onLine) {
    try {
      const res = await fetch('/api/overlays/natura2000', {
        credentials: 'same-origin',
        headers: cached?.etag ? { 'if-none-match': cached.etag } : {},
      });
      if (res.status === 200) {
        const data = (await res.json()) as FeatureCollection;
        await setMeta('natura2000', { etag: res.headers.get('etag'), data });
        memo = data;
        return data;
      }
      if (res.status === 404) { await setMeta('natura2000', null); return null; }
    } catch { /* offline */ }
  }
  memo = cached?.data ?? null;
  return memo;
}
