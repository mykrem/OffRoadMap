import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { config, paths } from './config.js';
import { getSetting, setSetting } from './db.js';
import { requireAdmin } from './auth.js';
import { reloadTiles, runPmtiles } from './tiles.js';
import { offroadSchema } from './offroad-schema.js';

const CATALOG_FILE = path.join(config.dataDir, 'geofabrik-index.json');
const SAFE_ID = /^[a-z0-9-]+$/;

// ---------------------------------------------------------------- catalog
let catalogCache = null;

function bboxOfGeometry(geom) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  const walk = (c) => {
    if (typeof c[0] === 'number') {
      b[0] = Math.min(b[0], c[0]); b[1] = Math.min(b[1], c[1]);
      b[2] = Math.max(b[2], c[0]); b[3] = Math.max(b[3], c[1]);
    } else c.forEach(walk);
  };
  walk(geom.coordinates);
  return b.map((v) => Math.round(v * 1e4) / 1e4);
}

/** European countries (and their Geofabrik sub-regions) with bounding boxes. */
export async function getCatalog() {
  if (catalogCache) return catalogCache;
  let raw;
  const fresh = fs.existsSync(CATALOG_FILE) && Date.now() - fs.statSync(CATALOG_FILE).mtimeMs < 14 * 86400_000;
  if (fresh) {
    raw = JSON.parse(fs.readFileSync(CATALOG_FILE, 'utf8'));
  } else {
    try {
      const res = await fetch(config.geofabrikIndexUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      raw = await res.json();
      fs.writeFileSync(CATALOG_FILE, JSON.stringify(raw));
    } catch (err) {
      if (!fs.existsSync(CATALOG_FILE)) throw new Error(`Geofabrik index not available: ${err.message}`);
      raw = JSON.parse(fs.readFileSync(CATALOG_FILE, 'utf8'));
    }
  }
  const byId = new Map(raw.features.map((f) => [f.properties.id, f]));
  const inEurope = (f) => {
    const p = f.properties.parent;
    if (p === 'europe') return 1;
    const parent = byId.get(p);
    return parent?.properties.parent === 'europe' ? 2 : 0;
  };
  catalogCache = raw.features
    .filter((f) => f.geometry && f.properties.urls?.pbf && inEurope(f))
    .map((f) => ({
      id: f.properties.id,
      name: String(f.properties.name).replace(/<br\s*\/?>/gi, ' ').replace(/\s+/g, ' ').trim(),
      parent: f.properties.parent,
      level: inEurope(f),
      bbox: bboxOfGeometry(f.geometry),
      pbf: f.properties.urls.pbf,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return catalogCache;
}

// ---------------------------------------------------------------- state
export const listRegions = () => getSetting('regions', []);
const saveRegions = (r) => setSetting('regions', r);
const basemapFile = (id) => path.join(paths.basemapDir, `${id}.pmtiles`);
const osmFile = (id) => path.join(paths.osmDir, `${id}.osm.pbf`);
const terrainFile = (id) => path.join(paths.terrainDir, `${id}.pmtiles`);

/** BRouter 5x5 degree segment tiles covering a bbox, e.g. E15_N45.rd5 */
export function segmentNames(bbox) {
  const names = [];
  for (let lon = Math.floor(bbox[0] / 5) * 5; lon < bbox[2]; lon += 5) {
    for (let lat = Math.floor(bbox[1] / 5) * 5; lat < bbox[3]; lat += 5) {
      names.push(`${lon < 0 ? 'W' : 'E'}${Math.abs(lon)}_${lat < 0 ? 'S' : 'N'}${Math.abs(lat)}.rd5`);
    }
  }
  return names;
}

// ---------------------------------------------------------------- jobs
const jobs = [];
let running = null;
let nextJobId = 1;

function publicJob(j) {
  return {
    id: j.id, type: j.type, regionId: j.regionId, status: j.status, step: j.step, progress: j.progress,
    error: j.error, createdAt: j.createdAt, finishedAt: j.finishedAt, log: j.log.slice(-40),
  };
}

export function enqueue(type, regionId, run) {
  const job = { id: nextJobId++, type, regionId, status: 'queued', step: '', progress: null, log: [], createdAt: Date.now(), run };
  jobs.push(job);
  if (jobs.length > 50) jobs.splice(0, jobs.length - 50);
  pump();
  return job;
}

async function pump() {
  if (running) return;
  const job = jobs.find((j) => j.status === 'queued');
  if (!job) return;
  running = job;
  job.status = 'running';
  const log = (line) => {
    job.log.push(`${new Date().toISOString().slice(11, 19)} ${line}`);
    if (job.log.length > 300) job.log.splice(0, 100);
  };
  try {
    await job.run({ job, log, step: (s) => { job.step = s; job.progress = null; log(`▶ ${s}`); } });
    job.status = 'done';
    log('✔ kész');
  } catch (err) {
    job.status = 'failed';
    job.error = err.message;
    log(`✖ ${err.message}`);
  } finally {
    job.finishedAt = Date.now();
    running = null;
    setImmediate(pump);
  }
}

// ---------------------------------------------------------------- steps
async function latestProtomapsBuild() {
  const res = await fetch(config.protomapsBuildsUrl);
  if (!res.ok) throw new Error(`Protomaps builds: HTTP ${res.status}`);
  const builds = await res.json();
  const keys = builds.map((b) => b.key).filter((k) => /^\d{8}\.pmtiles$/.test(k)).sort();
  if (!keys.length) throw new Error('no Protomaps build found');
  return keys[keys.length - 1];
}

async function buildBasemap(region, ctx) {
  ctx.step('Alaptérkép kivágása (Protomaps / OpenStreetMap)');
  const build = await latestProtomapsBuild();
  ctx.log(`forrás: ${config.protomapsBuildBase}${build}`);
  const out = basemapFile(region.id);
  const tmp = path.join(paths.tmpDir, `${region.id}.basemap.pmtiles`);
  fs.rmSync(tmp, { force: true });
  const pad = 0.02;
  const bbox = [region.bbox[0] - pad, region.bbox[1] - pad, region.bbox[2] + pad, region.bbox[3] + pad];
  let last = 0;
  await runPmtiles(
    ['extract', `${config.protomapsBuildBase}${build}`, tmp, `--bbox=${bbox.join(',')}`, `--maxzoom=${config.maxZoom}`, '--download-threads=4'],
    (line) => {
      const m = line.match(/(\d{1,3})%/);
      if (m) ctx.job.progress = Number(m[1]);
      if (!m || Date.now() - last > 5000) { last = Date.now(); ctx.log(line.slice(0, 200)); }
    },
  );
  fs.renameSync(tmp, out);
  return { build, size: fs.statSync(out).size, updatedAt: Date.now() };
}

async function buildTerrain(region, ctx) {
  ctx.step('3D domborzat kivágása (Mapterhorn)');
  ctx.log(`forrás: ${config.terrainUrl}`);
  const out = terrainFile(region.id);
  const tmp = path.join(paths.tmpDir, `${region.id}.terrain.pmtiles`);
  fs.rmSync(tmp, { force: true });
  const pad = 0.05;
  const bbox = [region.bbox[0] - pad, region.bbox[1] - pad, region.bbox[2] + pad, region.bbox[3] + pad];
  let last = 0;
  await runPmtiles(
    ['extract', config.terrainUrl, tmp, `--bbox=${bbox.join(',')}`, `--maxzoom=${config.terrainMaxZoom}`, '--download-threads=4'],
    (line) => {
      const m = line.match(/(\d{1,3})%/);
      if (m) ctx.job.progress = Number(m[1]);
      if (!m || Date.now() - last > 5000) { last = Date.now(); ctx.log(line.slice(0, 200)); }
    },
  );
  fs.renameSync(tmp, out);
  return { size: fs.statSync(out).size, updatedAt: Date.now() };
}

async function downloadFile(url, file, ctx) {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`${url}: HTTP ${res.status}`);
  const total = Number(res.headers.get('content-length')) || 0;
  let done = 0;
  const tmp = `${file}.part`;
  const counter = new TransformStream({
    transform(chunk, controller) {
      done += chunk.byteLength;
      if (total) ctx.job.progress = Math.floor((done / total) * 100);
      controller.enqueue(chunk);
    },
  });
  await pipeline(Readable.fromWeb(res.body.pipeThrough(counter)), fs.createWriteStream(tmp));
  fs.renameSync(tmp, file);
  return done;
}

async function downloadSegments(region, ctx, force) {
  ctx.step('Útvonaltervező adatok (BRouter szegmensek)');
  for (const name of segmentNames(region.bbox)) {
    const file = path.join(paths.segmentsDir, name);
    if (!force && fs.existsSync(file) && Date.now() - fs.statSync(file).mtimeMs < 20 * 86400_000) {
      ctx.log(`${name}: megvan`);
      continue;
    }
    try {
      const size = await downloadFile(config.brouterSegmentsUrl + name, file, ctx);
      ctx.log(`${name}: ${(size / 1e6).toFixed(1)} MB`);
    } catch (err) {
      ctx.log(`${name}: ${err.message}`);
    }
  }
}

/** Optional steps: a failure is logged but does not fail the whole job. */
async function optional(ctx, fn) {
  try { return await fn(); }
  catch (err) { ctx.log(`⚠ ${err.message}`); return null; }
}

async function downloadPbf(region, ctx) {
  ctx.step('OSM adatok letöltése (Geofabrik)');
  ctx.log(region.pbf);
  const res = await fetch(region.pbf);
  if (!res.ok || !res.body) throw new Error(`Geofabrik: HTTP ${res.status}`);
  const total = Number(res.headers.get('content-length')) || 0;
  let done = 0;
  const tmp = `${osmFile(region.id)}.part`;
  const counter = new TransformStream({
    transform(chunk, controller) {
      done += chunk.byteLength;
      if (total) ctx.job.progress = Math.floor((done / total) * 100);
      controller.enqueue(chunk);
    },
  });
  await pipeline(Readable.fromWeb(res.body.pipeThrough(counter)), fs.createWriteStream(tmp));
  fs.renameSync(tmp, osmFile(region.id));
  ctx.log(`${(done / 1e6).toFixed(1)} MB`);
  return { size: done, updatedAt: Date.now() };
}

function runJava(args, ctx) {
  return new Promise((resolve, reject) => {
    const child = spawn(config.javaBin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let tail = '';
    let last = 0;
    const handle = (chunk) => {
      const text = chunk.toString();
      tail = (tail + text).slice(-4000);
      for (const line of text.split(/\r?\n/)) {
        const m = line.match(/\b(\d{1,3})%/);
        if (m) ctx.job.progress = Number(m[1]);
        if (line.trim() && (/WARN|ERR|Exception|Finished|overall/i.test(line) || Date.now() - last > 10_000)) {
          last = Date.now();
          ctx.log(line.trim().slice(0, 200));
        }
      }
    };
    child.stdout.on('data', handle);
    child.stderr.on('data', handle);
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`planetiler exited with ${code}: ${tail.slice(-600)}`))));
  });
}

async function buildOffroad(ctx) {
  const regions = listRegions().filter((r) => fs.existsSync(osmFile(r.id)));
  if (!regions.length) {
    fs.rmSync(paths.offroadFile, { force: true });
    await reloadTiles();
    return;
  }
  ctx.step(`Offroad réteg építése (${regions.map((r) => r.name).join(', ')})`);
  const schemaFile = path.join(paths.buildDir, 'offroad.yml');
  // JSON is valid YAML, planetiler's custom-map loader accepts it.
  fs.writeFileSync(schemaFile, JSON.stringify(offroadSchema(regions.map((r) => ({ id: r.id, url: r.pbf, file: osmFile(r.id) }))), null, 2));
  const tmp = path.join(paths.tmpDir, 'offroad.pmtiles');
  const workDir = path.join(paths.tmpDir, 'planetiler');
  fs.rmSync(tmp, { force: true });
  fs.mkdirSync(workDir, { recursive: true });
  await runJava([
    `-Xmx${config.javaXmx}`, '--sun-misc-unsafe-memory-access=allow', '-jar', config.planetilerJar, 'generate-custom',
    `--schema=${schemaFile}`, `--output=${tmp}`, '--force',
    `--tmpdir=${workDir}`, '--storage=mmap', '--nodemap-type=sparsearray',
    `--maxzoom=${config.maxZoom}`, '--download=false',
  ], ctx);
  fs.renameSync(tmp, paths.offroadFile);
  fs.rmSync(workDir, { recursive: true, force: true });
  await reloadTiles();
}

// ---------------------------------------------------------------- actions
export async function addRegion(id) {
  const catalog = await getCatalog();
  const entry = catalog.find((c) => c.id === id);
  if (!entry || !SAFE_ID.test(id)) throw Object.assign(new Error('unknown_region'), { statusCode: 400 });
  return enqueue('add', id, async (ctx) => {
    const regions = listRegions();
    const region = regions.find((r) => r.id === id) || { id, name: entry.name, bbox: entry.bbox, pbf: entry.pbf, addedAt: Date.now() };
    if (!regions.includes(region)) { regions.push(region); saveRegions(regions); }
    const basemap = await buildBasemap(region, ctx);
    await reloadTiles();
    const terrain = await optional(ctx, () => buildTerrain(region, ctx));
    await reloadTiles();
    await optional(ctx, () => downloadSegments(region, ctx, !!region.basemap));
    const osm = await downloadPbf(region, ctx);
    const current = listRegions().map((r) => (r.id === id ? { ...r, basemap, osm, terrain: terrain || r.terrain || null } : r));
    saveRegions(current);
    await buildOffroad(ctx);
  });
}

export function updateRegion(id) {
  const region = listRegions().find((r) => r.id === id);
  if (!region) throw Object.assign(new Error('unknown_region'), { statusCode: 404 });
  return addRegion(id);
}

export function removeRegion(id) {
  if (!listRegions().some((r) => r.id === id)) throw Object.assign(new Error('unknown_region'), { statusCode: 404 });
  return enqueue('remove', id, async (ctx) => {
    ctx.step('Régió törlése');
    const removed = listRegions().find((r) => r.id === id);
    const rest = listRegions().filter((r) => r.id !== id);
    saveRegions(rest);
    fs.rmSync(basemapFile(id), { force: true });
    fs.rmSync(terrainFile(id), { force: true });
    fs.rmSync(osmFile(id), { force: true });
    const stillUsed = new Set(rest.flatMap((r) => segmentNames(r.bbox)));
    for (const name of segmentNames(removed?.bbox || [0, 0, 0, 0])) {
      if (!stillUsed.has(name)) fs.rmSync(path.join(paths.segmentsDir, name), { force: true });
    }
    await reloadTiles();
    await buildOffroad(ctx);
  });
}

export function rebuildOffroad() {
  return enqueue('rebuild-offroad', null, (ctx) => buildOffroad(ctx));
}

// ---------------------------------------------------------------- routes
export function regionRoutes(app) {
  app.get('/api/admin/catalog', { preHandler: requireAdmin }, async () => getCatalog());

  app.get('/api/admin/regions', { preHandler: requireAdmin }, async () => ({
    regions: listRegions().map((r) => ({
      ...r,
      hasBasemap: fs.existsSync(basemapFile(r.id)),
      hasOsm: fs.existsSync(osmFile(r.id)),
      hasTerrain: fs.existsSync(terrainFile(r.id)),
      hasRouting: segmentNames(r.bbox).every((n) => fs.existsSync(path.join(paths.segmentsDir, n))),
    })),
    offroad: fs.existsSync(paths.offroadFile)
      ? { size: fs.statSync(paths.offroadFile).size, updatedAt: fs.statSync(paths.offroadFile).mtimeMs }
      : null,
    jobs: jobs.slice().reverse().map(publicJob),
  }));

  const wrap = (fn) => async (req, reply) => {
    try { return publicJob(await fn(req)); }
    catch (err) { return reply.code(err.statusCode || 500).send({ error: err.message }); }
  };
  app.post('/api/admin/regions/:id', { preHandler: requireAdmin }, wrap((req) => addRegion(req.params.id)));
  app.post('/api/admin/regions/:id/update', { preHandler: requireAdmin }, wrap((req) => updateRegion(req.params.id)));
  app.delete('/api/admin/regions/:id', { preHandler: requireAdmin }, wrap((req) => removeRegion(req.params.id)));
  app.post('/api/admin/offroad/rebuild', { preHandler: requireAdmin }, wrap(() => rebuildOffroad()));
}

/** Add regions listed in DEFAULT_REGIONS (e.g. "hungary") on first start. */
export async function bootstrapRegions(log) {
  const wanted = (process.env.DEFAULT_REGIONS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!wanted.length || getSetting('bootstrapped', false)) return;
  setSetting('bootstrapped', true);
  for (const id of wanted) {
    try { await addRegion(id); log.info(`queued region ${id}`); }
    catch (err) { log.error(`cannot add region ${id}: ${err.message}`); }
  }
}
