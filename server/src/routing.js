import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { config, paths } from './config.js';
import { requireUser } from './auth.js';

/**
 * Route planner backed by a local BRouter server (Java), started on demand.
 * Segments (*.rd5) are downloaded per region by the region jobs.
 */
let child = null;
let starting = null;
let lastUse = 0;

const profilesDir = () => config.brouterProfilesDir;
const customDir = path.join(paths.tmpDir, 'brouter-custom');

function available() {
  return fs.existsSync(config.brouterJar)
    && fs.existsSync(path.join(profilesDir(), 'lookups.dat'))
    && fs.readdirSync(paths.segmentsDir).some((f) => f.endsWith('.rd5'));
}

async function ping() {
  try {
    const res = await fetch(`http://127.0.0.1:${config.brouterPort}/brouter/profile`, { signal: AbortSignal.timeout(1500) });
    return res.status < 500;
  } catch { return false; }
}

async function ensureServer(log) {
  lastUse = Date.now();
  if (child && !child.killed) return;
  if (starting) return starting;
  starting = (async () => {
    fs.mkdirSync(customDir, { recursive: true });
    const args = [
      `-Xmx${config.brouterXmx}`, '-Xss512k', '-cp', config.brouterJar, 'btools.server.RouteServer',
      paths.segmentsDir, profilesDir(), customDir, String(config.brouterPort), '2', '127.0.0.1',
    ];
    log.info(`starting BRouter: ${config.javaBin} ${args.join(' ')}`);
    const p = spawn(config.javaBin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    p.stdout.on('data', () => {});
    p.stderr.on('data', (d) => log.debug?.(`brouter: ${d}`));
    p.on('exit', (code) => { log.info(`BRouter exited (${code})`); if (child === p) child = null; });
    child = p;
    for (let i = 0; i < 40; i++) {
      if (await ping()) return;
      if (!child) throw new Error('brouter_failed');
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error('brouter_timeout');
  })().finally(() => { starting = null; });
  return starting;
}

// stop the JVM after 15 idle minutes to free memory on the Pi
setInterval(() => {
  if (child && Date.now() - lastUse > 15 * 60_000) { child.kill(); child = null; }
}, 60_000).unref();

export function routingRoutes(app) {
  app.get('/api/route/status', { preHandler: requireUser }, async () => ({ available: available() }));

  /**
   * body: { points: [[lon,lat],...], vehicle: '4x4'|'moto'|'atv', preferDirt, avoidHard }
   * returns GeoJSON LineString coordinates [lon,lat,ele] plus length / time.
   */
  app.post('/api/route', { preHandler: requireUser }, async (req, reply) => {
    const pts = Array.isArray(req.body?.points) ? req.body.points : [];
    if (pts.length < 2 || pts.length > 30 || !pts.every((p) => Array.isArray(p) && p.length >= 2 && p.every(Number.isFinite))) {
      return reply.code(400).send({ error: 'invalid_points' });
    }
    if (!available()) return reply.code(503).send({ error: 'routing_unavailable' });
    try { await ensureServer(app.log); }
    catch (err) { return reply.code(503).send({ error: err.message }); }
    const vehicle = { moto: 1, atv: 2 }[req.body?.vehicle] ?? 0;
    const q = new URLSearchParams({
      lonlats: pts.map((p) => `${(+p[0]).toFixed(6)},${(+p[1]).toFixed(6)}`).join('|'),
      profile: 'offroad',
      alternativeidx: '0',
      format: 'geojson',
      'profile:vehicle': String(vehicle),
      'profile:prefer_dirt': req.body?.preferDirt === false ? '0' : '1',
      'profile:avoid_hard': req.body?.avoidHard ? '1' : '0',
    });
    const res = await fetch(`http://127.0.0.1:${config.brouterPort}/brouter?${q}`, { signal: AbortSignal.timeout(60_000) })
      .catch((err) => ({ ok: false, status: 502, text: async () => err.message }));
    const text = await res.text();
    if (!res.ok || !text.startsWith('{')) {
      const msg = text.slice(0, 300);
      const code = /not mapped|no track found|position not mapped|operation killed|datafile/i.test(msg) ? 'no_route' : 'routing_failed';
      return reply.code(422).send({ error: code, detail: msg });
    }
    const gj = JSON.parse(text);
    const f = gj.features?.[0];
    if (!f) return reply.code(422).send({ error: 'no_route' });
    return {
      coordinates: f.geometry.coordinates,
      length: Number(f.properties['track-length']) || null,
      time: Number(f.properties['total-time']) || null,
      ascend: Number(f.properties['filtered ascend']) || null,
    };
  });
}
