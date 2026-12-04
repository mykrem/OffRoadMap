import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { spawn } from 'node:child_process';
import { PMTiles } from 'pmtiles';
import { config, paths } from './config.js';
import { requireUser } from './auth.js';
import { getSetting } from './db.js';

/** pmtiles Source reading byte ranges from a local file. */
class NodeFileSource {
  constructor(file) {
    this.file = file;
    this.fh = fs.promises.open(file, 'r');
  }
  getKey() { return this.file; }
  async getBytes(offset, length) {
    const fh = await this.fh;
    const buf = Buffer.allocUnsafeSlow(length);
    const { bytesRead } = await fh.read(buf, 0, length, offset);
    return { data: buf.buffer.slice(0, bytesRead) };
  }
  async close() { (await this.fh).close().catch(() => {}); }
}

/** layer -> [{ id, file, mtime, pm, header }] */
const layers = { basemap: [], offroad: [], terrain: [] };
let version = Date.now();

async function openArchive(id, file, previous) {
  const stat = fs.statSync(file);
  const old = previous.find((e) => e.file === file && e.mtime === stat.mtimeMs);
  if (old) return old;
  const source = new NodeFileSource(file);
  const pm = new PMTiles(source);
  const header = await pm.getHeader();
  return { id, file, mtime: stat.mtimeMs, size: stat.size, source, pm, header };
}

export async function reloadTiles(log = console) {
  const next = { basemap: [], offroad: [], terrain: [] };
  for (const [layer, dir] of [['basemap', paths.basemapDir], ['terrain', paths.terrainDir]]) {
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.pmtiles')).sort();
    for (const f of files) {
      try {
        next[layer].push(await openArchive(f.replace(/\.pmtiles$/, ''), path.join(dir, f), layers[layer]));
      } catch (err) { log.error?.(`cannot open ${f}: ${err.message}`); }
    }
  }
  if (fs.existsSync(paths.offroadFile)) {
    try { next.offroad.push(await openArchive('offroad', paths.offroadFile, layers.offroad)); }
    catch (err) { log.error?.(`cannot open offroad overlay: ${err.message}`); }
  }
  for (const key of Object.keys(layers)) {
    for (const old of layers[key]) if (!next[key].includes(old)) old.source.close();
    layers[key] = next[key];
  }
  version = Date.now();
}

function tileBounds(z, x, y) {
  const n = 2 ** z;
  const lon = (xx) => (xx / n) * 360 - 180;
  const lat = (yy) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * yy) / n))) * 180) / Math.PI;
  return [lon(x), lat(y + 1), lon(x + 1), lat(y)];
}

const IMAGE_TYPES = { 2: 'image/png', 3: 'image/jpeg', 4: 'image/webp', 5: 'image/avif' };
const intersects = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
const headerBounds = (h) => [h.minLon, h.minLat, h.maxLon, h.maxLat];

export function tilesInfo() {
  const describe = (e) => ({
    id: e.id, size: e.size, bounds: headerBounds(e.header), minzoom: e.header.minZoom, maxzoom: e.header.maxZoom,
  });
  return {
    version, maxzoom: config.maxZoom,
    basemap: layers.basemap.map(describe), offroad: layers.offroad.map(describe), terrain: layers.terrain.map(describe),
  };
}

// ---- pmtiles CLI (extracts) ----
let queue = Promise.resolve();
function serial(fn) {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

export function runPmtiles(args, onLine) {
  return new Promise((resolve, reject) => {
    const child = spawn(config.pmtilesBin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let tail = '';
    const handle = (chunk) => {
      const text = chunk.toString();
      tail = (tail + text).slice(-4000);
      if (onLine) for (const line of text.split(/[\r\n]+/)) if (line.trim()) onLine(line.trim());
    };
    child.stdout.on('data', handle);
    child.stderr.on('data', handle);
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`pmtiles exited with ${code}: ${tail.slice(-500)}`))));
  });
}

function cleanupExtracts() {
  const cutoff = Date.now() - 6 * 3600_000;
  for (const f of fs.readdirSync(paths.extractDir)) {
    const p = path.join(paths.extractDir, f);
    try { if (fs.statSync(p).mtimeMs < cutoff) fs.rmSync(p, { force: true }); } catch { /* ignore */ }
  }
}
setInterval(cleanupExtracts, 30 * 60_000).unref();

function parseBbox(v) {
  const b = (Array.isArray(v) ? v : String(v || '').split(',')).map(Number);
  if (b.length !== 4 || b.some((n) => !Number.isFinite(n))) return null;
  const [w, s, e, n] = b;
  if (w >= e || s >= n || w < -180 || e > 180 || s < -85.06 || n > 85.06) return null;
  return b;
}

export function tileRoutes(app) {
  app.get('/api/tiles/info', { preHandler: requireUser }, async () => tilesInfo());

  app.get('/tiles/:layer/:z/:x/:y', { preHandler: requireUser }, async (req, reply) => {
    const entries = layers[req.params.layer];
    const z = parseInt(req.params.z, 10);
    const x = parseInt(req.params.x, 10);
    const y = parseInt(req.params.y, 10);
    if (!entries || ![z, x, y].every(Number.isInteger) || z < 0 || z > 22) return reply.code(404).send();
    const tb = tileBounds(z, x, y);
    for (const e of entries) {
      if (z < e.header.minZoom || z > e.header.maxZoom || !intersects(tb, headerBounds(e.header))) continue;
      const res = await e.pm.getZxy(z, x, y);
      if (res?.data?.byteLength) {
        reply.header('cache-control', 'private, max-age=86400');
        const raw = Buffer.from(res.data);
        const image = IMAGE_TYPES[e.header.tileType];
        if (image) return reply.header('content-type', image).send(raw);
        // pmtiles has already decompressed the tile; re-gzip for the network if the client accepts it
        reply.header('content-type', 'application/vnd.mapbox-vector-tile');
        reply.header('vary', 'accept-encoding');
        if (/\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
          reply.header('content-encoding', 'gzip');
          return reply.send(zlib.gzipSync(raw, { level: 4 }));
        }
        return reply.send(raw);
      }
    }
    return reply.code(204).header('cache-control', 'private, max-age=86400').send();
  });

  /** Server regions (countries) a user can download as a whole. */
  app.get('/api/regions', { preHandler: requireUser }, async () => {
    const regions = getSetting('regions', []);
    return regions.map((r) => {
      const e = layers.basemap.find((b) => b.id === r.id);
      const tr = layers.terrain.find((b) => b.id === r.id);
      return {
        id: r.id, name: r.name, bbox: r.bbox, basemapSize: e?.size ?? 0, terrainSize: tr?.size ?? 0,
        ready: !!e, updatedAt: r.basemap?.updatedAt ?? null,
      };
    }).filter((r) => r.ready);
  });

  /**
   * Prepare offline packs: one .pmtiles per source archive, cut with `pmtiles extract`.
   * body: { bbox, maxzoom } for a visible area, or { regionId, maxzoom } for a whole country.
   * A whole country at full detail is served straight from the server file (no copy).
   */
  app.post('/api/offline/prepare', { preHandler: requireUser }, async (req, reply) => {
    const maxzoom = Math.min(Math.max(parseInt(req.body?.maxzoom, 10) || 13, 6), config.maxZoom);
    const regionId = req.body?.regionId ? String(req.body.regionId) : null;
    let bbox;
    if (regionId) {
      const r = getSetting('regions', []).find((x) => x.id === regionId);
      const e = layers.basemap.find((b) => b.id === regionId);
      if (!r || !e) return reply.code(404).send({ error: 'unknown_region' });
      bbox = headerBounds(e.header);
    } else {
      bbox = parseBbox(req.body?.bbox);
      if (!bbox) return reply.code(400).send({ error: 'invalid_bbox' });
      const area = (bbox[2] - bbox[0]) * (bbox[3] - bbox[1]);
      if (area > 40) return reply.code(400).send({ error: 'area_too_large' });
    }

    const withTerrain = req.body?.terrain !== false;
    const packs = [];
    for (const [layer, entries] of Object.entries(layers)) {
      if (layer === 'terrain' && !withTerrain) continue;
      for (const e of entries) {
        if (regionId && layer !== 'offroad' && e.id !== regionId) continue; // only the country itself
        const hb = headerBounds(e.header);
        if (!intersects(bbox, hb)) continue;
        const clip = [Math.max(bbox[0], hb[0]), Math.max(bbox[1], hb[1]), Math.min(bbox[2], hb[2]), Math.min(bbox[3], hb[3])];
        const z = Math.min(maxzoom, e.header.maxZoom);
        if (regionId && layer !== 'offroad' && z >= e.header.maxZoom) {
          const id = layer === 'basemap' ? `full-${e.id}` : `fullterrain-${e.id}`;
          packs.push({ id, layer, source: e.id, bounds: hb, maxzoom: e.header.maxZoom, size: e.size });
          continue;
        }
        const id = crypto.createHash('sha1').update(JSON.stringify([layer, e.file, e.mtime, clip, z])).digest('hex');
        const out = path.join(paths.extractDir, `${id}.pmtiles`);
        if (!fs.existsSync(out)) {
          await serial(async () => {
            if (fs.existsSync(out)) return;
            const tmp = `${out}.part`;
            await runPmtiles(['extract', e.file, tmp, `--bbox=${clip.join(',')}`, `--maxzoom=${z}`]);
            fs.renameSync(tmp, out);
          });
        } else {
          const t = new Date();
          fs.utimesSync(out, t, t);
        }
        packs.push({ id, layer, source: e.id, bounds: clip, maxzoom: z, size: fs.statSync(out).size });
      }
    }
    return { packs };
  });

  /** Download a prepared pack. Supports `Range: bytes=N-` so the phone can resume. */
  app.get('/api/offline/file/:id', { preHandler: requireUser }, async (req, reply) => {
    const { id } = req.params;
    let file;
    if (/^[a-f0-9]{40}$/.test(id)) file = path.join(paths.extractDir, `${id}.pmtiles`);
    else if (/^full-[a-z0-9-]+$/.test(id)) file = layers.basemap.find((b) => b.id === id.slice(5))?.file;
    else if (/^fullterrain-[a-z0-9-]+$/.test(id)) file = layers.terrain.find((b) => b.id === id.slice(12))?.file;
    if (!file || !fs.existsSync(file)) return reply.code(404).send({ error: 'expired' });
    const size = fs.statSync(file).size;
    reply.header('content-type', 'application/octet-stream');
    reply.header('cache-control', 'no-store');
    reply.header('accept-ranges', 'bytes');
    const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
    if (m) {
      const start = Number(m[1]);
      const end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
      if (start >= size || start > end) return reply.code(416).header('content-range', `bytes */${size}`).send();
      reply.code(206).header('content-range', `bytes ${start}-${end}/${size}`).header('content-length', end - start + 1);
      return reply.send(fs.createReadStream(file, { start, end }));
    }
    reply.header('content-length', size);
    return reply.send(fs.createReadStream(file));
  });
}
