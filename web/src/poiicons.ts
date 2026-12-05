/**
 * Pictograms for every point type on the offroad layer (POIs, barriers, fords).
 * Each icon is a coloured disc with a white glyph drawn on a 24×24 grid, used both as a map
 * image ("poi-<kind>") and as inline SVG in lists and popups.
 */
import type { Map as MlMap, ExpressionSpecification } from 'maplibre-gl';

interface Glyph {
  color: string;
  /** filled shapes (even-odd) */
  fill?: string[];
  /** stroked shapes, 2 px round */
  stroke?: string[];
  /** short text instead of a drawing (e.g. WC) */
  text?: string;
}

const DROP = 'M12 4.5s-5 5.8-5 9.3a5 5 0 0 0 10 0c0-3.5-5-9.3-5-9.3Z';
const HOUSE = 'M12 4.5 4 11.2h2.2V19h11.6v-7.8H20L12 4.5Zm-1.6 9h3.2V19h-3.2v-5.5Z';
const GATE = ['M4.5 5.5v13', 'M19.5 5.5v13', 'M4.5 9h15', 'M4.5 15h15', 'M8 9l3.5 6', 'M12.5 9l3.5 6'];

export const POI_GLYPHS: Record<string, Glyph> = {
  // supplies
  fuel: { color: '#3a3a3c', fill: ['M6 4.5h7.5V19H6V4.5Zm1.8 1.8v3.6h3.9V6.3H7.8Z'], stroke: ['M13.5 9.5h1.8a1.2 1.2 0 0 1 1.2 1.2v4.6a1.3 1.3 0 0 0 2.6 0V8.5l-2.4-2.4'] },
  drinking_water: { color: '#0a84ff', stroke: ['M4.5 9h8.5a3 3 0 0 1 3 3v1', 'M4.5 7v4'], fill: ['M16 15.2s-2 2.3-2 3.5a2 2 0 0 0 4 0c0-1.2-2-3.5-2-3.5Z'] },
  water_point: { color: '#0a84ff', fill: [DROP] },
  spring: { color: '#30b0c7', fill: ['M12 4s-3.4 3.9-3.4 6.3a3.4 3.4 0 0 0 6.8 0C15.4 7.9 12 4 12 4Z'], stroke: ['M4.5 17c1.5-1.2 3-1.2 4.5 0s3 1.2 4.5 0 3-1.2 4.5 0', 'M6.5 20.2c1.2-.8 2.4-.8 3.6 0s2.4.8 3.6 0 2.4-.8 3.6 0'] },
  toilets: { color: '#5e5ce6', text: 'WC' },
  car_repair: { color: '#636366', stroke: ['M14.8 4.8a4 4 0 0 0-5 5L4.6 15a1.8 1.8 0 0 0 2.5 2.6l5.2-5.2a4 4 0 0 0 5-5l-2.4 2.4-2.2-.4-.4-2.2 2.5-2.4Z'] },
  tyres: { color: '#636366', stroke: ['M12 4.5a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15Z', 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z', 'M12 4.5V9M12 15v4.5M4.5 12H9M15 12h4.5'] },
  // overnight & rest
  camp_site: { color: '#30a14e', fill: ['M12 4.5 3.8 19h16.4L12 4.5Zm0 6 3.3 6.6h-2.2L12 14.7l-1.1 2.4H8.7l3.3-6.6Z'] },
  caravan_site: { color: '#30a14e', fill: ['M4 7h11.5a4 4 0 0 1 4 4v5H4V7Zm2 2v3h3.5V9H6Zm5.5 0v3H15V9h-3.5Z'], stroke: ['M19.5 16h2'] },
  picnic_site: { color: '#34c759', stroke: ['M5 9h14', 'M8.5 9 5.5 18.5', 'M15.5 9l3 9.5', 'M6.5 14h11'] },
  shelter: { color: '#a2845e', stroke: ['M3.5 11.5 12 5l8.5 6.5', 'M6.5 10v9', 'M17.5 10v9', 'M4.5 19h15'] },
  wilderness_hut: { color: '#a2845e', fill: [HOUSE] },
  alpine_hut: { color: '#8e5b3a', fill: [HOUSE, 'M15.5 5h1.8v3.6l-1.8-1.5V5Z'] },
  // views & terrain
  viewpoint: { color: '#af52de', fill: ['M12 6.5c4.3 0 7.4 3.8 8.4 5.5-1 1.7-4.1 5.5-8.4 5.5S4.6 13.7 3.6 12c1-1.7 4.1-5.5 8.4-5.5Zm0 2.3a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4Zm0 1.8a1.4 1.4 0 1 1 0 2.8 1.4 1.4 0 0 1 0-2.8Z'] },
  peak: { color: '#8e5b3a', fill: ['M3.5 18.5 9.8 7.5l3.4 5.6 2.1-3 5.2 8.4H3.5Z'] },
  // barriers
  gate: { color: '#ff3b30', stroke: GATE },
  swing_gate: { color: '#ff3b30', stroke: GATE },
  sliding_gate: { color: '#ff3b30', stroke: [...GATE.slice(0, 4), 'M8 9v6', 'M12 9v6', 'M16 9v6'] },
  kissing_gate: { color: '#ff9500', stroke: ['M5 6v13', 'M19 6v13', 'M5 12h4a3 3 0 0 0 6 0h4'] },
  lift_gate: { color: '#ff3b30', stroke: ['M5.5 6v13', 'M4 19h3'], fill: ['M5.5 8.5h14v3h-14v-3Z'] },
  chain: { color: '#ff3b30', stroke: ['M5.2 13.8 3.9 12.5a2.6 2.6 0 0 1 3.6-3.7l2.4 2.4', 'M18.8 10.2l1.3 1.3a2.6 2.6 0 0 1-3.6 3.7l-2.4-2.4', 'M9 12h6'] },
  bollard: { color: '#3a3a3c', fill: ['M5.5 7a1.6 1.6 0 0 1 3.2 0v12H5.5V7Zm4.9 0a1.6 1.6 0 0 1 3.2 0v12h-3.2V7Zm4.9 0a1.6 1.6 0 0 1 3.2 0v12h-3.2V7Z'] },
  block: { color: '#3a3a3c', fill: ['M7 8h10l3 10H4L7 8Z'] },
  jersey_barrier: { color: '#3a3a3c', fill: ['M9 6h6l1 5 3 7H5l3-7 1-5Z'] },
  log: { color: '#8e5b3a', fill: ['M6 9h12v6H6a3 3 0 0 1 0-6Z'], stroke: ['M6 9a3 3 0 0 0 0 6'] },
  cattle_grid: { color: '#3a3a3c', stroke: ['M4.5 7h15v10h-15V7Z', 'M8.2 7v10', 'M12 7v10', 'M15.8 7v10'] },
  // water crossing
  ford: { color: '#30b0c7', stroke: ['M4 9.5c1.6-1.3 3.2-1.3 4.8 0s3.2 1.3 4.8 0 3.2-1.3 4.8 0', 'M4 14c1.6-1.3 3.2-1.3 4.8 0s3.2 1.3 4.8 0 3.2-1.3 4.8 0', 'M4 18.5c1.6-1.3 3.2-1.3 4.8 0s3.2 1.3 4.8 0 3.2-1.3 4.8 0'] },
  other: { color: '#ff7a1a', fill: ['M12 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9Z'] },
};

const POI_TAGS: [string, string[]][] = [
  ['amenity', ['fuel', 'drinking_water', 'water_point', 'shelter', 'toilets']],
  ['shop', ['car_repair', 'tyres']],
  ['tourism', ['camp_site', 'caravan_site', 'picnic_site', 'wilderness_hut', 'alpine_hut', 'viewpoint']],
  ['natural', ['spring', 'peak']],
];

/** Kind of a POI feature from its tags (same order as the map expression). */
export function poiKind(p: Record<string, unknown>): string {
  for (const [key, values] of POI_TAGS) {
    const v = String(p[key] ?? '');
    if (values.includes(v)) return v;
  }
  return 'other';
}

/** MapLibre expression: icon image name for a feature of the pois layer. */
export const POI_ICON_EXPR: ExpressionSpecification = [
  'case',
  ...POI_TAGS.flatMap(([key, values]) => [
    ['in', ['to-string', ['get', key]], ['literal', values]], ['concat', 'poi-', ['to-string', ['get', key]]],
  ]),
  'poi-other',
] as unknown as ExpressionSpecification;

/** Icon image name for the barriers layer. */
export const BARRIER_ICON_EXPR: ExpressionSpecification = [
  'case',
  ['in', ['to-string', ['get', 'barrier']], ['literal', Object.keys(POI_GLYPHS)]], ['concat', 'poi-', ['get', 'barrier']],
  'poi-gate',
] as unknown as ExpressionSpecification;

/** Inline SVG markup (for lists, popups). */
export function poiSvg(kind: string, size = 22): string {
  const g = POI_GLYPHS[kind] || POI_GLYPHS.other;
  const fill = (g.fill || []).map((d) => `<path d="${d}" fill="#fff" fill-rule="evenodd"/>`).join('');
  const stroke = (g.stroke || []).map((d) => `<path d="${d}" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`).join('');
  const text = g.text ? `<text x="12" y="15.6" text-anchor="middle" font-family="-apple-system,system-ui,sans-serif" font-weight="800" font-size="9.5" fill="#fff">${g.text}</text>` : '';
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11.2" fill="${g.color}" stroke="#fff" stroke-width="1.6"/><g transform="translate(12 12) scale(0.72) translate(-12 -12)">${fill}${stroke}${text}</g></svg>`;
}

/** Draw one pictogram into a map image: disc, thin white ring, soft shadow, white glyph. */
function drawIcon(kind: string, ratio: number) {
  const g = POI_GLYPHS[kind] || POI_GLYPHS.other;
  const css = 26;
  const size = css * ratio;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(ratio, ratio);
  const c = css / 2;
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 2.5;
  ctx.shadowOffsetY = 0.6;
  ctx.beginPath(); ctx.arc(c, c, 11.2, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.beginPath(); ctx.arc(c, c, 9.9, 0, Math.PI * 2); ctx.fillStyle = g.color; ctx.fill();
  // glyph: 24-grid scaled into the disc
  ctx.translate(c, c); ctx.scale(0.6, 0.6); ctx.translate(-12, -12);
  ctx.fillStyle = '#fff'; ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const d of g.fill || []) ctx.fill(new Path2D(d), 'evenodd');
  for (const d of g.stroke || []) ctx.stroke(new Path2D(d));
  if (g.text) {
    ctx.font = '800 10px -apple-system, system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(g.text, 12, 12.6);
  }
  const img = ctx.getImageData(0, 0, size, size);
  return { width: size, height: size, data: new Uint8Array(img.data.buffer) };
}

/** Register all pictograms, and create any missing one on demand. */
export function addPoiIcons(map: MlMap) {
  const ratio = Math.max(2, Math.ceil(window.devicePixelRatio || 1));
  for (const kind of Object.keys(POI_GLYPHS)) {
    const name = `poi-${kind}`;
    if (!map.hasImage(name)) map.addImage(name, drawIcon(kind, ratio), { pixelRatio: ratio });
  }
}

export function handleMissingPoiIcon(map: MlMap, id: string) {
  if (!id.startsWith('poi-') || map.hasImage(id)) return;
  const ratio = Math.max(2, Math.ceil(window.devicePixelRatio || 1));
  map.addImage(id, drawIcon(id.slice(4), ratio), { pixelRatio: ratio });
}

const NAMES: Record<string, [hu: string, en: string]> = {
  fuel: ['Benzinkút', 'Fuel'],
  drinking_water: ['Ivóvíz', 'Drinking water'],
  water_point: ['Vízvételi hely', 'Water point'],
  spring: ['Forrás', 'Spring'],
  toilets: ['WC', 'Toilets'],
  car_repair: ['Autószerviz', 'Car repair'],
  tyres: ['Gumiszerviz', 'Tyres'],
  camp_site: ['Kemping', 'Campsite'],
  caravan_site: ['Lakókocsi-kemping', 'Caravan site'],
  picnic_site: ['Pihenőhely', 'Picnic site'],
  shelter: ['Esőbeálló', 'Shelter'],
  wilderness_hut: ['Erdei kunyhó', 'Wilderness hut'],
  alpine_hut: ['Menedékház', 'Mountain hut'],
  viewpoint: ['Kilátó', 'Viewpoint'],
  peak: ['Csúcs', 'Peak'],
  gate: ['Kapu', 'Gate'],
  swing_gate: ['Nyíló kapu', 'Swing gate'],
  sliding_gate: ['Tolókapu', 'Sliding gate'],
  kissing_gate: ['Átjáró (gyalogos)', 'Kissing gate'],
  lift_gate: ['Sorompó', 'Barrier arm'],
  chain: ['Lánc', 'Chain'],
  bollard: ['Oszlop', 'Bollard'],
  block: ['Betontömb', 'Block'],
  jersey_barrier: ['Terelőelem', 'Jersey barrier'],
  log: ['Rönk', 'Log'],
  cattle_grid: ['Marharács', 'Cattle grid'],
  ford: ['Gázló', 'Ford'],
  other: ['Egyéb', 'Other'],
};

export function poiName(kind: string, hu: boolean) {
  const n = NAMES[kind];
  return n ? n[hu ? 0 : 1] : kind;
}

export const LEGEND_GROUPS: string[][] = [
  ['fuel', 'drinking_water', 'water_point', 'spring', 'toilets', 'car_repair', 'tyres'],
  ['camp_site', 'caravan_site', 'picnic_site', 'shelter', 'wilderness_hut', 'alpine_hut', 'viewpoint', 'peak'],
  ['gate', 'lift_gate', 'sliding_gate', 'chain', 'bollard', 'block', 'jersey_barrier', 'log', 'cattle_grid', 'kissing_gate', 'ford'],
];
