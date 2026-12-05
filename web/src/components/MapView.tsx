import { useEffect, useRef } from 'preact/hooks';
import * as maplibregl from 'maplibre-gl';
import type { Map as MlMap, GeoJSONSource, MapGeoJSONFeature, LayerSpecification } from 'maplibre-gl';
import type { FeatureCollection } from 'geojson';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  buildStyle, offroadFilter, offroadColor, COLORS, OFFROAD_LAYER_IDS, OFFROAD_COLORED_IDS, BARRIER_LAYER_IDS, FORD_LAYER_IDS,
  POI_LAYER_IDS, AREA_LAYER_IDS, HILLSHADE_LAYER_IDS, CONTOUR_LAYER_IDS, NATURA_LAYERS, NATURA_LAYER_IDS,
  DIFFICULTY_COLORS, STATUS_COLORS, difficultyOf, statusOf, accessOf, type MapSettings,
} from '../mapstyle';
import { carMode, highlight, locMode, measure, members, navTarget, planner, position } from '../uistate';
import { heading } from '../heading';
import { subscribe, tracks, waypoints } from '../store';
import { recorder } from '../recorder';
import { listRegions, onPacksChanged } from '../offline';
import { contourTilesUrl } from '../terrain';
import { loadNatura } from '../natura';
import { addWaypointIcons, catById } from '../wpcats';
import { addPoiIcons, handleMissingPoiIcon, poiKind, poiName, poiSvg } from '../poiicons';
import { addPlannerPoint } from '../planner';
import { community, communitySelected, loadCommunity } from '../community';
import { lang, t } from '../i18n';

export interface Overlays {
  offroad: boolean;
  barriers: boolean;
  fords: boolean;
  pois: boolean;
  tracks: boolean;
  waypoints: boolean;
  regions: boolean;
  hillshade: boolean;
  contours: boolean;
  areas: boolean;
  natura2000: boolean;
  members: boolean;
  community: boolean;
}

export let mapInstance: MlMap | null = null;
export let geolocateControl: maplibregl.GeolocateControl | null = null;

const VIEW_KEY = 'mapView';
const EMPTY_FC: FeatureCollection = { type: 'FeatureCollection', features: [] };
export const COMMUNITY_COLOR = '#bf5af2';

function tracksFC(): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: tracks().filter((tr) => tr.data.visible !== false && tr.data.coords.length > 1).map((tr) => ({
      type: 'Feature',
      properties: { id: tr.id, name: tr.data.name, color: tr.data.color || (tr.data.source === 'planned' ? COLORS.route : COLORS.track) },
      geometry: { type: 'LineString', coordinates: tr.data.coords.map((c) => [c[0], c[1]]) },
    })),
  };
}

function waypointsFC(): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: waypoints().map((w) => {
      const cat = catById(w.data.cat);
      return {
        type: 'Feature',
        properties: { id: w.id, name: w.data.name, cat: cat.id, color: w.data.cat ? cat.color : (w.data.color || COLORS.waypoint) },
        geometry: { type: 'Point', coordinates: [w.data.lon, w.data.lat] },
      };
    }),
  };
}

function recordingFC(): FeatureCollection {
  if (recorder.coords.length < 2) return EMPTY_FC;
  return {
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: recorder.coords.map((c) => [c[0], c[1]]) } }],
  };
}

function membersFC(): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: members.get().map((m) => ({
      type: 'Feature',
      properties: { id: m.userId, name: m.username, initial: m.username.slice(0, 1).toUpperCase(), age: Math.round((Date.now() - m.updatedAt) / 60000) },
      geometry: { type: 'Point', coordinates: [m.lon, m.lat] },
    })),
  };
}

function plannerFC(): FeatureCollection {
  const p = planner.get();
  return {
    type: 'FeatureCollection',
    features: [
      ...p.legs.map((l) => ({
        type: 'Feature' as const,
        properties: { straight: l.source === 'straight' },
        geometry: { type: 'LineString' as const, coordinates: l.coords.map((c) => [c[0], c[1]]) },
      })),
      ...p.points.map((c, i) => ({
        type: 'Feature' as const,
        properties: { label: i === 0 ? 'A' : i === p.points.length - 1 ? 'B' : String(i) },
        geometry: { type: 'Point' as const, coordinates: c },
      })),
    ],
  };
}

async function regionsFC(): Promise<FeatureCollection> {
  const regions = await listRegions();
  return {
    type: 'FeatureCollection',
    features: regions.map((r) => {
      const [w, s, e, n] = r.bbox;
      return {
        type: 'Feature', properties: { name: r.name },
        geometry: { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] },
      };
    }),
  };
}

function setData(map: MlMap, id: string, data: FeatureCollection) {
  (map.getSource(id) as GeoJSONSource | undefined)?.setData(data);
}

function addUserLayers(map: MlMap) {
  addWaypointIcons(map);
  map.addSource('offline-regions', { type: 'geojson', data: EMPTY_FC });
  map.addSource('user-tracks', { type: 'geojson', data: tracksFC() });
  map.addSource('rec-track', { type: 'geojson', data: recordingFC() });
  map.addSource('user-waypoints', { type: 'geojson', data: waypointsFC() });
  map.addSource('members', { type: 'geojson', data: membersFC() });
  map.addSource('planner', { type: 'geojson', data: plannerFC() });
  map.addSource('community', { type: 'geojson', data: community.get() as FeatureCollection, promoteId: 'id' });
  map.addLayer({
    id: 'offline-regions', type: 'line', source: 'offline-regions',
    paint: { 'line-color': '#0f766e', 'line-width': 2, 'line-dasharray': [3, 2], 'line-opacity': 0.8 },
  });
  // community routes: violet halo + difficulty colour core, so they stand apart from OSM roads
  map.addLayer({
    id: 'community-casing', type: 'line', source: 'community',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': COMMUNITY_COLOR, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 4, 14, 9], 'line-opacity': 0.75 },
  });
  map.addLayer({
    id: 'community-line', type: 'line', source: 'community',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': ['match', ['get', 'difficulty'], 0, DIFFICULTY_COLORS[0], 1, DIFFICULTY_COLORS[1], 2, DIFFICULTY_COLORS[2], DIFFICULTY_COLORS[3]],
      'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1.5, 14, 3.5],
    },
  });
  map.addLayer({
    id: 'community-label', type: 'symbol', source: 'community', minzoom: 12,
    layout: {
      'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-size': 12,
      'text-font': ['Noto Sans Medium'], 'text-offset': [0, 1.1], 'symbol-spacing': 400,
    },
    paint: { 'text-color': COMMUNITY_COLOR, 'text-halo-color': '#fff', 'text-halo-width': 1.6 },
  });
  map.addLayer({
    id: 'user-tracks-casing', type: 'line', source: 'user-tracks',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#fff', 'line-width': 7, 'line-opacity': 0.8 },
  });
  map.addLayer({
    id: 'user-tracks', type: 'line', source: 'user-tracks',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': ['get', 'color'], 'line-width': 4 },
  });
  map.addLayer({
    id: 'planner-casing', type: 'line', source: 'planner', filter: ['==', ['geometry-type'], 'LineString'],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#fff', 'line-width': 8, 'line-opacity': 0.9 },
  });
  map.addLayer({
    id: 'planner-line', type: 'line', source: 'planner', filter: ['all', ['==', ['geometry-type'], 'LineString'], ['!', ['get', 'straight']]],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': COLORS.route, 'line-width': 4.5 },
  });
  map.addLayer({
    id: 'planner-straight', type: 'line', source: 'planner', filter: ['all', ['==', ['geometry-type'], 'LineString'], ['get', 'straight']],
    paint: { 'line-color': COLORS.route, 'line-width': 3.5, 'line-dasharray': [1.5, 1.2] },
  });
  map.addLayer({
    id: 'planner-pts', type: 'circle', source: 'planner', filter: ['==', ['geometry-type'], 'Point'],
    paint: { 'circle-radius': 10, 'circle-color': COLORS.route, 'circle-stroke-color': '#fff', 'circle-stroke-width': 2.5 },
  });
  map.addLayer({
    id: 'planner-labels', type: 'symbol', source: 'planner', filter: ['==', ['geometry-type'], 'Point'],
    layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Medium'], 'text-size': 12, 'text-allow-overlap': true },
    paint: { 'text-color': '#fff' },
  });
  map.addLayer({
    id: 'rec-track', type: 'line', source: 'rec-track',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': COLORS.recording, 'line-width': 5 },
  });
  map.addLayer({
    id: 'user-waypoints', type: 'circle', source: 'user-waypoints',
    paint: { 'circle-radius': 12, 'circle-color': ['get', 'color'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2.5 },
  });
  map.addLayer({
    id: 'user-waypoints-icon', type: 'symbol', source: 'user-waypoints',
    layout: { 'icon-image': ['concat', 'wp-', ['get', 'cat']], 'icon-size': 0.75, 'icon-allow-overlap': true, 'icon-ignore-placement': true },
  });
  map.addLayer({
    id: 'user-waypoints-label', type: 'symbol', source: 'user-waypoints', minzoom: 10,
    layout: {
      'text-field': ['get', 'name'], 'text-font': ['Noto Sans Medium'], 'text-size': 13,
      'text-offset': [0, 1.4], 'text-anchor': 'top', 'text-optional': true,
    },
    paint: { 'text-color': '#1c1c1e', 'text-halo-color': '#fff', 'text-halo-width': 1.6 },
  });
  map.addLayer({
    id: 'members', type: 'circle', source: 'members',
    paint: {
      'circle-radius': 13, 'circle-color': '#5e5ce6', 'circle-stroke-color': '#fff', 'circle-stroke-width': 3,
      'circle-opacity': ['case', ['>', ['get', 'age'], 5], 0.5, 1],
    },
  });
  map.addLayer({
    id: 'members-label', type: 'symbol', source: 'members',
    layout: {
      'text-field': ['format', ['get', 'initial'], { 'font-scale': 1.1 }, '\n', {}, ['get', 'name'], { 'font-scale': 0.85 }],
      'text-font': ['Noto Sans Medium'], 'text-size': 13, 'text-allow-overlap': true, 'text-line-height': 2.3,
      'text-anchor': 'top', 'text-offset': [0, -0.55],
    },
    paint: { 'text-color': '#fff', 'text-halo-color': 'rgba(0,0,0,0.0)' },
  });
  map.addSource('highlight', { type: 'geojson', data: EMPTY_FC });
  map.addSource('measure', { type: 'geojson', data: measureFC() });
  map.addSource('nav-line', { type: 'geojson', data: navFC() });
  map.addLayer({
    id: 'highlight', type: 'line', source: 'highlight',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#ffd60a', 'line-width': 10, 'line-opacity': 0.55 },
  }, map.getLayer('orm-offroad-casing') ? 'orm-offroad-casing' : undefined);
  map.addLayer({
    id: 'nav-line', type: 'line', source: 'nav-line',
    paint: { 'line-color': '#007aff', 'line-width': 2.5, 'line-dasharray': [2, 2] },
  });
  map.addLayer({
    id: 'measure-line', type: 'line', source: 'measure', filter: ['==', ['geometry-type'], 'LineString'],
    paint: { 'line-color': '#111', 'line-width': 3, 'line-dasharray': [1.5, 1] },
  });
  map.addLayer({
    id: 'measure-pts', type: 'circle', source: 'measure', filter: ['==', ['geometry-type'], 'Point'],
    paint: { 'circle-radius': 5, 'circle-color': '#fff', 'circle-stroke-color': '#111', 'circle-stroke-width': 2 },
  });
  setHighlight(map);
  regionsFC().then((fc) => setData(map, 'offline-regions', fc));
}

async function addNatura(map: MlMap) {
  if (map.getSource('natura2000')) return;
  const data = await loadNatura();
  if (!data || map.getSource('natura2000') || !map.isStyleLoaded()) return;
  map.addSource('natura2000', { type: 'geojson', data, attribution: 'Natura 2000 © EEA' });
  const before = map.getLayer('orm-areas-fill') ? 'orm-areas-fill' : map.getLayer('orm-offroad-casing') ? 'orm-offroad-casing' : undefined;
  for (const l of NATURA_LAYERS) {
    map.addLayer(l as LayerSpecification, l.type === 'symbol' ? undefined : before);
  }
}

function measureFC(): FeatureCollection {
  const pts = measure.get().points;
  return {
    type: 'FeatureCollection',
    features: [
      ...pts.map((c) => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'Point' as const, coordinates: c } })),
      ...(pts.length > 1 ? [{ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: pts } }] : []),
    ],
  };
}

function navFC(): FeatureCollection {
  const tg = navTarget.get();
  const p = position.get();
  if (!tg || !p) return EMPTY_FC;
  return {
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[p.coords.longitude, p.coords.latitude], [tg.lon, tg.lat]] } }],
  };
}

function setHighlight(map: MlMap) {
  const h = highlight.get();
  setData(map, 'highlight', h ? { type: 'FeatureCollection', features: [h] } : EMPTY_FC);
}

function applyOffroad(map: MlMap, s: MapSettings) {
  for (const id of OFFROAD_LAYER_IDS) if (map.getLayer(id)) map.setFilter(id, offroadFilter(id, s));
  const color = offroadColor(s);
  for (const id of OFFROAD_COLORED_IDS) if (map.getLayer(id)) map.setPaintProperty(id, 'line-color', color);
}

const COMMUNITY_LAYER_IDS = ['community-casing', 'community-line', 'community-label'];

function applyOverlays(map: MlMap, o: Overlays) {
  const vis = (ids: string[], on: boolean) => ids.forEach((id) => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'));
  vis(OFFROAD_LAYER_IDS, o.offroad);
  vis(BARRIER_LAYER_IDS, o.barriers);
  vis(FORD_LAYER_IDS, o.fords);
  vis(POI_LAYER_IDS, o.pois);
  vis(AREA_LAYER_IDS, o.areas);
  vis(NATURA_LAYER_IDS, o.natura2000);
  vis(HILLSHADE_LAYER_IDS, o.hillshade);
  vis(CONTOUR_LAYER_IDS, o.contours);
  vis(['user-tracks', 'user-tracks-casing'], o.tracks);
  vis(['user-waypoints', 'user-waypoints-icon', 'user-waypoints-label'], o.waypoints);
  vis(['members', 'members-label'], o.members);
  vis(['offline-regions'], o.regions);
  vis(COMMUNITY_LAYER_IDS, o.community);
  if (o.natura2000) addNatura(map).then(() => vis(NATURA_LAYER_IDS, true));
}

const esc = (s: string) => s.replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`);
const pill = (color: string, text: string) => `<span class="pill" style="background:${color}">${esc(text)}</span>`;

function featurePopupHtml(f: MapGeoJSONFeature, s: MapSettings) {
  const p = f.properties as Record<string, string>;
  const layerId = f.layer.id;
  if (layerId.startsWith('orm-natura')) {
    const kind = p.type === 'A' ? t('naturaSpa') : p.type === 'B' ? t('naturaSci') : t('naturaBoth');
    return `<div class="feature-popup"><b>${esc(p.name || 'Natura 2000')}</b><br>${pill('#2e9e4f', 'Natura 2000')}`
      + `<table><tr><th>${esc(t('code'))}</th><td>${esc(p.code || '')}</td></tr><tr><th>${esc(t('type'))}</th><td>${esc(kind)}</td></tr></table>`
      + `<small>${esc(t('naturaNote'))}</small></div>`;
  }
  if (layerId.startsWith('orm-areas')) {
    const kind = p.kind === 'military' ? t('areaMilitary') : p.kind === 'private' ? t('areaPrivate') : t('areaProtected');
    const rows: [string, string | undefined][] = [
      ['protection_title', p.protection_title], ['designation', p.designation], ['protect_class', p.protect_class],
      ['operator', p.operator], ['access', p.access],
    ];
    return `<div class="feature-popup"><b>${esc(p.name || kind)}</b><br>${pill(p.kind === 'private' ? '#ff3b30' : p.kind === 'military' ? '#8e5b3a' : '#34a853', kind)}`
      + `<table>${rows.filter(([, v]) => v).map(([k, v]) => `<tr><th>${k}</th><td>${esc(v!)}</td></tr>`).join('')}</table></div>`;
  }
  const isRoad = layerId.startsWith('orm-offroad');
  let head = '';
  if (isRoad) {
    const d = difficultyOf(p);
    const st = statusOf(p, s.vehicle);
    const dNames = [t('diffEasy'), t('diffModerate'), t('diffDifficult'), t('diffExtreme')];
    const sNames = { open: t('statusOpen'), limited: t('statusLimited'), seasonal: t('statusSeasonal'), closed: t('statusClosed'), unknown: t('statusUnknown') };
    head = `<div>${pill(DIFFICULTY_COLORS[d], dNames[d])}${pill(STATUS_COLORS[st], sNames[st])}</div>`;
  }
  const rows: [string, string | undefined][] = [
    ['highway', p.highway], ['tracktype', p.tracktype], ['surface', p.surface], ['smoothness', p.smoothness],
    ['4wd_only', p['4wd_only']], [t('accessFor'), isRoad ? accessOf(p, s.vehicle) : undefined], ['access', p.access],
    ['motor_vehicle', p.motor_vehicle], ['motorcar', p.motorcar], ['motorcycle', p.motorcycle], ['atv', p.atv],
    ['seasonal', p.seasonal], ['conditional', p['motor_vehicle:conditional'] || p['access:conditional'] || p['motorcar:conditional']],
    ['width', p.width], ['maxweight', p.maxweight], ['barrier', p.barrier], ['locked', p.locked], ['amenity', p.amenity],
    ['tourism', p.tourism], ['natural', p.natural], ['ele', p.ele], ['ford', p.ford],
  ];
  const body = rows.filter(([, v]) => v != null && v !== '' && v !== 'unknown').map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v!)}</td></tr>`).join('');
  const kind = layerId === 'orm-pois' ? poiKind(p) : layerId === 'orm-barriers' ? (p.barrier || 'gate') : layerId === 'orm-fords' ? 'ford' : null;
  if (kind) {
    const kindName = poiName(kind, lang === 'hu');
    const head = `<div class="popup-head">${poiSvg(kind, 34)}<div><b>${esc(p.name || kindName)}</b>${p.name ? `<small>${esc(kindName)}</small>` : ''}</div></div>`;
    const kBody = rows.filter(([k, v]) => v != null && v !== '' && !['amenity', 'tourism', 'natural', 'barrier', 'ford'].includes(k))
      .map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v!)}</td></tr>`).join('');
    return `<div class="feature-popup">${head}<table>${kBody}</table>${layerId === 'orm-pois' ? '' : `<small>${esc(t('legalNote'))}</small>`}</div>`;
  }
  const title = p.name ? `<b>${esc(p.name)}</b>${p.ref ? ` (${esc(p.ref)})` : ''}` : (p.ref ? `<b>${esc(p.ref)}</b>` : '');
  return `<div class="feature-popup">${title}${head}<table>${body}</table><small>${esc(t('legalNote'))}</small></div>`;
}

export function MapView(props: {
  settings: MapSettings;
  overlays: Overlays;
  terrain: { maxzoom: number } | null;
  threeD: boolean;
  onLongPress: (lngLat: { lng: number; lat: number }) => void;
  onWaypointClick: (id: string) => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  const styleFor = (p: typeof props) => buildStyle({
    ...p.settings,
    terrain: p.terrain,
    contours: p.terrain && p.overlays.contours ? contourTilesUrl(p.terrain.maxzoom) : null,
  });

  const applyTerrain = (map: MlMap) => {
    const p = propsRef.current;
    if (p.threeD && p.terrain && map.getSource('terrain-dem')) map.setTerrain({ source: 'terrain-dem', exaggeration: 1.4 });
    else map.setTerrain(null);
  };

  useEffect(() => {
    const saved = JSON.parse(localStorage.getItem(VIEW_KEY) || 'null');
    const map = new maplibregl.Map({
      container: el.current!,
      style: styleFor(props),
      center: saved?.center || [19.5, 47.2],
      zoom: saved?.zoom ?? 6.5,
      attributionControl: { compact: true },
      maxPitch: 75,
    });
    mapInstance = map;
    (window as any).ormMap = map;

    const geo = new maplibregl.GeolocateControl({
      positionOptions: { enableHighAccuracy: true },
      trackUserLocation: true,
      showUserLocation: true,
      showAccuracyCircle: true,
    });
    map.addControl(geo, 'top-right');
    geolocateControl = geo;
    geo.on('geolocate', (p) => position.set(p as unknown as GeolocationPosition));
    geo.on('trackuserlocationstart', () => { if (locMode.get() === 'off') locMode.set('follow'); });
    geo.on('trackuserlocationend', () => {
      // the user moved the map: stop following and turn the map back north-up
      if (locMode.get() === 'heading' && !carMode.get()) map.easeTo({ bearing: 0, duration: 400 });
      locMode.set('off');
    });

    // heading cone on the blue location dot (rotates with the heading, relative to the map)
    let cone: HTMLDivElement | null = null;
    const updateCone = () => {
      const dot = (geo as any)._dotElement as HTMLElement | undefined;
      const h = heading.get();
      if (!dot) return;
      if (!cone || cone.parentElement !== dot) {
        cone = document.createElement('div');
        cone.className = 'heading-cone';
        dot.appendChild(cone);
      }
      const fresh = h && Date.now() - h.at < 15000;
      cone.style.display = fresh ? 'block' : 'none';
      if (fresh) cone.style.transform = `rotate(${h!.deg - map.getBearing()}deg)`;
    };
    // heading-up: turn the map with the heading (marked as a geolocate move so following continues)
    let lastTurn = 0;
    const turnMap = () => {
      const h = heading.get();
      if (!h || locMode.get() !== 'heading' || carMode.get()) return;
      const now = Date.now();
      const diff = Math.abs(((h.deg - map.getBearing() + 540) % 360) - 180);
      if (diff < 2 || now - lastTurn < 120) return;
      lastTurn = now;
      map.rotateTo(h.deg, { duration: 250, easing: (x) => x }, { geolocateSource: true });
    };
    map.on('rotate', updateCone);
    map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');

    loadCommunity();
    map.on('styleimagemissing', (e) => handleMissingPoiIcon(map, e.id));
    map.on('style.load', () => {
      addPoiIcons(map);
      addUserLayers(map);
      applyOverlays(map, propsRef.current.overlays);
      applyTerrain(map);
    });
    map.on('moveend', () => {
      localStorage.setItem(VIEW_KEY, JSON.stringify({ center: map.getCenter().toArray(), zoom: map.getZoom() }));
    });

    map.on('click', (e) => {
      const ms = measure.get();
      if (ms.active) { measure.set({ ...ms, points: [...ms.points, [e.lngLat.lng, e.lngLat.lat]] }); return; }
      if (planner.get().active) { addPlannerPoint([e.lngLat.lng, e.lngLat.lat]); return; }
      const wp = map.queryRenderedFeatures(e.point, { layers: ['user-waypoints'].filter((l) => map.getLayer(l)) });
      if (wp.length) { propsRef.current.onWaypointClick(String(wp[0].properties.id)); return; }
      if (propsRef.current.overlays.community && map.getLayer('community-casing')) {
        const cbox: [[number, number], [number, number]] = [[e.point.x - 10, e.point.y - 10], [e.point.x + 10, e.point.y + 10]];
        const cf = map.queryRenderedFeatures(cbox, { layers: ['community-casing'] });
        if (cf.length) { communitySelected.set(String(cf[0].properties.id)); return; }
      }
      const box: [[number, number], [number, number]] = [[e.point.x - 8, e.point.y - 8], [e.point.x + 8, e.point.y + 8]];
      const order = [...POI_LAYER_IDS, ...BARRIER_LAYER_IDS, ...FORD_LAYER_IDS, ...OFFROAD_LAYER_IDS];
      const feats = map.queryRenderedFeatures(box, { layers: order.filter((l) => map.getLayer(l)) });
      const areas = feats.length ? [] : map.queryRenderedFeatures(e.point, { layers: [...NATURA_LAYER_IDS, ...AREA_LAYER_IDS].filter((l) => map.getLayer(l)) });
      const f = feats[0] || areas[0];
      if (f) {
        new maplibregl.Popup({ maxWidth: '300px' }).setLngLat(e.lngLat).setHTML(featurePopupHtml(f, propsRef.current.settings)).addTo(map);
      }
    });

    // long press (touch) / right click (desktop) => new waypoint
    let pressTimer: number | undefined;
    let startPt: { x: number; y: number } | null = null;
    map.on('touchstart', (e) => {
      if (e.originalEvent.touches.length !== 1) { clearTimeout(pressTimer); return; }
      startPt = e.point;
      const lngLat = e.lngLat;
      pressTimer = window.setTimeout(() => propsRef.current.onLongPress(lngLat), 650);
    });
    map.on('touchmove', (e) => {
      if (startPt && Math.hypot(e.point.x - startPt.x, e.point.y - startPt.y) > 10) clearTimeout(pressTimer);
    });
    map.on('touchend', () => clearTimeout(pressTimer));
    map.on('touchcancel', () => clearTimeout(pressTimer));
    map.on('movestart', () => clearTimeout(pressTimer));
    map.on('contextmenu', (e) => {
      if ((e.originalEvent as PointerEvent).pointerType === 'touch') return;
      propsRef.current.onLongPress(e.lngLat);
    });

    const unsubStore = subscribe(() => {
      setData(map, 'user-tracks', tracksFC());
      setData(map, 'user-waypoints', waypointsFC());
    });
    const unsubRec = recorder.subscribe(() => setData(map, 'rec-track', recordingFC()));
    const unsubPacks = onPacksChanged(() => {
      regionsFC().then((fc) => setData(map, 'offline-regions', fc));
      for (const id of ['protomaps', 'offroad']) (map.getSource(id) as any)?.reload?.();
    });

    // car mode: follow the position, heading-up while moving
    const follow = () => {
      if (!carMode.get()) return;
      const p = position.get();
      if (!p) return;
      const moving = (p.coords.speed ?? 0) > 1.5 && p.coords.heading != null && !Number.isNaN(p.coords.heading);
      map.easeTo({
        center: [p.coords.longitude, p.coords.latitude],
        bearing: moving ? p.coords.heading! : map.getBearing(),
        pitch: 50, zoom: Math.max(map.getZoom(), 14), duration: 800,
      });
    };

    const unsubTools = [
      measure.subscribe(() => setData(map, 'measure', measureFC())),
      navTarget.subscribe(() => setData(map, 'nav-line', navFC())),
      position.subscribe(() => { setData(map, 'nav-line', navFC()); follow(); }),
      highlight.subscribe(() => setHighlight(map)),
      heading.subscribe(() => { updateCone(); turnMap(); }),
      position.subscribe(updateCone),
      locMode.subscribe(() => {
        if (locMode.get() === 'heading') turnMap();
        else if (locMode.get() === 'follow' && Math.abs(map.getBearing()) > 0.5) map.rotateTo(0, { duration: 400 }, { geolocateSource: true });
      }),
      members.subscribe(() => setData(map, 'members', membersFC())),
      planner.subscribe(() => setData(map, 'planner', plannerFC())),
      community.subscribe(() => setData(map, 'community', community.get() as FeatureCollection)),
      carMode.subscribe(() => { if (carMode.get()) { geo.trigger(); follow(); } else map.easeTo({ pitch: 0, bearing: 0 }); }),
      recorder.subscribe(() => { if (recorder.last) position.set(recorder.last); }),
    ];

    return () => {
      unsubTools.forEach((u) => u());
      unsubStore(); unsubRec(); unsubPacks();
      map.remove();
      mapInstance = null;
    };
  }, []);

  // full style rebuild: base flavour, terrain availability, contour source
  const styleKey = `${props.settings.flavor}|${props.terrain?.maxzoom ?? 0}|${props.overlays.contours ? 1 : 0}`;
  const firstStyle = useRef(true);
  useEffect(() => {
    if (firstStyle.current) { firstStyle.current = false; return; }
    mapInstance?.setStyle(styleFor(propsRef.current), { diff: false });
  }, [styleKey]);

  useEffect(() => {
    if (mapInstance?.isStyleLoaded()) applyOffroad(mapInstance, props.settings);
  }, [props.settings.activity, props.settings.vehicle, props.settings.colorBy]);

  useEffect(() => {
    if (mapInstance?.isStyleLoaded()) applyOverlays(mapInstance, props.overlays);
  }, [props.overlays]);

  useEffect(() => {
    const map = mapInstance;
    if (!map) return;
    if (map.isStyleLoaded()) applyTerrain(map);
    map.easeTo({ pitch: props.threeD ? 60 : 0, duration: 600 });
  }, [props.threeD, props.terrain]);

  return <div ref={el} class="map" />;
}
