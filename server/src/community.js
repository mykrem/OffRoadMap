import crypto from 'node:crypto';
import { db } from './db.js';
import { requireUser } from './auth.js';
import { simplifyRing } from './overlays.js';

/**
 * Community map: routes shared by users with everyone on this server.
 * - Visible to all signed-in users immediately.
 * - The author can edit/delete their own route, the admin can delete any.
 * - Users can report a route; the report count is shown to the admin.
 */
db.exec(`
CREATE TABLE IF NOT EXISTS community_routes (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  vehicle TEXT NOT NULL DEFAULT '4x4',
  difficulty INTEGER NOT NULL DEFAULT 1,
  coords TEXT NOT NULL,
  length_m REAL NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS community_reports (
  route_id TEXT NOT NULL REFERENCES community_routes(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  PRIMARY KEY (route_id, user_id)
);
`);

const VEHICLES = ['4x4', 'utv', 'atv', 'moto'];
const MAX_POINTS = 50_000;

function haversine(a, b) {
  const R = 6371008.8;
  const r = Math.PI / 180;
  const dLat = (b[1] - a[1]) * r;
  const dLon = (b[0] - a[0]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function cleanCoords(raw) {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > MAX_POINTS) return null;
  const out = [];
  for (const p of raw) {
    if (!Array.isArray(p)) return null;
    const lon = Number(p[0]);
    const lat = Number(p[1]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90) return null;
    const pt = [Math.round(lon * 1e6) / 1e6, Math.round(lat * 1e6) / 1e6];
    const prev = out[out.length - 1];
    if (!prev || prev[0] !== pt[0] || prev[1] !== pt[1]) out.push(pt);
  }
  if (out.length < 2) return null;
  // ~2 m tolerance keeps the shape but drops GPS noise
  return simplifyRing(out, 0.00002) || out;
}

function meta(body) {
  const name = String(body?.name || '').trim().slice(0, 80);
  const description = String(body?.description || '').trim().slice(0, 2000);
  const vehicle = VEHICLES.includes(body?.vehicle) ? body.vehicle : '4x4';
  const d = Number(body?.difficulty);
  const difficulty = Number.isInteger(d) && d >= 0 && d <= 3 ? d : 1;
  return { name, description, vehicle, difficulty };
}

function stamp() {
  const r = db.prepare('SELECT COUNT(*) AS n, MAX(updated_at) AS t FROM community_routes').get();
  const rep = db.prepare('SELECT COUNT(*) AS n FROM community_reports').get();
  return `"c${r.n}-${r.t || 0}-${rep.n}"`;
}

function collection(user) {
  const rows = db.prepare(`SELECT r.*, u.username,
      (SELECT COUNT(*) FROM community_reports x WHERE x.route_id = r.id) AS reports,
      (SELECT 1 FROM community_reports x WHERE x.route_id = r.id AND x.user_id = ?) AS reported
    FROM community_routes r LEFT JOIN users u ON u.id = r.user_id ORDER BY r.created_at`).all(user.id);
  return {
    type: 'FeatureCollection',
    features: rows.map((r) => ({
      type: 'Feature',
      id: r.id,
      properties: {
        id: r.id,
        name: r.name,
        description: r.description,
        vehicle: r.vehicle,
        difficulty: r.difficulty,
        length: Math.round(r.length_m),
        author: r.username || '–',
        mine: r.user_id === user.id,
        reported: !!r.reported,
        ...(user.is_admin ? { reports: r.reports } : {}),
        created: r.created_at,
      },
      geometry: { type: 'LineString', coordinates: JSON.parse(r.coords) },
    })),
  };
}

function canEdit(row, user) {
  return row && (row.user_id === user.id || user.is_admin);
}

export function communityRoutes(app) {
  app.get('/api/community', { preHandler: requireUser }, async (req, reply) => {
    // per-user flags (mine, reported) are part of the payload, so the ETag includes the user
    const etag = stamp().replace(/"$/, `-${req.user.id}"`);
    reply.header('etag', etag).header('cache-control', 'private, no-cache');
    if (req.headers['if-none-match'] === etag) return reply.code(304).send();
    return collection(req.user);
  });

  app.post('/api/community', { preHandler: requireUser, bodyLimit: 8 * 1024 * 1024 }, async (req, reply) => {
    const m = meta(req.body);
    if (!m.name) return reply.code(400).send({ error: 'name_required' });
    const coords = cleanCoords(req.body?.coordinates);
    if (!coords) return reply.code(400).send({ error: 'invalid_geometry' });
    let len = 0;
    for (let i = 1; i < coords.length; i++) len += haversine(coords[i - 1], coords[i]);
    const id = crypto.randomUUID();
    const now = Date.now();
    db.prepare(`INSERT INTO community_routes (id, user_id, name, description, vehicle, difficulty, coords, length_m, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, req.user.id, m.name, m.description, m.vehicle, m.difficulty, JSON.stringify(coords), len, now, now);
    return { id, points: coords.length, length: Math.round(len) };
  });

  app.put('/api/community/:id', { preHandler: requireUser }, async (req, reply) => {
    const row = db.prepare('SELECT * FROM community_routes WHERE id = ?').get(req.params.id);
    if (!row) return reply.code(404).send({ error: 'not_found' });
    if (!canEdit(row, req.user)) return reply.code(403).send({ error: 'forbidden' });
    const m = meta({ ...row, ...req.body });
    if (!m.name) return reply.code(400).send({ error: 'name_required' });
    db.prepare('UPDATE community_routes SET name = ?, description = ?, vehicle = ?, difficulty = ?, updated_at = ? WHERE id = ?')
      .run(m.name, m.description, m.vehicle, m.difficulty, Date.now(), row.id);
    return { ok: true };
  });

  app.delete('/api/community/:id', { preHandler: requireUser }, async (req, reply) => {
    const row = db.prepare('SELECT * FROM community_routes WHERE id = ?').get(req.params.id);
    if (!row) return reply.code(404).send({ error: 'not_found' });
    if (!canEdit(row, req.user)) return reply.code(403).send({ error: 'forbidden' });
    db.prepare('DELETE FROM community_routes WHERE id = ?').run(row.id);
    return { ok: true };
  });

  app.post('/api/community/:id/report', { preHandler: requireUser }, async (req, reply) => {
    const row = db.prepare('SELECT id FROM community_routes WHERE id = ?').get(req.params.id);
    if (!row) return reply.code(404).send({ error: 'not_found' });
    db.prepare('INSERT OR REPLACE INTO community_reports (route_id, user_id, reason, created_at) VALUES (?, ?, ?, ?)')
      .run(row.id, req.user.id, String(req.body?.reason || '').slice(0, 500), Date.now());
    return { ok: true };
  });

  /** Admin: keep a reported route and clear its reports. */
  app.delete('/api/community/:id/reports', { preHandler: requireUser }, async (req, reply) => {
    if (!req.user.is_admin) return reply.code(403).send({ error: 'forbidden' });
    db.prepare('DELETE FROM community_reports WHERE route_id = ?').run(req.params.id);
    return { ok: true };
  });
}
