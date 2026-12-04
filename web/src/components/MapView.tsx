import { useEffect, useRef } from 'preact/hooks';
import * as maplibregl from 'maplibre-gl';
import type { Map as MlMap, GeoJSONSource, MapGeoJSONFeature } from 'maplibre-gl';
import type { FeatureCollection } from 'geojson';
import 'maplibre-gl/dist/maplibre-gl.css';
import { buildStyle, COLORS, OFFROAD_LAYER_IDS, BARRIER_LAYER_IDS, FORD_LAYER_IDS, POI_LAYER_IDS, type Flavor } from '../mapstyle';
import { subscribe, tracks, waypoints } from '../store';
import { recorder } from '../recorder';
import { listRegions, onPacksChanged } from '../offline';
import { t } from '../i18n';

export interface Overlays {
  offroad: boolean;
  barriers: boolean;
  fords: boolean;
  pois: boolean;
  tracks: boolean;
  waypoints: boolean;
  regions: boolean;
}

export let mapInstance: MlMap | null = null;

const VIEW_KEY = 'mapView';
const EMPTY_FC: FeatureCollection = { type: 'FeatureCollection', features: [] };

function tracksFC(): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: tracks().filter((tr) => tr.data.visible !== false && tr.data.coords.length > 1).map((tr) => ({
      type: 'Feature',
      properties: { id: tr.id, name: tr.data.name, color: tr.data.color || COLORS.track },
      geometry: { type: 'LineString', coordinates: tr.data.coords.map((c) => [c[0], c[1]]) },
    })),
  };
}

function waypointsFC(): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: waypoints().map((w) => ({
      type: 'Feature',
      properties: { id: w.id, name: w.data.name, color: w.data.color || COLORS.waypoint },
      geometry: { type: 'Point', coordinates: [w.data.lon, w.data.lat] },
    })),
  };
}

function recordingFC(): FeatureCollection {
  if (recorder.coords.length < 2) return EMPTY_FC;
  return {
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: recorder.coords.map((c) => [c[0], c[1]]) } }],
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
  map.addSource('offline-regions', { type: 'geojson', data: EMPTY_FC });
  map.addSource('user-tracks', { type: 'geojson', data: tracksFC() });
  map.addSource('rec-track', { type: 'geojson', data: recordingFC() });
  map.addSource('user-waypoints', { type: 'geojson', data: waypointsFC() });
  map.addLayer({
    id: 'offline-regions', type: 'line', source: 'offline-regions',
    paint: { 'line-color': '#0f766e', 'line-width': 2, 'line-dasharray': [3, 2], 'line-opacity': 0.8 },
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
    id: 'rec-track', type: 'line', source: 'rec-track',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': COLORS.recording, 'line-width': 5 },
  });
  map.addLayer({
    id: 'user-waypoints', type: 'circle', source: 'user-waypoints',
    paint: { 'circle-radius': 8, 'circle-color': ['get', 'color'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 },
  });
  map.addLayer({
    id: 'user-waypoints-label', type: 'symbol', source: 'user-waypoints', minzoom: 10,
    layout: {
      'text-field': ['get', 'name'], 'text-font': ['Noto Sans Medium'], 'text-size': 13,
      'text-offset': [0, 1.2], 'text-anchor': 'top', 'text-optional': true,
    },
    paint: { 'text-color': '#1e3a8a', 'text-halo-color': '#fff', 'text-halo-width': 1.6 },
  });
  regionsFC().then((fc) => setData(map, 'offline-regions', fc));
}

function applyOverlays(map: MlMap, o: Overlays) {
  const vis = (ids: string[], on: boolean) => ids.forEach((id) => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'));
  vis(OFFROAD_LAYER_IDS, o.offroad);
  vis(BARRIER_LAYER_IDS, o.barriers);
  vis(FORD_LAYER_IDS, o.fords);
  vis(POI_LAYER_IDS, o.pois);
  vis(['user-tracks', 'user-tracks-casing'], o.tracks);
  vis(['user-waypoints', 'user-waypoints-label'], o.waypoints);
  vis(['offline-regions'], o.regions);
}

const ACCESS_LABEL: Record<string, string> = {
  yes: '✅ yes', permissive: '✅ permissive', designated: '✅ designated', destination: '🟠 destination',
  private: '⛔ private', no: '⛔ no', forestry: '⛔ forestry', agricultural: '⛔ agricultural', permit: '🟠 permit',
};

function featurePopupHtml(f: MapGeoJSONFeature) {
  const p = f.properties as Record<string, string>;
  const rows: [string, string | undefined][] = [
    ['highway', p.highway], ['tracktype', p.tracktype], ['surface', p.surface], ['smoothness', p.smoothness],
    ['4wd_only', p['4wd_only']], ['access', p.access], ['vehicle', p.vehicle],
    ['motor_vehicle', p.motor_vehicle], ['motorcar', p.motorcar], ['seasonal', p.seasonal], ['width', p.width],
    ['maxweight', p.maxweight], ['barrier', p.barrier], ['locked', p.locked], ['amenity', p.amenity], ['tourism', p.tourism],
    ['natural', p.natural], ['ele', p.ele], ['ford', p.ford],
  ];
  const esc = (s: string) => s.replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const body = rows.filter(([, v]) => v != null && v !== '')
    .map(([k, v]) => `<tr><th>${k}</th><td>${esc(ACCESS_LABEL[v!] && /access|vehicle|motor/.test(k) ? ACCESS_LABEL[v!] : v!)}</td></tr>`).join('');
  const title = p.name ? `<b>${esc(p.name)}</b>${p.ref ? ` (${esc(p.ref)})` : ''}` : (p.ref ? `<b>${esc(p.ref)}</b>` : '');
  return `<div class="feature-popup">${title}<table>${body}</table><small>${esc(t('legalNote'))}</small></div>`;
}

export function MapView(props: {
  flavor: Flavor;
  overlays: Overlays;
  onLongPress: (lngLat: { lng: number; lat: number }) => void;
  onWaypointClick: (id: string) => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  useEffect(() => {
    const saved = JSON.parse(localStorage.getItem(VIEW_KEY) || 'null');
    const map = new maplibregl.Map({
      container: el.current!,
      style: buildStyle(props.flavor),
      center: saved?.center || [19.5, 47.2],
      zoom: saved?.zoom ?? 6.5,
      attributionControl: { compact: true },
      maxPitch: 70,
    });
    mapInstance = map;
    (window as any).ormMap = map;

    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
    map.addControl(new maplibregl.GeolocateControl({
      positionOptions: { enableHighAccuracy: true },
      trackUserLocation: true,
      showUserLocation: true,
      showAccuracyCircle: true,
    }), 'top-right');
    map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');

    map.on('style.load', () => {
      addUserLayers(map);
      applyOverlays(map, propsRef.current.overlays);
    });
    map.on('moveend', () => {
      localStorage.setItem(VIEW_KEY, JSON.stringify({ center: map.getCenter().toArray(), zoom: map.getZoom() }));
    });

    // clicks: own waypoints first, then offroad features
    map.on('click', (e) => {
      const wp = map.queryRenderedFeatures(e.point, { layers: ['user-waypoints'].filter((l) => map.getLayer(l)) });
      if (wp.length) { propsRef.current.onWaypointClick(String(wp[0].properties.id)); return; }
      const box: [[number, number], [number, number]] = [[e.point.x - 8, e.point.y - 8], [e.point.x + 8, e.point.y + 8]];
      const layers = [...POI_LAYER_IDS, ...BARRIER_LAYER_IDS, ...FORD_LAYER_IDS, ...OFFROAD_LAYER_IDS].filter((l) => map.getLayer(l));
      const feats = map.queryRenderedFeatures(box, { layers });
      if (feats.length) {
        new maplibregl.Popup({ maxWidth: '300px' }).setLngLat(e.lngLat).setHTML(featurePopupHtml(feats[0])).addTo(map);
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
      // force re-request of tiles so newly downloaded packs are used
      for (const id of ['protomaps', 'offroad']) (map.getSource(id) as any)?.reload?.();
    });

    return () => {
      unsubStore(); unsubRec(); unsubPacks();
      map.remove();
      mapInstance = null;
    };
  }, []);

  const firstFlavor = useRef(true);
  useEffect(() => {
    if (firstFlavor.current) { firstFlavor.current = false; return; }
    mapInstance?.setStyle(buildStyle(props.flavor), { diff: false });
  }, [props.flavor]);

  useEffect(() => {
    if (mapInstance?.isStyleLoaded()) applyOverlays(mapInstance, props.overlays);
  }, [props.overlays]);

  return <div ref={el} class="map" />;
}
