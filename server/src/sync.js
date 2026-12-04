import fs from 'node:fs';
import path from 'node:path';
import { paths } from './config.js';
import { db, transaction } from './db.js';
import { requireUser } from './auth.js';

const KINDS = new Set(['track', 'waypoint']);
const ID_RE = /^[\w-]{8,64}$/;

/**
 * Offline-first sync, last-write-wins per item (by client updatedAt).
 * Client sends its local changes and the last server revision it has seen;
 * the server answers with every item that changed since then.
 */
export function syncRoutes(app) {
  app.post('/api/sync', { preHandler: requireUser, bodyLimit: 50 * 1024 * 1024 }, async (req, reply) => {
    const userId = req.user.id;
    const since = Number(req.body?.since) || 0;
    const changes = Array.isArray(req.body?.changes) ? req.body.changes : [];

    const accepted = transaction(() => {
      let rev = db.prepare('SELECT COALESCE(MAX(rev), 0) AS r FROM items WHERE user_id = ?').get(userId).r;
      const get = db.prepare('SELECT updated_at FROM items WHERE user_id = ? AND id = ?');
      const upsert = db.prepare(`INSERT INTO items (user_id, id, kind, data, updated_at, deleted, rev)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id, id) DO UPDATE SET kind = excluded.kind, data = excluded.data,
          updated_at = excluded.updated_at, deleted = excluded.deleted, rev = excluded.rev`);
      const ids = [];
      for (const c of changes) {
        if (!c || !ID_RE.test(c.id) || !KINDS.has(c.kind)) continue;
        const updatedAt = Number(c.updatedAt) || Date.now();
        const cur = get.get(userId, c.id);
        if (cur && cur.updated_at > updatedAt) continue; // server copy is newer
        rev += 1;
        upsert.run(userId, c.id, c.kind, c.deleted ? null : JSON.stringify(c.data ?? null), updatedAt, c.deleted ? 1 : 0, rev);
        ids.push(c.id);
      }
      return ids;
    });

    const rows = db.prepare('SELECT id, kind, data, updated_at, deleted, rev FROM items WHERE user_id = ? AND rev > ? ORDER BY rev')
      .all(userId, since);
    const rev = db.prepare('SELECT COALESCE(MAX(rev), 0) AS r FROM items WHERE user_id = ?').get(userId).r;
    return {
      rev,
      accepted,
      items: rows.map((r) => ({
        id: r.id, kind: r.kind, updatedAt: r.updated_at, deleted: !!r.deleted, rev: r.rev,
        data: r.data ? JSON.parse(r.data) : null,
      })),
    };
  });

  // ---- Waypoint photos ----
  app.addContentTypeParser(/^image\//, { parseAs: 'buffer', bodyLimit: 20 * 1024 * 1024 }, (req, body, done) => done(null, body));

  app.put('/api/photos/:id', { preHandler: requireUser }, async (req, reply) => {
    const { id } = req.params;
    const mime = String(req.headers['content-type'] || '');
    if (!ID_RE.test(id) || !Buffer.isBuffer(req.body) || !mime.startsWith('image/')) {
      return reply.code(400).send({ error: 'bad_request' });
    }
    const dir = path.join(paths.photoDir, req.user.id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, id), req.body);
    db.prepare(`INSERT INTO photos (user_id, id, mime, size, created_at) VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(user_id, id) DO UPDATE SET mime = excluded.mime, size = excluded.size`)
      .run(req.user.id, id, mime, req.body.length, Date.now());
    return { ok: true };
  });

  app.get('/api/photos/:id', { preHandler: requireUser }, async (req, reply) => {
    const row = db.prepare('SELECT * FROM photos WHERE user_id = ? AND id = ?').get(req.user.id, req.params.id);
    if (!row) return reply.code(404).send({ error: 'not_found' });
    reply.header('content-type', row.mime).header('cache-control', 'private, max-age=31536000, immutable');
    return fs.createReadStream(path.join(paths.photoDir, req.user.id, row.id));
  });

  app.delete('/api/photos/:id', { preHandler: requireUser }, async (req) => {
    const { id } = req.params;
    if (ID_RE.test(id)) {
      db.prepare('DELETE FROM photos WHERE user_id = ? AND id = ?').run(req.user.id, id);
      fs.rmSync(path.join(paths.photoDir, req.user.id, id), { force: true });
    }
    return { ok: true };
  });
}
