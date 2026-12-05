import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { poiKind, poiName, poiSvg } from '../poiicons';
import type { Feature, MultiLineString, Position } from 'geojson';
import { fmtDistance, lang, t } from '../i18n';
import { COLORS, DIFFICULTY_COLORS, difficultyOf } from '../mapstyle';
import { coordsBBox, haversine } from '../geo';
import { highlight } from '../uistate';
import { mapInstance } from './MapView';
import { Sheet } from './ui';

type AccessClass = 'legal' | 'destination' | 'illegal' | 'unknown';

export function accessClass(p: Record<string, unknown>): AccessClass {
  const v = String(p.motorcar ?? p.motor_vehicle ?? p.vehicle ?? p.access ?? 'unknown');
  if (['yes', 'permissive', 'designated', 'public'].includes(v)) return 'legal';
  if (['destination', 'customers', 'delivery', 'permit'].includes(v)) return 'destination';
  if (['no', 'private', 'forestry', 'agricultural', 'military', 'discouraged', 'use_sidepath'].includes(v)) return 'illegal';
  return 'unknown';
}

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

interface TrackResult { name: string; parts: Position[][]; length: number; dist: number; access: AccessClass; difficulty: number }
interface PointResult { name: string; kind: string; lon: number; lat: number; dist: number }

function collect() {
  const m = mapInstance;
  if (!m || !m.isStyleLoaded()) return { tracks: [] as TrackResult[], places: [] as PointResult[], pois: [] as PointResult[] };
  const c = m.getCenter();
  const center: [number, number] = [c.lng, c.lat];

  const byName = new Map<string, { parts: Position[][]; access: Record<AccessClass, number>; diff: number[] }>();
  for (const f of m.querySourceFeatures('offroad', { sourceLayer: 'offroad' })) {
    const name = f.properties?.name;
    if (!name) continue;
    const g = f.geometry;
    const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
    let e = byName.get(name);
    if (!e) { e = { parts: [], access: { legal: 0, destination: 0, illegal: 0, unknown: 0 }, diff: [0, 0, 0, 0] }; byName.set(name, e); }
    for (const l of lines) {
      e.parts.push(l);
      e.access[accessClass(f.properties)] += l.length;
      e.diff[difficultyOf(f.properties)] += l.length;
    }
  }
  const tracks: TrackResult[] = [];
  for (const [name, e] of byName) {
    let length = 0;
    let dist = Infinity;
    const seen = new Set<string>();
    for (const part of e.parts) {
      const key = `${part[0]}|${part[part.length - 1]}|${part.length}`;
      if (seen.has(key)) continue; // same piece from neighbouring tiles
      seen.add(key);
      for (let i = 0; i < part.length; i++) {
        if (i) length += haversine(part[i - 1] as [number, number], part[i] as [number, number]);
        if (i % 4 === 0) dist = Math.min(dist, haversine(center, part[i] as [number, number]));
      }
    }
    const access = (Object.entries(e.access).sort((a, b) => b[1] - a[1])[0][0]) as AccessClass;
    const total = Object.values(e.access).reduce((a, b) => a + b, 0);
    // the hardest level that makes up at least 15 % of the trail
    let difficulty = 0;
    for (let d = 3; d >= 0; d--) if (e.diff[d] >= total * 0.15) { difficulty = d; break; }
    tracks.push({ name, parts: e.parts, length, dist, access, difficulty });
  }
  tracks.sort((a, b) => a.dist - b.dist);

  const points = (source: string, sourceLayer: string, kindOf: (p: Record<string, any>) => string) => {
    const out = new Map<string, PointResult>();
    for (const f of m.querySourceFeatures(source, { sourceLayer })) {
      const name = f.properties?.name;
      if (!name || f.geometry.type !== 'Point') continue;
      const [lon, lat] = f.geometry.coordinates;
      const dist = haversine(center, [lon, lat]);
      const prev = out.get(name);
      if (!prev || dist < prev.dist) out.set(name, { name, kind: kindOf(f.properties), lon, lat, dist });
    }
    return [...out.values()].sort((a, b) => a.dist - b.dist);
  };
  const places = points('protomaps', 'places', (p) => String(p.kind_detail || p.kind || ''));
  const pois = points('offroad', 'pois', (p) => poiKind(p));
  return { tracks: tracks.slice(0, 60), places: places.slice(0, 40), pois: pois.slice(0, 40) };
}

const ACCESS_COLOR: Record<AccessClass, string> = {
  legal: COLORS.legal, destination: COLORS.destination, illegal: COLORS.illegal, unknown: COLORS.unknown,
};

export function DiscoverPanel(props: { onClose: () => void; focusSearch?: boolean }) {
  const [q, setQ] = useState('');
  const [tick, setTick] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const m = mapInstance;
    const f = () => setTick((x) => x + 1);
    m?.on('moveend', f);
    m?.on('idle', f);
    if (props.focusSearch) inputRef.current?.focus();
    return () => { m?.off('moveend', f); m?.off('idle', f); };
  }, []);

  const data = useMemo(collect, [tick]);
  const fq = fold(q.trim());
  const match = (s: string) => !fq || fold(s).includes(fq);
  const coord = q.match(/^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/);

  const showTrack = (tr: TrackResult) => {
    const geom: MultiLineString = { type: 'MultiLineString', coordinates: tr.parts };
    const f: Feature = { type: 'Feature', properties: { name: tr.name }, geometry: geom };
    highlight.set(f);
    const b = coordsBBox(tr.parts.flat().map((p) => [p[0], p[1]] as [number, number]));
    mapInstance?.fitBounds(b, { padding: { top: 80, bottom: 380, left: 40, right: 40 }, maxZoom: 15 });
  };
  const flyTo = (lon: number, lat: number, zoom = 14) => mapInstance?.flyTo({ center: [lon, lat], zoom });

  const tracks = data.tracks.filter((x) => match(x.name));
  const places = data.places.filter((x) => match(x.name));
  const pois = data.pois.filter((x) => match(x.name));

  return (
    <Sheet title={t('navDiscover')} onClose={() => { highlight.set(null); props.onClose(); }}>
      <input ref={inputRef} class="search" type="search" placeholder={t('searchPlaceholder')} value={q}
        onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
      {coord && (
        <button class="btn primary" onClick={() => flyTo(+coord[2], +coord[1], 15)}>{coord[1]}, {coord[2]}</button>
      )}

      <h3>{t('nearbyTracks')}</h3>
      {!tracks.length && <p class="muted small">{t('noResults')}</p>}
      <ul class="list cards">
        {tracks.slice(0, 25).map((tr) => (
          <li key={tr.name} onClick={() => showTrack(tr)}>
            <i class="trail-swatch" style={{ background: DIFFICULTY_COLORS[tr.difficulty] }} />
            <div class="grow">
              <b>{tr.name}</b>
              <div class="muted small">{[t('diffEasy'), t('diffModerate'), t('diffDifficult'), t('diffExtreme')][tr.difficulty]} · ~{fmtDistance(tr.length)} · {fmtDistance(tr.dist)} {t('away')}
                {tr.access !== 'unknown' && <i class="dot" style={{ background: ACCESS_COLOR[tr.access], width: 8, height: 8, marginLeft: 6 }} />}</div>
            </div>
          </li>
        ))}
      </ul>

      {places.length > 0 && <h3>{t('nearbyPlaces')}</h3>}
      <ul class="list compact">
        {places.slice(0, 12).map((p) => (
          <li key={`pl-${p.name}`} onClick={() => flyTo(p.lon, p.lat, 13)}>
            <span class="poi-ico" dangerouslySetInnerHTML={{ __html: poiSvg(p.kind, 28) }} />
            <div class="grow"><b>{p.name}</b><div class="muted small">{poiName(p.kind, lang === 'hu')} · {fmtDistance(p.dist)}</div></div>
          </li>
        ))}
      </ul>

      {pois.length > 0 && <h3>{t('nearbyPois')}</h3>}
      <ul class="list compact">
        {pois.slice(0, 12).map((p) => (
          <li key={`poi-${p.name}`} onClick={() => flyTo(p.lon, p.lat, 15)}>
            <div class="grow"><b>{p.name}</b><div class="muted small">{p.kind} · {fmtDistance(p.dist)}</div></div>
          </li>
        ))}
      </ul>
      <p class="muted small">{t('discoverHint')}</p>
    </Sheet>
  );
}
