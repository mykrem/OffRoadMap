import type { StyleSpecification, LayerSpecification, ExpressionSpecification } from 'maplibre-gl';
import { layers as basemapLayers, namedFlavor } from '@protomaps/basemaps';
import { lang } from './i18n';

export type Flavor = 'terrain' | 'light' | 'dark' | 'grayscale';
export type Activity = 'all' | 'dirt' | 'hard' | 'legal';

/** Warm, outdoor-map look on top of the Protomaps light flavor. */
function terrainFlavor() {
  return {
    ...namedFlavor('light'),
    background: '#e9e2cc',
    earth: '#ece5cf',
    park_a: '#cfe0b4',
    park_b: '#bcd59c',
    wood_a: '#c5d9a8',
    wood_b: '#b3cf92',
    scrub_a: '#d6e0b8',
    scrub_b: '#cad8a6',
    sand: '#efe3bd',
    glacier: '#f4f7f8',
    water: '#9ccbe4',
    buildings: '#d9cfb8',
    military: '#e6d3c3',
    boundaries: '#b08a5a',
  };
}

const PAVED = ['paved', 'asphalt', 'concrete', 'concrete:plates', 'concrete:lanes', 'paving_stones', 'sett', 'chipseal'];

/** Extra filter for the offroad lines, by the chosen activity. */
export function activityFilter(a: Activity): ExpressionSpecification | null {
  switch (a) {
    case 'dirt':
      return ['!', ['in', ['coalesce', ['get', 'surface'], 'unpaved'], ['literal', PAVED]]];
    case 'hard':
      return ['any',
        ['in', ['coalesce', ['get', 'tracktype'], ''], ['literal', ['grade4', 'grade5']]],
        ['in', ['coalesce', ['get', '4wd_only'], ''], ['literal', ['yes', 'recommended']]],
        ['in', ['coalesce', ['get', 'smoothness'], ''], ['literal', ['very_bad', 'horrible', 'very_horrible', 'impassable']]],
      ];
    case 'legal':
      return ['!', ['in', ACCESS, ['literal', ['no', 'private', 'forestry', 'agricultural', 'military', 'discouraged', 'use_sidepath']]]];
    default:
      return null;
  }
}

/** Base filter of each offroad line layer (before the activity filter). */
export const OFFROAD_BASE_FILTERS: Record<string, ExpressionSpecification | null> = {
  'orm-offroad-casing': null,
  'orm-offroad-4wd': ['in', ['coalesce', ['get', '4wd_only'], ''], ['literal', ['yes', 'recommended']]],
  'orm-offroad-smooth': ['!', ['in', ['coalesce', ['get', 'tracktype'], ''], ['literal', ['grade3', 'grade4', 'grade5']]]],
  'orm-offroad-rough': ['in', ['coalesce', ['get', 'tracktype'], ''], ['literal', ['grade3', 'grade4', 'grade5']]],
  'orm-offroad-label': ['has', 'name'],
};

export function combinedFilter(layerId: string, a: Activity): ExpressionSpecification | null {
  const base = OFFROAD_BASE_FILTERS[layerId] ?? null;
  const act = activityFilter(a);
  if (base && act) return ['all', base, act];
  return base || act;
}

export const COLORS = {
  legal: '#15a34a',
  destination: '#f59e0b',
  illegal: '#dc2626',
  unknown: '#8b5cf6',
  track: '#ff6a00',
  recording: '#e11d48',
  waypoint: '#2563eb',
};

/** The most specific motor-vehicle access tag of a way. */
const ACCESS: ExpressionSpecification = [
  'coalesce', ['get', 'motorcar'], ['get', 'motor_vehicle'], ['get', 'vehicle'], ['get', 'access'], 'unknown',
];

export const accessColor: ExpressionSpecification = [
  'match', ACCESS,
  ['yes', 'permissive', 'designated', 'public'], COLORS.legal,
  ['destination', 'customers', 'delivery', 'permit'], COLORS.destination,
  ['no', 'private', 'forestry', 'agricultural', 'military', 'discouraged', 'use_sidepath'], COLORS.illegal,
  COLORS.unknown,
];

const width = (base: number): ExpressionSpecification => ['interpolate', ['exponential', 1.6], ['zoom'], 8, base * 0.6, 12, base * 1.6, 16, base * 5];

export const OFFROAD_LAYER_IDS = ['orm-offroad-casing', 'orm-offroad-4wd', 'orm-offroad-smooth', 'orm-offroad-rough', 'orm-offroad-label'];
export const BARRIER_LAYER_IDS = ['orm-barriers'];
export const FORD_LAYER_IDS = ['orm-fords'];
export const POI_LAYER_IDS = ['orm-pois', 'orm-pois-label'];

function withFilter<T extends LayerSpecification>(l: T, a: Activity): T {
  const f = combinedFilter(l.id, a);
  return (f ? { ...l, filter: f } : l) as T;
}

function offroadLayers(a: Activity): LayerSpecification[] {
  const layers: LayerSpecification[] = [
    {
      // white halo so the coloured lines read well on any background
      id: 'orm-offroad-casing', type: 'line', source: 'offroad', 'source-layer': 'offroad', minzoom: 10,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#ffffff', 'line-width': width(2.3), 'line-opacity': 0.85 },
    },
    {
      id: 'orm-offroad-4wd', type: 'line', source: 'offroad', 'source-layer': 'offroad',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#111', 'line-width': width(2.6), 'line-opacity': 0.9 },
    },
    {
      id: 'orm-offroad-smooth', type: 'line', source: 'offroad', 'source-layer': 'offroad',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': accessColor, 'line-width': width(1.5), 'line-opacity': 0.95 },
    },
    {
      id: 'orm-offroad-rough', type: 'line', source: 'offroad', 'source-layer': 'offroad',
      layout: { 'line-join': 'round' },
      paint: { 'line-color': accessColor, 'line-width': width(1.5), 'line-opacity': 0.95, 'line-dasharray': [2, 1.2] },
    },
  ];
  return layers.map((l) => withFilter(l, a));
}

function offroadSymbolLayers(a: Activity): LayerSpecification[] {
  return [
    {
      id: 'orm-offroad-label', type: 'symbol', source: 'offroad', 'source-layer': 'offroad', minzoom: 12,
      layout: {
        'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Italic'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 12, 11, 16, 14], 'text-offset': [0, 0.9],
      },
      paint: { 'text-color': '#2b2116', 'text-halo-color': '#fff', 'text-halo-width': 2 },
    },
    {
      id: 'orm-fords', type: 'circle', source: 'offroad', 'source-layer': 'fords', minzoom: 11,
      paint: { 'circle-radius': 5, 'circle-color': '#0ea5e9', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 },
    },
    {
      id: 'orm-barriers', type: 'circle', source: 'offroad', 'source-layer': 'barriers', minzoom: 13,
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 3, 16, 6],
        'circle-color': ['match', ['get', 'barrier'], ['gate', 'lift_gate', 'swing_gate', 'sliding_gate'], '#b91c1c', '#404040'],
        'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5,
      },
    },
    {
      id: 'orm-pois', type: 'circle', source: 'offroad', 'source-layer': 'pois', minzoom: 13,
      paint: {
        'circle-radius': 5,
        'circle-color': [
          'case',
          ['==', ['get', 'amenity'], 'fuel'], '#111827',
          ['any', ['==', ['get', 'amenity'], 'drinking_water'], ['==', ['get', 'amenity'], 'water_point'], ['==', ['get', 'natural'], 'spring']], '#0284c7',
          ['==', ['get', 'tourism'], 'camp_site'], '#15803d',
          ['==', ['get', 'tourism'], 'viewpoint'], '#a855f7',
          ['==', ['get', 'natural'], 'peak'], '#78350f',
          '#ea580c',
        ],
        'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5,
      },
    },
    {
      id: 'orm-pois-label', type: 'symbol', source: 'offroad', 'source-layer': 'pois', minzoom: 14,
      filter: ['has', 'name'],
      layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-optional': true },
      paint: { 'text-color': '#222', 'text-halo-color': '#fff', 'text-halo-width': 1.4 },
    },
  ];
}

export function buildStyle(flavor: Flavor, activity: Activity = 'all'): StyleSpecification {
  const origin = location.origin;
  const fl = flavor === 'terrain' ? terrainFlavor() : namedFlavor(flavor);
  const sprite = flavor === 'terrain' ? 'light' : flavor;
  const base = basemapLayers('protomaps', fl, { lang }) as LayerSpecification[];
  const firstSymbol = base.findIndex((l) => l.type === 'symbol');
  const at = firstSymbol < 0 ? base.length : firstSymbol;
  const symbols = offroadSymbolLayers(activity).map((l) => (l.id === 'orm-offroad-label' ? withFilter(l, activity) : l));
  const all = [...base.slice(0, at), ...offroadLayers(activity), ...base.slice(at), ...symbols];
  return {
    version: 8,
    glyphs: `${origin}/map-assets/fonts/{fontstack}/{range}.pbf`,
    sprite: `${origin}/map-assets/sprites/v4/${sprite}`,
    sources: {
      protomaps: {
        type: 'vector',
        tiles: ['orm://basemap/{z}/{x}/{y}'],
        maxzoom: 14,
        attribution: '<a href="https://protomaps.com" target="_blank">Protomaps</a> © <a href="https://openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>',
      },
      offroad: { type: 'vector', tiles: ['orm://offroad/{z}/{x}/{y}'], minzoom: 8, maxzoom: 14 },
    },
    layers: all,
  };
}
