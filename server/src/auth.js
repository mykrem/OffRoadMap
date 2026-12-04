import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import { config, paths } from './config.js';
import { db, transaction } from './db.js';

const SESSION_COOKIE = 'orm_session';
const CHALLENGE_COOKIE = 'orm_challenge';
const USERNAME_RE = /^[\p{L}\p{N}_.\- ]{2,32}$/u;
const pending = new Map(); // challenge id -> { challenge, expires, ... }

const now = () => Date.now();
const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

setInterval(() => {
  const t = now();
  for (const [k, v] of pending) if (v.expires < t) pending.delete(k);
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(t);
  db.prepare('DELETE FROM tokens WHERE expires_at < ?').run(t - 7 * 86400_000);
}, 60_000).unref();

/** The origin the browser uses to reach us (through Cloudflare Tunnel this is the public https URL). */
export function publicOrigin(req) {
  if (config.publicUrl) return config.publicUrl;
  if (req.headers.origin) return req.headers.origin;
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol).split(',')[0].trim();
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  return `${proto}://${host}`;
}

function rp(req) {
  const origin = publicOrigin(req);
  return { origin, rpID: new URL(origin).hostname };
}

function cookieOpts(req, maxAgeSec) {
  const secure = publicOrigin(req).startsWith('https://');
  return { path: '/', httpOnly: true, sameSite: 'lax', secure, maxAge: maxAgeSec };
}

function createSession(reply, req, userId) {
  const token = randomToken();
  const ttl = config.sessionDays * 86400_000;
  db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .run(token, userId, now(), now() + ttl);
  reply.setCookie(SESSION_COOKIE, token, cookieOpts(req, ttl / 1000));
}

function putPending(reply, req, data) {
  const id = randomToken(18);
  pending.set(id, { ...data, expires: now() + 5 * 60_000 });
  reply.setCookie(CHALLENGE_COOKIE, id, cookieOpts(req, 300));
}

function takePending(req, reply) {
  const id = req.cookies[CHALLENGE_COOKIE];
  reply.clearCookie(CHALLENGE_COOKIE, { path: '/' });
  const p = id && pending.get(id);
  if (id) pending.delete(id);
  if (!p || p.expires < now()) return null;
  return p;
}

export function userPublic(u) {
  return u && { id: u.id, username: u.username, isAdmin: !!u.is_admin, createdAt: u.created_at };
}

export function loadUser(req) {
  const token = req.cookies[SESSION_COOKIE];
  if (!token) return null;
  return db.prepare(`SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
                     WHERE s.token = ? AND s.expires_at > ?`).get(token, now()) || null;
}

export function requireUser(req, reply, done) {
  if (!req.user) return reply.code(401).send({ error: 'unauthorized' });
  done();
}

export function requireAdmin(req, reply, done) {
  if (!req.user) return reply.code(401).send({ error: 'unauthorized' });
  if (!req.user.is_admin) return reply.code(403).send({ error: 'forbidden' });
  done();
}

function validToken(token) {
  if (!token) return null;
  return db.prepare('SELECT * FROM tokens WHERE token = ? AND used_at IS NULL AND expires_at > ?').get(token, now()) || null;
}

export function createLinkToken({ kind, userId = null, username = null, createdBy, hours }) {
  const token = randomToken(24);
  db.prepare(`INSERT INTO tokens (token, kind, user_id, username, created_by, created_at, expires_at)
              VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(token, kind, userId, username, createdBy, now(), now() + hours * 3600_000);
  return token;
}

const userCount = () => db.prepare('SELECT COUNT(*) AS n FROM users').get().n;

export function authRoutes(app) {
  app.decorateRequest('user', null);
  app.addHook('onRequest', async (req) => {
    req.user = loadUser(req);
  });

  app.get('/api/auth/state', async (req) => ({
    user: userPublic(req.user),
    needsSetup: userCount() === 0,
    openRegistration: config.openRegistration,
  }));

  /** Info about an invite / recovery link before the user creates a passkey. */
  app.get('/api/auth/link/:token', async (req, reply) => {
    const t = validToken(req.params.token);
    if (!t) return reply.code(404).send({ error: 'invalid_link' });
    const user = t.user_id ? db.prepare('SELECT username FROM users WHERE id = ?').get(t.user_id) : null;
    return { kind: t.kind, username: user?.username || t.username || null, expiresAt: t.expires_at };
  });

  /**
   * Start passkey registration. Cases:
   *  - very first user (becomes admin)            body: { username }
   *  - invite link (new user)                     body: { username, token }
   *  - recovery / new device link (existing user) body: { token }
   *  - logged-in user adds another passkey        body: { }
   *  - open registration (OPEN_REGISTRATION=true) body: { username }
   */
  app.post('/api/auth/register/options', async (req, reply) => {
    const { username: rawName, token } = req.body || {};
    const { rpID } = rp(req);
    let target; // { userId, username, isNew, isAdmin, token }

    if (token) {
      const t = validToken(token);
      if (!t) return reply.code(400).send({ error: 'invalid_link' });
      if (t.kind === 'recovery') {
        const u = db.prepare('SELECT * FROM users WHERE id = ?').get(t.user_id);
        if (!u) return reply.code(400).send({ error: 'invalid_link' });
        target = { userId: u.id, username: u.username, isNew: false, token };
      } else if (t.kind === 'invite') {
        const username = (t.username || rawName || '').trim();
        target = { userId: crypto.randomUUID(), username, isNew: true, isAdmin: false, token };
      }
    } else if (req.user) {
      target = { userId: req.user.id, username: req.user.username, isNew: false };
    } else if (userCount() === 0) {
      target = { userId: crypto.randomUUID(), username: (rawName || '').trim(), isNew: true, isAdmin: true };
    } else if (config.openRegistration) {
      target = { userId: crypto.randomUUID(), username: (rawName || '').trim(), isNew: true, isAdmin: false };
    }
    if (!target) return reply.code(403).send({ error: 'registration_closed' });

    if (target.isNew) {
      if (!USERNAME_RE.test(target.username)) return reply.code(400).send({ error: 'invalid_username' });
      if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(target.username)) {
        return reply.code(409).send({ error: 'username_taken' });
      }
    }

    const existing = target.isNew ? [] :
      db.prepare('SELECT id, transports FROM credentials WHERE user_id = ?').all(target.userId);

    const options = await generateRegistrationOptions({
      rpName: config.rpName,
      rpID,
      userName: target.username,
      userID: new TextEncoder().encode(target.userId),
      attestationType: 'none',
      excludeCredentials: existing.map((c) => ({ id: c.id, transports: c.transports ? JSON.parse(c.transports) : undefined })),
      authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
    });
    putPending(reply, req, { type: 'register', challenge: options.challenge, target });
    return options;
  });

  app.post('/api/auth/register/verify', async (req, reply) => {
    const p = takePending(req, reply);
    if (!p || p.type !== 'register') return reply.code(400).send({ error: 'challenge_expired' });
    const { response, deviceName } = req.body || {};
    const { origin, rpID } = rp(req);

    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response,
        expectedChallenge: p.challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        requireUserVerification: false,
      });
    } catch (err) {
      req.log.warn({ err }, 'registration verification failed');
      return reply.code(400).send({ error: 'verification_failed' });
    }
    if (!verification.verified) return reply.code(400).send({ error: 'verification_failed' });

    const { credential } = verification.registrationInfo;
    const { target } = p;
    try {
      transaction(() => {
        if (target.token) {
          const t = validToken(target.token);
          if (!t) throw Object.assign(new Error('invalid_link'), { statusCode: 400 });
          db.prepare('UPDATE tokens SET used_at = ? WHERE token = ?').run(now(), target.token);
        }
        if (target.isNew) {
          const isAdmin = target.isAdmin || userCount() === 0;
          db.prepare('INSERT INTO users (id, username, is_admin, created_at) VALUES (?, ?, ?, ?)')
            .run(target.userId, target.username, isAdmin ? 1 : 0, now());
        }
        db.prepare(`INSERT INTO credentials (id, user_id, public_key, counter, transports, device_name, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?)`)
          .run(credential.id, target.userId, credential.publicKey, credential.counter,
            JSON.stringify(credential.transports || []), String(deviceName || '').slice(0, 64) || null, now());
      });
    } catch (err) {
      if (err.statusCode === 400) return reply.code(400).send({ error: err.message });
      if (String(err.message).includes('UNIQUE')) return reply.code(409).send({ error: 'username_taken' });
      throw err;
    }

    if (!req.user || req.user.id !== target.userId) createSession(reply, req, target.userId);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(target.userId);
    return { ok: true, user: userPublic(user) };
  });

  /** Usernameless login with a discoverable credential (passkey). */
  app.post('/api/auth/login/options', async (req, reply) => {
    const { rpID } = rp(req);
    const options = await generateAuthenticationOptions({ rpID, userVerification: 'preferred' });
    putPending(reply, req, { type: 'login', challenge: options.challenge });
    return options;
  });

  app.post('/api/auth/login/verify', async (req, reply) => {
    const p = takePending(req, reply);
    if (!p || p.type !== 'login') return reply.code(400).send({ error: 'challenge_expired' });
    const { response } = req.body || {};
    const cred = response?.id && db.prepare('SELECT * FROM credentials WHERE id = ?').get(response.id);
    if (!cred) return reply.code(400).send({ error: 'unknown_passkey' });
    const { origin, rpID } = rp(req);

    let verification;
    try {
      verification = await verifyAuthenticationResponse({
        response,
        expectedChallenge: p.challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        credential: {
          id: cred.id,
          publicKey: new Uint8Array(cred.public_key),
          counter: cred.counter,
          transports: cred.transports ? JSON.parse(cred.transports) : undefined,
        },
        requireUserVerification: false,
      });
    } catch (err) {
      req.log.warn({ err }, 'authentication verification failed');
      return reply.code(400).send({ error: 'verification_failed' });
    }
    if (!verification.verified) return reply.code(400).send({ error: 'verification_failed' });

    db.prepare('UPDATE credentials SET counter = ?, last_used_at = ? WHERE id = ?')
      .run(verification.authenticationInfo.newCounter, now(), cred.id);
    createSession(reply, req, cred.user_id);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(cred.user_id);
    return { ok: true, user: userPublic(user) };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    const token = req.cookies[SESSION_COOKIE];
    if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  // ---- Own account ----
  app.get('/api/me/passkeys', { preHandler: requireUser }, async (req) =>
    db.prepare('SELECT id, device_name AS deviceName, created_at AS createdAt, last_used_at AS lastUsedAt FROM credentials WHERE user_id = ? ORDER BY created_at')
      .all(req.user.id));

  app.delete('/api/me/passkeys/:id', { preHandler: requireUser }, async (req, reply) => {
    const n = db.prepare('SELECT COUNT(*) AS n FROM credentials WHERE user_id = ?').get(req.user.id).n;
    if (n <= 1) return reply.code(400).send({ error: 'last_passkey' });
    db.prepare('DELETE FROM credentials WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
    return { ok: true };
  });

  /** Short-lived link to add a passkey on another device (e.g. a phone without synced passkeys). */
  app.post('/api/me/device-link', { preHandler: requireUser }, async (req) => {
    const token = createLinkToken({ kind: 'recovery', userId: req.user.id, createdBy: req.user.id, hours: 0.25 });
    return { url: `${publicOrigin(req)}/#/link/${token}`, token };
  });

  // ---- Admin: users, invites, recovery links ----
  app.get('/api/admin/users', { preHandler: requireAdmin }, async () =>
    db.prepare(`SELECT u.id, u.username, u.is_admin AS isAdmin, u.created_at AS createdAt,
                  (SELECT COUNT(*) FROM credentials c WHERE c.user_id = u.id) AS passkeys,
                  (SELECT MAX(last_used_at) FROM credentials c WHERE c.user_id = u.id) AS lastLogin
                FROM users u ORDER BY u.username`).all().map((u) => ({ ...u, isAdmin: !!u.isAdmin })));

  app.post('/api/admin/invites', { preHandler: requireAdmin }, async (req, reply) => {
    const username = (req.body?.username || '').trim() || null;
    if (username) {
      if (!USERNAME_RE.test(username)) return reply.code(400).send({ error: 'invalid_username' });
      if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) return reply.code(409).send({ error: 'username_taken' });
    }
    const hours = Math.min(Math.max(Number(req.body?.hours) || 72, 1), 24 * 30);
    const token = createLinkToken({ kind: 'invite', username, createdBy: req.user.id, hours });
    return { url: `${publicOrigin(req)}/#/link/${token}`, token, expiresAt: now() + hours * 3600_000 };
  });

  app.post('/api/admin/users/:id/recovery', { preHandler: requireAdmin }, async (req, reply) => {
    const u = db.prepare('SELECT id FROM users WHERE id = ?').get(req.params.id);
    if (!u) return reply.code(404).send({ error: 'not_found' });
    if (req.body?.revokePasskeys) {
      transaction(() => {
        db.prepare('DELETE FROM credentials WHERE user_id = ?').run(u.id);
        db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
      });
    }
    const hours = Math.min(Math.max(Number(req.body?.hours) || 24, 1), 24 * 7);
    const token = createLinkToken({ kind: 'recovery', userId: u.id, createdBy: req.user.id, hours });
    return { url: `${publicOrigin(req)}/#/link/${token}`, token, expiresAt: now() + hours * 3600_000 };
  });

  app.patch('/api/admin/users/:id', { preHandler: requireAdmin }, async (req, reply) => {
    if (typeof req.body?.isAdmin === 'boolean') {
      if (!req.body.isAdmin && req.params.id === req.user.id) return reply.code(400).send({ error: 'cannot_demote_self' });
      db.prepare('UPDATE users SET is_admin = ? WHERE id = ?').run(req.body.isAdmin ? 1 : 0, req.params.id);
    }
    return { ok: true };
  });

  app.delete('/api/admin/users/:id', { preHandler: requireAdmin }, async (req, reply) => {
    if (req.params.id === req.user.id) return reply.code(400).send({ error: 'cannot_delete_self' });
    db.prepare('DELETE FROM users WHERE id = ?').run(req.params.id);
    if (/^[\w-]+$/.test(req.params.id)) {
      fs.rmSync(path.join(paths.photoDir, req.params.id), { recursive: true, force: true });
    }
    return { ok: true };
  });
}
