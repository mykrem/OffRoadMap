/** Waypoint categories: colour + a simple white glyph (24×24 SVG path, filled). */
import type { Map as MlMap } from 'maplibre-gl';

export interface WpCat { id: string; color: string; path: string }

export const WP_CATS: WpCat[] = [
  { id: 'camp', color: '#30a14e', path: 'M12 4 3.5 19h17L12 4Zm0 6.2L15.6 17h-2.4L12 14.4 10.8 17H8.4L12 10.2Z' },
  { id: 'parking', color: '#007aff', path: 'M8 5h5.2a4.3 4.3 0 0 1 0 8.6H10.6V19H8V5Zm2.6 2.4v3.8h2.5a1.9 1.9 0 0 0 0-3.8h-2.5Z' },
  { id: 'obstacle', color: '#ff3b30', path: 'M12 3.5 21.5 20h-19L12 3.5Zm-1.2 6v5h2.4v-5h-2.4Zm0 6.4v2.2h2.4v-2.2h-2.4Z' },
  { id: 'poi', color: '#ff9f0a', path: 'm12 3.6 2.6 5.5 6 .7-4.4 4.1 1.2 5.9L12 16.9l-5.4 2.9 1.2-5.9-4.4-4.1 6-.7L12 3.6Z' },
  { id: 'water', color: '#0a84ff', path: 'M12 3.5s-6 6.9-6 11a6 6 0 0 0 12 0c0-4.1-6-11-6-11Z' },
  { id: 'fuel', color: '#3a3a3c', path: 'M5 4.5h8.5V19H5V4.5Zm2 2v4h4.5v-4H7Zm8 1.2 3 2.2V16a1.2 1.2 0 0 1-2.4 0v-2.4h-1.1v-2h3.1V10.8l-2.6-1.9V7.7Z' },
  { id: 'view', color: '#af52de', path: 'M12 6c4.6 0 8 4.2 9 6-1 1.8-4.4 6-9 6s-8-4.2-9-6c1-1.8 4.4-6 9-6Zm0 2.6a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8Zm0 1.9a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Z' },
  { id: 'other', color: '#8e8e93', path: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z' },
];

export const catById = (id?: string) => WP_CATS.find((c) => c.id === id) || WP_CATS[WP_CATS.length - 1];

/** Register map icons "wp-<cat>" (white glyph on transparent, colour comes from a circle layer). */
export function addWaypointIcons(map: MlMap) {
  const ratio = 2;
  const size = 24 * ratio;
  for (const c of WP_CATS) {
    const name = `wp-${c.id}`;
    if (map.hasImage(name)) continue;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.scale(ratio * 0.75, ratio * 0.75);
    ctx.translate(4, 4);
    ctx.fillStyle = '#fff';
    ctx.fill(new Path2D(c.path), 'evenodd');
    const img = ctx.getImageData(0, 0, size, size);
    map.addImage(name, { width: size, height: size, data: new Uint8Array(img.data.buffer) }, { pixelRatio: ratio });
  }
}
