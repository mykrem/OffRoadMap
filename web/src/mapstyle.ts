import type { StyleSpecification, LayerSpecification, ExpressionSpecification } from 'maplibre-gl';
import { layers as basemapLayers, namedFlavor } from '@protomaps/basemaps';
import { lang } from './i18n';

export type Flavor = 'light' | 'dark' | 'grayscale';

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

const ROUGH: ExpressionSpecification = ['in', ['get', 'tracktype'], ['literal', ['grade3', 'grade4', 'grade5']]];
const width = (base: number): ExpressionSpecification => ['interpolate', ['exponential', 1.6], ['zoom'], 8, base * 0.6, 12, base * 1.6, 16, base * 5];

export const OFFROAD_LAYER_IDS = ['orm-offroad-4wd', 'orm-offroad-smooth', 'orm-offroad-rough', 'orm-offroad-label'];
export const BARRIER_LAYER_IDS = ['orm-barriers'];
export const FORD_LAYER_IDS = ['orm-fords'];
export const POI_LAYER_IDS = ['orm-pois', 'orm-pois-label'];

function offroadLayers(): LayerSpecification[] {
  return [
    {
      id: 'orm-offroad-4wd', type: 'line', source: 'offroad', 'source-layer': 'offroad',
      filter: ['in', ['get', '4wd_only'], ['literal', ['yes', 'recommended']]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#111', 'line-width': width(2.4), 'line-opacity': 0.9 },
    },
    {
      id: 'orm-offroad-smooth', type: 'line', source: 'offroad', 'source-layer': 'offroad',
      filter: ['!', ROUGH],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': accessColor, 'line-width': width(1.3), 'line-opacity': 0.92 },
    },
    {
      id: 'orm-offroad-rough', type: 'line', source: 'offroad', 'source-layer': 'offroad',
      filter: ROUGH,
      layout: { 'line-join': 'round' },
      paint: { 'line-color': accessColor, 'line-width': width(1.3), 'line-opacity': 0.92, 'line-dasharray': [2, 1.2] },
    },
  ];
}

function offroadSymbolLayers(): LayerSpecification[] {
  return [
    {
      id: 'orm-offroad-label', type: 'symbol', source: 'offroad', 'source-layer': 'offroad', minzoom: 13,
      filter: ['has', 'name'],
      layout: {
        'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Italic'],
        'text-size': 12, 'text-offset': [0, 0.9],
      },
      paint: { 'text-color': '#3b2a12', 'text-halo-color': '#fff', 'text-halo-width': 1.5 },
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

export function buildStyle(flavor: Flavor): StyleSpecification {
  const origin = location.origin;
  const base = basemapLayers('protomaps', namedFlavor(flavor), { lang }) as LayerSpecification[];
  const firstSymbol = base.findIndex((l) => l.type === 'symbol');
  const at = firstSymbol < 0 ? base.length : firstSymbol;
  const all = [...base.slice(0, at), ...offroadLayers(), ...base.slice(at), ...offroadSymbolLayers()];
  return {
    version: 8,
    glyphs: `${origin}/map-assets/fonts/{fontstack}/{range}.pbf`,
    sprite: `${origin}/map-assets/sprites/v4/${flavor}`,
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
