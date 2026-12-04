import type { StyleSpecification, LayerSpecification, ExpressionSpecification, SourceSpecification } from 'maplibre-gl';
import { layers as basemapLayers, namedFlavor } from '@protomaps/basemaps';
import { lang } from './i18n';

export type Flavor = 'terrain' | 'light' | 'dark' | 'grayscale';
export type Activity = 'all' | 'dirt' | 'hard' | 'legal';
export type Vehicle = '4x4' | 'utv' | 'atv' | 'moto';
export type ColorBy = 'difficulty' | 'access';

export interface MapSettings {
  flavor: Flavor;
  activity: Activity;
  vehicle: Vehicle;
  colorBy: ColorBy;
}

export interface StyleOptions extends MapSettings {
  terrain: { maxzoom: number } | null;
  contours: string | null; // tile url of the contour source (maplibre-contour), if any
}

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
const ILLEGAL = ['no', 'private', 'forestry', 'agricultural', 'military', 'discouraged', 'use_sidepath', 'delivery'];
const LIMITED = ['destination', 'customers', 'permit'];
const LEGAL = ['yes', 'permissive', 'designated', 'public'];
const g = (k: string): ExpressionSpecification => ['coalesce', ['get', k], ''];
const isIn = (k: string, vals: string[]): ExpressionSpecification => ['in', g(k), ['literal', vals]];

export const COLORS = {
  legal: '#34c759',
  destination: '#ffcc00',
  seasonal: '#ff9f0a',
  illegal: '#ff3b30',
  unknown: '#af52de',
  easy: '#34c759',
  moderate: '#007aff',
  difficult: '#1c1c1e',
  extreme: '#ff3b30',
  track: '#ff7a1a',
  recording: '#ff2d55',
  waypoint: '#007aff',
  route: '#5e5ce6',
};

/** The most specific motor-vehicle access tag of a way for the chosen vehicle. */
export function accessExpr(v: Vehicle): ExpressionSpecification {
  const specific: ExpressionSpecification[] =
    v === 'moto' ? [['get', 'motorcycle']]
      : v === 'atv' ? [['get', 'atv'], ['get', 'ohv']]
        : v === 'utv' ? [['get', 'ohv'], ['get', 'motorcar']]
          : [['get', 'motorcar']];
  return ['coalesce', ...specific, ['get', 'motor_vehicle'], ['get', 'vehicle'], ['get', 'access'], 'unknown'] as ExpressionSpecification;
}

/** Seasonal / time-restricted ways (seasonal=*, winter_road, *:conditional). */
export const SEASONAL: ExpressionSpecification = ['any',
  ['all', ['has', 'seasonal'], ['!=', ['get', 'seasonal'], 'no']],
  ['==', g('winter_road'), 'yes'],
  ['has', 'access:conditional'], ['has', 'vehicle:conditional'],
  ['has', 'motor_vehicle:conditional'], ['has', 'motorcar:conditional'],
];

/** Road status: closed / seasonal / limited / open / unknown */
export function statusExpr(v: Vehicle): ExpressionSpecification {
  const a = accessExpr(v);
  return ['case',
    ['in', a, ['literal', ILLEGAL]], 'closed',
    SEASONAL, 'seasonal',
    ['in', a, ['literal', LIMITED]], 'limited',
    ['in', a, ['literal', LEGAL]], 'open',
    'unknown',
  ];
}

/**
 * Difficulty 0..3 (easy / moderate / difficult / extreme), derived from
 * tracktype, smoothness, 4wd_only, surface and trail visibility.
 */
export const DIFFICULTY: ExpressionSpecification = ['case',
  ['any',
    isIn('smoothness', ['very_horrible', 'impassable']),
    ['all', isIn('4wd_only', ['yes']), ['any', ['==', g('tracktype'), 'grade5'], isIn('smoothness', ['horrible'])]],
    isIn('trail_visibility', ['bad', 'horrible', 'no']),
  ], 3,
  ['any',
    isIn('4wd_only', ['yes', 'recommended']),
    ['==', g('tracktype'), 'grade5'],
    isIn('smoothness', ['very_bad', 'horrible']),
    isIn('surface', ['mud', 'rock', 'sand']),
  ], 2,
  ['any',
    isIn('tracktype', ['grade3', 'grade4']),
    isIn('smoothness', ['bad']),
    isIn('surface', ['dirt', 'earth', 'ground', 'grass', 'pebblestone', 'stone', 'woodchips']),
    isIn('highway', ['path', 'bridleway']),
  ], 1,
  0,
];

export const DIFFICULTY_COLORS = [COLORS.easy, COLORS.moderate, COLORS.difficult, COLORS.extreme];
const difficultyColor: ExpressionSpecification = ['match', DIFFICULTY, 0, COLORS.easy, 1, COLORS.moderate, 2, COLORS.difficult, COLORS.extreme];

function accessColor(v: Vehicle): ExpressionSpecification {
  return ['match', statusExpr(v),
    'open', COLORS.legal, 'limited', COLORS.destination, 'seasonal', COLORS.seasonal, 'closed', COLORS.illegal, COLORS.unknown];
}

/** Which ways are shown at all for a vehicle (narrow paths only for motorcycles / ATVs). */
function vehicleFilter(v: Vehicle): ExpressionSpecification | null {
  if (v === 'moto' || v === 'atv') return null;
  return ['any',
    ['!', isIn('highway', ['path', 'bridleway', 'byway'])],
    isIn('motorcar', ['yes', 'permissive', 'designated']),
    isIn('motor_vehicle', ['yes', 'permissive', 'designated']),
    ...(v === 'utv' ? [isIn('ohv', ['yes', 'designated'])] : []),
  ] as ExpressionSpecification;
}

/** Extra filter for the offroad lines, by the chosen activity. */
export function activityFilter(a: Activity, v: Vehicle): ExpressionSpecification | null {
  switch (a) {
    case 'dirt':
      return ['!', ['in', ['coalesce', ['get', 'surface'], 'unpaved'], ['literal', PAVED]]];
    case 'hard':
      return ['>=', DIFFICULTY, 2];
    case 'legal':
      return ['!', ['in', accessExpr(v), ['literal', ILLEGAL]]];
    default:
      return null;
  }
}

const ROUGH: ExpressionSpecification = ['>=', DIFFICULTY, 1];

function lineFilters(s: MapSettings): Record<string, ExpressionSpecification | null> {
  const dashed: ExpressionSpecification = s.colorBy === 'difficulty'
    ? ['in', accessExpr(s.vehicle), ['literal', ILLEGAL]] // closed ways dashed when coloured by difficulty
    : ROUGH; // rough ways dashed when coloured by access
  return {
    'orm-offroad-casing': null,
    'orm-offroad-solid': ['!', dashed],
    'orm-offroad-dashed': dashed,
    'orm-offroad-label': ['has', 'name'],
  };
}

function combine(...parts: (ExpressionSpecification | null)[]): ExpressionSpecification | null {
  const p = parts.filter(Boolean) as ExpressionSpecification[];
  if (!p.length) return null;
  return p.length === 1 ? p[0] : ['all', ...p] as ExpressionSpecification;
}

export function offroadFilter(layerId: string, s: MapSettings): ExpressionSpecification | null {
  return combine(lineFilters(s)[layerId] ?? null, vehicleFilter(s.vehicle), activityFilter(s.activity, s.vehicle));
}

export function offroadColor(s: MapSettings): ExpressionSpecification {
  return s.colorBy === 'difficulty' ? difficultyColor : accessColor(s.vehicle);
}

const width = (base: number): ExpressionSpecification => ['interpolate', ['exponential', 1.6], ['zoom'], 8, base * 0.6, 12, base * 1.6, 16, base * 5];

export const OFFROAD_LAYER_IDS = ['orm-offroad-casing', 'orm-offroad-solid', 'orm-offroad-dashed', 'orm-offroad-label'];
export const OFFROAD_COLORED_IDS = ['orm-offroad-solid', 'orm-offroad-dashed'];
export const BARRIER_LAYER_IDS = ['orm-barriers'];
export const FORD_LAYER_IDS = ['orm-fords'];
export const POI_LAYER_IDS = ['orm-pois', 'orm-pois-label'];
export const AREA_LAYER_IDS = ['orm-areas-fill', 'orm-areas-line'];
export const HILLSHADE_LAYER_IDS = ['orm-hillshade'];
export const CONTOUR_LAYER_IDS = ['orm-contours', 'orm-contours-label'];

function offroadLayers(s: MapSettings): LayerSpecification[] {
  const color = offroadColor(s);
  const layers: LayerSpecification[] = [
    {
      // white halo so the coloured lines read well on any background
      id: 'orm-offroad-casing', type: 'line', source: 'offroad', 'source-layer': 'offroad', minzoom: 10,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#ffffff', 'line-width': width(2.4), 'line-opacity': 0.85 },
    },
    {
      id: 'orm-offroad-solid', type: 'line', source: 'offroad', 'source-layer': 'offroad',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': color, 'line-width': width(1.5), 'line-opacity': 0.95 },
    },
    {
      id: 'orm-offroad-dashed', type: 'line', source: 'offroad', 'source-layer': 'offroad',
      layout: { 'line-join': 'round' },
      paint: { 'line-color': color, 'line-width': width(1.5), 'line-opacity': 0.95, 'line-dasharray': [2, 1.2] },
    },
  ];
  return layers.map((l) => {
    const f = offroadFilter(l.id, s);
    return (f ? { ...l, filter: f } : l) as LayerSpecification;
  });
}

const AREA_COLOR: ExpressionSpecification = ['match', ['get', 'kind'], 'protected', '#34a853', 'military', '#8e5b3a', 'private', '#ff3b30', '#888'];

function areaLayers(): LayerSpecification[] {
  return [
    {
      id: 'orm-areas-fill', type: 'fill', source: 'offroad', 'source-layer': 'areas',
      paint: { 'fill-color': AREA_COLOR, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 7, 0.06, 13, 0.1] },
    },
    {
      id: 'orm-areas-line', type: 'line', source: 'offroad', 'source-layer': 'areas',
      paint: {
        'line-color': AREA_COLOR, 'line-opacity': 0.7,
        'line-width': ['interpolate', ['linear'], ['zoom'], 7, 0.8, 14, 2],
        'line-dasharray': ['match', ['get', 'kind'], 'private', ['literal', [2, 2]], ['literal', [4, 2]]],
      },
    },
  ];
}

export const NATURA_LAYERS: LayerSpecification[] = [
  {
    id: 'orm-natura-fill', type: 'fill', source: 'natura2000',
    paint: {
      'fill-color': ['match', ['get', 'type'], 'A', '#00a3a3', 'B', '#2e9e4f', '#1f8a70'],
      'fill-opacity': ['interpolate', ['linear'], ['zoom'], 6, 0.12, 13, 0.16],
    },
  },
  {
    id: 'orm-natura-line', type: 'line', source: 'natura2000',
    paint: {
      'line-color': ['match', ['get', 'type'], 'A', '#008b8b', 'B', '#237a3c', '#1a6f5a'],
      'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.6, 14, 2.2], 'line-opacity': 0.85,
    },
  },
  {
    id: 'orm-natura-label', type: 'symbol', source: 'natura2000', minzoom: 11,
    layout: {
      'text-field': ['get', 'name'], 'text-font': ['Noto Sans Italic'], 'text-size': 11,
      'symbol-placement': 'line', 'text-max-angle': 30, 'symbol-spacing': 400,
    },
    paint: { 'text-color': '#145c44', 'text-halo-color': 'rgba(255,255,255,0.85)', 'text-halo-width': 1.4 },
  },
];
export const NATURA_LAYER_IDS = NATURA_LAYERS.map((l) => l.id);

function offroadSymbolLayers(s: MapSettings): LayerSpecification[] {
  const label = offroadFilter('orm-offroad-label', s);
  return [
    {
      id: 'orm-offroad-label', type: 'symbol', source: 'offroad', 'source-layer': 'offroad', minzoom: 12,
      ...(label ? { filter: label } : {}),
      layout: {
        'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Italic'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 12, 11, 16, 14], 'text-offset': [0, 0.9],
      },
      paint: { 'text-color': '#2b2116', 'text-halo-color': '#fff', 'text-halo-width': 2 },
    } as LayerSpecification,
    {
      id: 'orm-fords', type: 'circle', source: 'offroad', 'source-layer': 'fords', minzoom: 13,
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 13, 3.5, 16, 6],
        'circle-color': '#5ac8fa', 'circle-stroke-color': '#0b4f6c', 'circle-stroke-width': 1.5,
      },
    },
    {
      id: 'orm-barriers', type: 'circle', source: 'offroad', 'source-layer': 'barriers', minzoom: 13,
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 3, 16, 6],
        'circle-color': ['match', ['get', 'barrier'], ['gate', 'lift_gate', 'swing_gate', 'sliding_gate'], '#ff3b30', '#3a3a3c'],
        'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5,
      },
    },
    {
      id: 'orm-pois', type: 'circle', source: 'offroad', 'source-layer': 'pois', minzoom: 13,
      paint: {
        'circle-radius': 5,
        'circle-color': [
          'case',
          ['==', ['get', 'amenity'], 'fuel'], '#1c1c1e',
          ['any', ['==', ['get', 'amenity'], 'drinking_water'], ['==', ['get', 'amenity'], 'water_point'], ['==', ['get', 'natural'], 'spring']], '#0a84ff',
          ['==', ['get', 'tourism'], 'camp_site'], '#30a14e',
          ['==', ['get', 'tourism'], 'viewpoint'], '#af52de',
          ['==', ['get', 'natural'], 'peak'], '#8e5b3a',
          '#ff7a1a',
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

function reliefLayers(o: StyleOptions, dark: boolean): LayerSpecification[] {
  const out: LayerSpecification[] = [];
  if (o.terrain) {
    out.push({
      id: 'orm-hillshade', type: 'hillshade', source: 'hillshade-dem',
      paint: {
        'hillshade-exaggeration': 0.35,
        'hillshade-shadow-color': dark ? '#000000' : '#5a4a3a',
        'hillshade-highlight-color': dark ? '#3a3a3a' : '#ffffff',
        'hillshade-accent-color': dark ? '#000' : '#6b5b4b',
      },
    } as LayerSpecification);
  }
  if (o.contours) {
    const c = dark ? 'rgba(220,200,170,0.45)' : 'rgba(120,85,50,0.45)';
    out.push({
      id: 'orm-contours', type: 'line', source: 'contours', 'source-layer': 'contours', minzoom: 11,
      paint: { 'line-color': c, 'line-width': ['match', ['get', 'level'], 1, 1.1, 0.5] },
    } as LayerSpecification);
  }
  return out;
}

function contourLabel(dark: boolean): LayerSpecification {
  return {
    id: 'orm-contours-label', type: 'symbol', source: 'contours', 'source-layer': 'contours', minzoom: 13,
    filter: ['>', ['get', 'level'], 0],
    layout: {
      'symbol-placement': 'line', 'text-field': ['concat', ['number-format', ['get', 'ele'], {}], ' m'],
      'text-font': ['Noto Sans Regular'], 'text-size': 10, 'text-max-angle': 25,
    },
    paint: { 'text-color': dark ? '#d8c8b0' : '#7a5a3a', 'text-halo-color': dark ? '#000' : '#fff', 'text-halo-width': 1.2 },
  } as LayerSpecification;
}

export function buildStyle(o: StyleOptions): StyleSpecification {
  const origin = location.origin;
  const fl = o.flavor === 'terrain' ? terrainFlavor() : namedFlavor(o.flavor);
  const dark = o.flavor === 'dark';
  const sprite = o.flavor === 'terrain' ? 'light' : o.flavor;
  const base = basemapLayers('protomaps', fl, { lang }) as LayerSpecification[];
  // relief goes right above landcover/water, below roads
  const firstRoad = base.findIndex((l) => /^roads?_|^roads/.test(l.id));
  const firstSymbol = base.findIndex((l) => l.type === 'symbol');
  const atRelief = firstRoad < 0 ? (firstSymbol < 0 ? base.length : firstSymbol) : firstRoad;
  const at = firstSymbol < 0 ? base.length : firstSymbol;
  const all = [
    ...base.slice(0, atRelief),
    ...reliefLayers(o, dark),
    ...base.slice(atRelief, at),
    ...areaLayers(),
    ...offroadLayers(o),
    ...base.slice(at),
    ...(o.contours ? [contourLabel(dark)] : []),
    ...offroadSymbolLayers(o),
  ];
  const sources: Record<string, SourceSpecification> = {
    protomaps: {
      type: 'vector',
      tiles: ['orm://basemap/{z}/{x}/{y}'],
      maxzoom: 14,
      attribution: '<a href="https://protomaps.com" target="_blank">Protomaps</a> © <a href="https://openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>',
    },
    offroad: { type: 'vector', tiles: ['orm://offroad/{z}/{x}/{y}'], minzoom: 7, maxzoom: 14 },
  };
  if (o.terrain) {
    const dem = {
      type: 'raster-dem' as const, tiles: ['orm://terrain/{z}/{x}/{y}'], encoding: 'terrarium' as const, tileSize: 512,
      maxzoom: o.terrain.maxzoom,
    };
    sources['terrain-dem'] = { ...dem, attribution: '<a href="https://mapterhorn.com" target="_blank">Mapterhorn</a>' };
    sources['hillshade-dem'] = dem;
  }
  if (o.contours) sources.contours = { type: 'vector', tiles: [o.contours], maxzoom: 15 };
  return {
    version: 8,
    glyphs: `${origin}/map-assets/fonts/{fontstack}/{range}.pbf`,
    sprite: `${origin}/map-assets/sprites/v4/${sprite}`,
    sources,
    layers: all,
  };
}

// ------------------------------------------------------------------ the same rules in plain JS (popups, lists)
type Props = Record<string, unknown>;
const ps = (p: Props, k: string) => (p[k] == null ? '' : String(p[k]));

export function difficultyOf(p: Props): 0 | 1 | 2 | 3 {
  const sm = ps(p, 'smoothness'), tt = ps(p, 'tracktype'), wd = ps(p, '4wd_only'), su = ps(p, 'surface');
  if (['very_horrible', 'impassable'].includes(sm) || (wd === 'yes' && (tt === 'grade5' || sm === 'horrible'))
    || ['bad', 'horrible', 'no'].includes(ps(p, 'trail_visibility'))) return 3;
  if (['yes', 'recommended'].includes(wd) || tt === 'grade5' || ['very_bad', 'horrible'].includes(sm) || ['mud', 'rock', 'sand'].includes(su)) return 2;
  if (['grade3', 'grade4'].includes(tt) || sm === 'bad' || ['dirt', 'earth', 'ground', 'grass', 'pebblestone', 'stone', 'woodchips'].includes(su)
    || ['path', 'bridleway'].includes(ps(p, 'highway'))) return 1;
  return 0;
}

export function accessOf(p: Props, v: Vehicle): string {
  const specific = v === 'moto' ? ['motorcycle'] : v === 'atv' ? ['atv', 'ohv'] : v === 'utv' ? ['ohv', 'motorcar'] : ['motorcar'];
  for (const k of [...specific, 'motor_vehicle', 'vehicle', 'access']) if (ps(p, k)) return ps(p, k);
  return 'unknown';
}

export function isSeasonal(p: Props) {
  return (ps(p, 'seasonal') !== '' && ps(p, 'seasonal') !== 'no') || ps(p, 'winter_road') === 'yes'
    || ['access:conditional', 'vehicle:conditional', 'motor_vehicle:conditional', 'motorcar:conditional'].some((k) => ps(p, k));
}

export type Status = 'closed' | 'seasonal' | 'limited' | 'open' | 'unknown';
export function statusOf(p: Props, v: Vehicle): Status {
  const a = accessOf(p, v);
  if (ILLEGAL.includes(a)) return 'closed';
  if (isSeasonal(p)) return 'seasonal';
  if (LIMITED.includes(a)) return 'limited';
  if (LEGAL.includes(a)) return 'open';
  return 'unknown';
}

export const STATUS_COLORS: Record<Status, string> = {
  open: COLORS.legal, limited: COLORS.destination, seasonal: COLORS.seasonal, closed: COLORS.illegal, unknown: COLORS.unknown,
};
