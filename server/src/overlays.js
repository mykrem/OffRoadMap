import fs from 'node:fs';
import path from 'node:path';
import { config, paths } from './config.js';
import { getSetting, setSetting } from './db.js';
import { requireAdmin, requireUser } from './auth.js';
import { enqueue } from './regions.js';

/**
 * Natura 2000 areas as a GeoJSON overlay.
 * Source: EEA Natura 2000 spatial data (ArcGIS REST service), or a GeoJSON uploaded by the admin
 * (e.g. converted from the EEA GeoPackage with ogr2ogr). Features are stored simplified as
 * { code, name, type } (type A = birds directive SPA, B = habitats directive SCI/SAC, C = both).
 */
const FILE = path.join(paths.overlayDir, 'natura2000.geojson');
const META_KEY = 'overlay:natura2000';

// ---------------------------------------------------------------- geometry helpers
export function simplifyRing(pts, tol) {
  if (pts.length <= 4) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  const t2 = tol * tol;
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = pts[a];
    const [bx, by] = pts[b];
    const dx = bx - ax;
    const dy = by - ay;
    const ll = dx * dx + dy * dy || 1e-18;
    let best = -1;
    let bestD = t2;
    for (let i = a + 1; i < b; i++) {
      const t = Math.max(0, Math.min(1, ((pts[i][0] - ax) * dx + (pts[i][1] - ay) * dy) / ll));
      const ex = pts[i][0] - ax - t * dx;
      const ey = pts[i][1] - ay - t * dy;
      const d = ex * ex + ey * ey;
      if (d > bestD) { bestD = d; best = i; }
    }
    if (best >= 0) { keep[best] = 1; stack.push([a, best], [best, b]); }
  }
  const out = pts.filter((_, i) => keep[i]);
  return out.length >= 4 ? out : null;
}

const r5 = (v) => Math.round(v * 1e5) / 1e5;

function cleanGeometry(g, tol) {
  if (!g) return null;
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : null;
  if (!polys) return null;
  const out = [];
  for (const poly of polys) {
    const rings = [];
    for (const ring of poly) {
      if (ring.some((c) => Math.abs(c[0]) > 180 || Math.abs(c[1]) > 90)) throw new Error('not_wgs84');
      const s = simplifyRing(ring.map((c) => [r5(c[0]), r5(c[1])]), tol);
      if (s) rings.push(s);
      else if (!rings.length) break; // outer ring vanished
    }
    if (rings.length) out.push(rings);
  }
  if (!out.length) return null;
  return out.length === 1 ? { type: 'Polygon', coordinates: out[0] } : { type: 'MultiPolygon', coordinates: out };
}

function prop(p, ...names) {
  const keys = Object.keys(p || {});
  for (const n of names) {
    const k = keys.find((x) => x.toLowerCase() === n);
    if (k && p[k] != null && p[k] !== '') return String(p[k]);
  }
  return '';
}

function normalize(features, tol = 0.0001) {
  const out = [];
  for (const f of features) {
    const code = prop(f.properties, 'sitecode', 'site_code', 'code');
    const geometry = cleanGeometry(f.geometry, tol);
    if (!geometry) continue;
    out.push({
      type: 'Feature',
      properties: {
        code,
        name: prop(f.properties, 'sitename', 'site_name', 'name'),
        type: prop(f.properties, 'sitetype', 'site_type', 'type'),
      },
      geometry,
    });
  }
  return out;
}

function readCurrent() {
  if (!fs.existsSync(FILE)) return [];
  try { return JSON.parse(fs.readFileSync(FILE, 'utf8')).features || []; } catch { return []; }
}

/** Replace the features of the given countries (by site code prefix) and write the file. */
function store(features, countries, source) {
  const prefixes = countries.map((c) => c.toUpperCase());
  const kept = readCurrent().filter((f) => !prefixes.some((p) => String(f.properties.code).startsWith(p)));
  const all = [...kept, ...features];
  const tmp = `${FILE}.part`;
  fs.writeFileSync(tmp, JSON.stringify({ type: 'FeatureCollection', features: all }));
  fs.renameSync(tmp, FILE);
  const allCountries = [...new Set(all.map((f) => String(f.properties.code).slice(0, 2)).filter(Boolean))].sort();
  const meta = { count: all.length, size: fs.statSync(FILE).size, updatedAt: Date.now(), countries: allCountries, source };
  setSetting(META_KEY, meta);
  return meta;
}

// ---------------------------------------------------------------- EEA import
async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(120_000), headers: { 'user-agent': 'OffRoadMap' } });
  const text = await res.text();
  if (!res.ok || !/^\s*[[{]/.test(text)) throw new Error(`HTTP ${res.status} – a szolgáltatás nem elérhető (${url.split('?')[0]})`);
  const json = JSON.parse(text);
  if (json.error) throw new Error(json.error.message || 'ArcGIS error');
  return json;
}

async function importFromEea(countries, ctx) {
  const base = config.natura2000Url.replace(/\/+$/, '');
  ctx.step(`Natura 2000 letöltése (EEA): ${countries.join(', ')}`);
  ctx.log(base);
  const info = await getJson(`${base}?f=json`);
  const layerIds = (info.layers || []).map((l) => l.id);
  if (!layerIds.length) layerIds.push(0);
  const where = countries.map((c) => `SITECODE LIKE '${c.toUpperCase().replace(/[^A-Z]/g, '')}%'`).join(' OR ');
  let layer = null;
  for (const id of layerIds) {
    try {
      const c = await getJson(`${base}/${id}/query?${new URLSearchParams({ where, returnCountOnly: 'true', f: 'json' })}`);
      if (c.count > 0) { layer = { id, count: c.count }; break; }
    } catch (err) { ctx.log(`réteg ${id}: ${err.message}`); }
  }
  if (!layer) throw new Error('Nem található Natura 2000 réteg a megadott országkódokkal');
  ctx.log(`réteg ${layer.id}: ${layer.count} terület`);
  const features = [];
  const pageSize = 50;
  for (let offset = 0; offset < layer.count; offset += pageSize) {
    const q = new URLSearchParams({
      where, outFields: 'SITECODE,SITENAME,SITETYPE', returnGeometry: 'true', outSR: '4326', f: 'geojson',
      resultOffset: String(offset), resultRecordCount: String(pageSize), orderByFields: 'SITECODE',
      maxAllowableOffset: '0.0001', geometryPrecision: '5',
    });
    const page = await getJson(`${base}/${layer.id}/query?${q}`);
    features.push(...normalize(page.features || []));
    ctx.job.progress = Math.min(100, Math.round(((offset + pageSize) / layer.count) * 100));
  }
  const meta = store(features, countries, 'EEA');
  ctx.log(`${features.length} terület, ${(meta.size / 1e6).toFixed(1)} MB`);
}

// ---------------------------------------------------------------- routes
export function overlayRoutes(app) {
  app.get('/api/overlays', { preHandler: requireUser }, async () => ({
    natura2000: fs.existsSync(FILE) ? getSetting(META_KEY, null) : null,
  }));

  app.get('/api/overlays/natura2000', { preHandler: requireUser }, async (req, reply) => {
    if (!fs.existsSync(FILE)) return reply.code(404).send({ error: 'not_found' });
    const meta = getSetting(META_KEY, {});
    const etag = `"n2k-${meta.updatedAt || 0}"`;
    if (req.headers['if-none-match'] === etag) return reply.code(304).send();
    reply.header('etag', etag).header('cache-control', 'private, no-cache').header('content-type', 'application/geo+json');
    return reply.send(fs.createReadStream(FILE));
  });

  app.post('/api/admin/overlays/natura2000/import', { preHandler: requireAdmin }, async (req, reply) => {
    const countries = String(req.body?.countries || 'HU').split(/[,\s]+/).map((c) => c.trim().toUpperCase()).filter((c) => /^[A-Z]{2}$/.test(c));
    if (!countries.length) return reply.code(400).send({ error: 'invalid_country' });
    const job = enqueue('natura2000', countries.join(','), (ctx) => importFromEea(countries, ctx));
    return { id: job.id };
  });

  app.addContentTypeParser(['application/geo+json'], { parseAs: 'string', bodyLimit: 300 * 1024 * 1024 }, (req, body, done) => {
    try { done(null, JSON.parse(body)); } catch (err) { done(err); }
  });

  app.post('/api/admin/overlays/natura2000/upload', { preHandler: requireAdmin, bodyLimit: 300 * 1024 * 1024 }, async (req, reply) => {
    const fc = req.body;
    if (!fc || fc.type !== 'FeatureCollection' || !Array.isArray(fc.features)) return reply.code(400).send({ error: 'invalid_geojson' });
    let features;
    try { features = normalize(fc.features); }
    catch (err) {
      if (err.message === 'not_wgs84') return reply.code(400).send({ error: 'not_wgs84' });
      throw err;
    }
    const only = String(req.query.country || '').toUpperCase();
    if (/^[A-Z]{2}$/.test(only)) features = features.filter((f) => f.properties.code.startsWith(only));
    if (!features.length) return reply.code(400).send({ error: 'no_features' });
    const countries = [...new Set(features.map((f) => f.properties.code.slice(0, 2)).filter(Boolean))];
    return store(features, countries, 'upload');
  });

  app.delete('/api/admin/overlays/natura2000', { preHandler: requireAdmin }, async () => {
    fs.rmSync(FILE, { force: true });
    setSetting(META_KEY, null);
    return { ok: true };
  });
}
