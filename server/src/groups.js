import crypto from 'node:crypto';
import { db } from './db.js';
import { requireUser } from './auth.js';

/**
 * Live location sharing in groups.
 * - A group is joined with a short code (or a link containing it).
 * - Members see each other only while their own sharing in that group is on (reciprocal).
 * - Positions are kept in memory only, never written to disk, and expire after 15 minutes.
 */
db.exec(`
CREATE TABLE IF NOT EXISTS share_groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS group_members (
  group_id TEXT NOT NULL REFERENCES share_groups(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at INTEGER NOT NULL,
  sharing INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (group_id, user_id)
);
`);

const POSITION_TTL = 15 * 60_000;
/** userId -> { lat, lon, heading, speed, accuracy, updatedAt } */
const positions = new Map();

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newCode() {
  const bytes = crypto.randomBytes(6);
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
}

function isSharingAnywhere(userId) {
  return !!db.prepare('SELECT 1 FROM group_members WHERE user_id = ? AND sharing = 1 LIMIT 1').get(userId);
}

function listGroups(userId) {
  const groups = db.prepare(`SELECT g.*, m.sharing AS my_sharing FROM share_groups g
    JOIN group_members m ON m.group_id = g.id WHERE m.user_id = ? ORDER BY g.created_at`).all(userId);
  const members = db.prepare(`SELECT m.user_id, m.sharing, u.username FROM group_members m
    JOIN users u ON u.id = m.user_id WHERE m.group_id = ? ORDER BY u.username`);
  return groups.map((g) => ({
    id: g.id,
    name: g.name,
    code: g.code,
    isOwner: g.created_by === userId,
    sharing: !!g.my_sharing,
    members: members.all(g.id).map((m) => ({ id: m.user_id, username: m.username, sharing: !!m.sharing })),
  }));
}

function membership(groupId, userId) {
  return db.prepare('SELECT * FROM group_members WHERE group_id = ? AND user_id = ?').get(groupId, userId);
}

setInterval(() => {
  const cutoff = Date.now() - POSITION_TTL;
  for (const [k, v] of positions) if (v.updatedAt < cutoff) positions.delete(k);
}, 60_000).unref();

export function groupRoutes(app) {
  app.get('/api/groups', { preHandler: requireUser }, async (req) => listGroups(req.user.id));

  app.post('/api/groups', { preHandler: requireUser }, async (req, reply) => {
    const name = String(req.body?.name || '').trim().slice(0, 60);
    if (!name) return reply.code(400).send({ error: 'name_required' });
    const id = crypto.randomUUID();
    let code = newCode();
    while (db.prepare('SELECT 1 FROM share_groups WHERE code = ?').get(code)) code = newCode();
    const now = Date.now();
    db.prepare('INSERT INTO share_groups (id, name, code, created_by, created_at) VALUES (?, ?, ?, ?, ?)').run(id, name, code, req.user.id, now);
    db.prepare('INSERT INTO group_members (group_id, user_id, joined_at, sharing) VALUES (?, ?, ?, 0)').run(id, req.user.id, now);
    return listGroups(req.user.id).find((g) => g.id === id);
  });

  app.post('/api/groups/join', { preHandler: requireUser }, async (req, reply) => {
    const code = String(req.body?.code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const g = db.prepare('SELECT * FROM share_groups WHERE code = ?').get(code);
    if (!g) return reply.code(404).send({ error: 'invalid_code' });
    db.prepare('INSERT OR IGNORE INTO group_members (group_id, user_id, joined_at, sharing) VALUES (?, ?, ?, 0)')
      .run(g.id, req.user.id, Date.now());
    return listGroups(req.user.id).find((x) => x.id === g.id);
  });

  app.post('/api/groups/:id/leave', { preHandler: requireUser }, async (req) => {
    db.prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?').run(req.params.id, req.user.id);
    const left = db.prepare('SELECT COUNT(*) AS n FROM group_members WHERE group_id = ?').get(req.params.id);
    if (!left.n) db.prepare('DELETE FROM share_groups WHERE id = ?').run(req.params.id);
    if (!isSharingAnywhere(req.user.id)) positions.delete(req.user.id);
    return { ok: true };
  });

  app.post('/api/groups/:id/code', { preHandler: requireUser }, async (req, reply) => {
    const g = db.prepare('SELECT * FROM share_groups WHERE id = ?').get(req.params.id);
    if (!g || g.created_by !== req.user.id) return reply.code(403).send({ error: 'forbidden' });
    let code = newCode();
    while (db.prepare('SELECT 1 FROM share_groups WHERE code = ?').get(code)) code = newCode();
    db.prepare('UPDATE share_groups SET code = ? WHERE id = ?').run(code, g.id);
    return { code };
  });

  app.delete('/api/groups/:id/members/:userId', { preHandler: requireUser }, async (req, reply) => {
    const g = db.prepare('SELECT * FROM share_groups WHERE id = ?').get(req.params.id);
    if (!g || g.created_by !== req.user.id) return reply.code(403).send({ error: 'forbidden' });
    db.prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?').run(g.id, req.params.userId);
    return { ok: true };
  });

  app.put('/api/groups/:id/sharing', { preHandler: requireUser }, async (req, reply) => {
    if (!membership(req.params.id, req.user.id)) return reply.code(404).send({ error: 'not_member' });
    db.prepare('UPDATE group_members SET sharing = ? WHERE group_id = ? AND user_id = ?')
      .run(req.body?.on ? 1 : 0, req.params.id, req.user.id);
    if (!isSharingAnywhere(req.user.id)) positions.delete(req.user.id);
    return { ok: true };
  });

  /** The phone reports its position (only stored while sharing in at least one group). */
  app.post('/api/position', { preHandler: requireUser }, async (req, reply) => {
    const { lat, lon, heading, speed, accuracy } = req.body || {};
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      return reply.code(400).send({ error: 'invalid_position' });
    }
    if (!isSharingAnywhere(req.user.id)) { positions.delete(req.user.id); return { stored: false }; }
    positions.set(req.user.id, {
      lat, lon,
      heading: Number.isFinite(heading) ? heading : null,
      speed: Number.isFinite(speed) ? speed : null,
      accuracy: Number.isFinite(accuracy) ? accuracy : null,
      updatedAt: Date.now(),
    });
    return { stored: true };
  });

  app.delete('/api/position', { preHandler: requireUser }, async (req) => {
    positions.delete(req.user.id);
    return { ok: true };
  });

  /** Positions of the members of my groups where both of us share. */
  app.get('/api/groups/positions', { preHandler: requireUser }, async (req) => {
    const rows = db.prepare(`SELECT other.user_id, u.username, g.id AS group_id, g.name AS group_name
      FROM group_members me
      JOIN group_members other ON other.group_id = me.group_id AND other.user_id != me.user_id AND other.sharing = 1
      JOIN share_groups g ON g.id = me.group_id
      JOIN users u ON u.id = other.user_id
      WHERE me.user_id = ? AND me.sharing = 1`).all(req.user.id);
    const out = new Map();
    const cutoff = Date.now() - POSITION_TTL;
    for (const r of rows) {
      const p = positions.get(r.user_id);
      if (!p || p.updatedAt < cutoff) continue;
      const e = out.get(r.user_id) || { userId: r.user_id, username: r.username, groups: [], ...p };
      e.groups.push(r.group_name);
      out.set(r.user_id, e);
    }
    return [...out.values()];
  });
}
