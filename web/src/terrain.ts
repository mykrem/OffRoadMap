/**
 * Contour lines generated in the browser from the terrain (DEM) tiles with maplibre-contour.
 * The DEM tiles come through the same lookup as the map (offline packs first, then the server).
 */
import mlcontour from 'maplibre-contour';
import * as maplibregl from 'maplibre-gl';
import { getTile } from './offline';

let source: InstanceType<typeof mlcontour.DemSource> | null = null;
let url: string | null = null;

export function contourTilesUrl(maxzoom: number): string {
  if (url) return url;
  source = new mlcontour.DemSource({
    url: 'orm://terrain/{z}/{x}/{y}',
    encoding: 'terrarium',
    maxzoom,
    worker: false,
    cacheSize: 64,
    timeoutMs: 20_000,
  });
  // fetch DEM tiles through our own tile lookup instead of the network
  (source.manager as unknown as { getTile: (u: string, ac: AbortController) => Promise<{ data: Blob }> }).getTile = async (u, ac) => {
    const m = u.match(/(\d+)\/(\d+)\/(\d+)$/);
    if (!m) throw new Error(`bad dem url ${u}`);
    const data = await getTile('terrain', +m[1], +m[2], +m[3], ac.signal);
    if (!data) throw new Error('dem tile not available');
    return { data: new Blob([data], { type: 'image/webp' }) };
  };
  source.setupMaplibre(maplibregl);
  url = source.contourProtocolUrl({
    thresholds: { 11: [100, 500], 12: [50, 250], 13: [20, 100], 14: [10, 50], 15: [10, 50] },
    elevationKey: 'ele',
    levelKey: 'level',
    contourLayer: 'contours',
    overzoom: 1,
  });
  return url;
}
