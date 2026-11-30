// Aimable server: static site + password login + SQLite storage + HenrikDev API proxy.
// Zero dependencies (node:http, node:sqlite, node:crypto). Requires Node 22.13+.
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const env = process.env;
const PORT = Number(env.PORT || 8080);
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(env.DIST_DIR || path.join(ROOT, '..', 'dist'));
const DATA_DIR = path.resolve(env.DATA_DIR || path.join(ROOT, '..', 'data'));
const PASSWORD = env.APP_PASSWORD || '';
const HENRIK_KEY = env.HENRIK_API_KEY || '';
const COOKIE_SECURE = (env.COOKIE_SECURE || 'auto').toLowerCase(); // auto | true | false
const SESSION_DAYS = Number(env.SESSION_DAYS || 30);
const MAX_BODY = 64 * 1024 * 1024;
const COOKIE = 'aimable_session';

if (!PASSWORD) {
  console.error('APP_PASSWORD is not set. Refusing to start without a password.');
  process.exit(1);
}
if (!HENRIK_KEY) console.warn('HENRIK_API_KEY is not set: match downloads will fail until you add it.');

fs.mkdirSync(DATA_DIR, { recursive: true });

// ---------------------------------------------------------------- sessions
// Signed cookie: "<expiry>.<hmac>". The secret is persisted in the data volume (or SESSION_SECRET),
// and the password hash is part of the signature so changing APP_PASSWORD logs everyone out.
function loadSecret() {
  if (env.SESSION_SECRET) return env.SESSION_SECRET;
  const file = path.join(DATA_DIR, 'session.secret');
  try {
    return fs.readFileSync(file, 'utf8').trim();
  } catch {
    const s = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(file, s, { mode: 0o600 });
    return s;
  }
}
const SECRET = loadSecret();
const PW_HASH = crypto.createHash('sha256').update(PASSWORD).digest();
const sign = (exp) => crypto.createHmac('sha256', SECRET).update(`${exp}.`).update(PW_HASH).digest('base64url');

function newSession() {
  const exp = Date.now() + SESSION_DAYS * 86400_000;
  return `${exp}.${sign(exp)}`;
}
function validSession(token) {
  if (!token) return false;
  const [exp, sig] = token.split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const want = Buffer.from(sign(exp));
  const got = Buffer.from(sig);
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}
function passwordOk(pw) {
  const got = crypto.createHash('sha256').update(String(pw ?? '')).digest();
  return crypto.timingSafeEqual(got, PW_HASH);
}

// Login brute-force protection: 10 failures per IP and 50 failures in total per 15 minutes.
// X-Forwarded-For is only trusted with TRUST_PROXY=true (behind a reverse proxy); otherwise a
// client could fake a new IP on every attempt. The global cap holds either way.
const TRUST_PROXY = (env.TRUST_PROXY || 'false').toLowerCase() === 'true';
const WINDOW_MS = 15 * 60_000;
const failures = new Map();
function clientIp(req) {
  const xff = TRUST_PROXY ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() : '';
  return xff || req.socket.remoteAddress || '?';
}
function count(key) {
  const f = failures.get(key);
  if (!f) return 0;
  if (Date.now() - f.since > WINDOW_MS) {
    failures.delete(key);
    return 0;
  }
  return f.count;
}
function tooManyFailures(ip) {
  return count(`ip:${ip}`) >= 10 || count('global') >= 50;
}
function recordFailure(ip) {
  for (const key of [`ip:${ip}`, 'global']) {
    const f = failures.get(key);
    if (!f || Date.now() - f.since > WINDOW_MS) failures.set(key, { count: 1, since: Date.now() });
    else f.count++;
  }
}

function cookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function isSecure(req) {
  if (COOKIE_SECURE === 'true') return true;
  if (COOKIE_SECURE === 'false') return false;
  return req.headers['x-forwarded-proto'] === 'https' || !!req.socket.encrypted;
}
function sessionCookie(req, value, maxAgeSec) {
  return [
    `${COOKIE}=${value}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${maxAgeSec}`,
    ...(isSecure(req) ? ['Secure'] : []),
  ].join('; ');
}

// ---------------------------------------------------------------- database
const db = new DatabaseSync(path.join(DATA_DIR, 'aimable.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS matches (id TEXT PRIMARY KEY, started_at INTEGER, data TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS history (id TEXT PRIMARY KEY, puuid TEXT, started_at INTEGER, data TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`);
const q = {
  allMatches: db.prepare('SELECT data FROM matches ORDER BY started_at DESC'),
  matchIds: db.prepare('SELECT id FROM matches'),
  putMatch: db.prepare('INSERT OR REPLACE INTO matches (id, started_at, data) VALUES (?, ?, ?)'),
  allHistory: db.prepare('SELECT data FROM history ORDER BY started_at DESC'),
  putHistory: db.prepare('INSERT OR REPLACE INTO history (id, puuid, started_at, data) VALUES (?, ?, ?, ?)'),
  getKv: db.prepare('SELECT value FROM kv WHERE key = ?'),
  putKv: db.prepare('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)'),
};
function inTx(fn) {
  db.exec('BEGIN');
  try {
    fn();
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

// ---------------------------------------------------------------- helpers
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': [
    "default-src 'self'",
    "img-src 'self' data: https://media.valorant-api.com",
    "connect-src 'self' https://valorant-api.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    'font-src https://fonts.gstatic.com',
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; '),
};

function send(req, res, status, body, headers = {}) {
  let buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  const h = { ...SECURITY_HEADERS, ...headers };
  if (!h['Content-Type']) h['Content-Type'] = 'application/json; charset=utf-8';
  if (buf.length > 1024 && /\bgzip\b/.test(String(req.headers['accept-encoding'] || '')) && /json|text|javascript|svg/.test(h['Content-Type'])) {
    buf = zlib.gzipSync(buf);
    h['Content-Encoding'] = 'gzip';
    h['Vary'] = 'Accept-Encoding';
  }
  h['Content-Length'] = buf.length;
  res.writeHead(status, h);
  res.end(req.method === 'HEAD' ? undefined : buf);
}
const json = (req, res, status, obj) => send(req, res, status, obj);

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('Body too large'), { status: 413 }));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null);
      } catch {
        reject(Object.assign(new Error('Invalid JSON'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

// ---------------------------------------------------------------- routes
async function api(req, res, url) {
  const p = url.pathname;

  if (p === '/api/auth/login' && req.method === 'POST') {
    const ip = clientIp(req);
    if (tooManyFailures(ip)) return json(req, res, 429, { error: 'Too many attempts. Try again in 15 minutes.' });
    const body = await readBody(req);
    if (!passwordOk(body?.password)) {
      recordFailure(ip);
      await new Promise((r) => setTimeout(r, 400)); // slow down guessing
      return json(req, res, 401, { error: 'Wrong password.' });
    }
    failures.delete(`ip:${ip}`);
    return send(req, res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(req, newSession(), SESSION_DAYS * 86400) });
  }
  if (p === '/api/auth/logout' && req.method === 'POST') {
    return send(req, res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(req, '', 0) });
  }

  // Everything below requires a session.
  if (!validSession(cookies(req)[COOKIE])) {
    return send(req, res, 401, { error: 'Login required' }, { 'X-Aimable-Auth': 'required' });
  }

  if (p === '/api/auth/me') return json(req, res, 200, { ok: true });

  // HenrikDev proxy: the key never reaches the browser.
  if (p.startsWith('/api/val/')) {
    if (req.method !== 'GET') return json(req, res, 405, { error: 'GET only' });
    const target = new URL(`/valorant/${p.slice('/api/val/'.length)}${url.search}`, 'https://api.henrikdev.xyz');
    if (target.origin !== 'https://api.henrikdev.xyz' || !target.pathname.startsWith('/valorant/')) {
      return json(req, res, 400, { error: 'Bad path' });
    }
    const up = await fetch(target, { headers: HENRIK_KEY ? { Authorization: HENRIK_KEY } : {} });
    const buf = Buffer.from(await up.arrayBuffer());
    const pass = {};
    for (const h of ['content-type', 'x-ratelimit-remaining', 'x-ratelimit-reset', 'x-ratelimit-limit']) {
      const v = up.headers.get(h);
      if (v) pass[h] = v;
    }
    return send(req, res, up.status, buf, { 'Content-Type': pass['content-type'] || 'application/json', ...pass });
  }

  // Storage
  if (p === '/api/data/matches' && req.method === 'GET') {
    const body = `[${q.allMatches.all().map((r) => r.data).join(',')}]`;
    return send(req, res, 200, body);
  }
  if (p === '/api/data/match-ids' && req.method === 'GET') {
    return json(req, res, 200, q.matchIds.all().map((r) => r.id));
  }
  if (p === '/api/data/matches' && req.method === 'POST') {
    const list = await readBody(req);
    if (!Array.isArray(list)) return json(req, res, 400, { error: 'Expected an array' });
    inTx(() => {
      for (const m of list) if (m && typeof m.id === 'string') q.putMatch.run(m.id, Number(m.startedAt) || 0, JSON.stringify(m));
    });
    return json(req, res, 200, { saved: list.length });
  }
  if (p === '/api/data/history' && req.method === 'GET') {
    return send(req, res, 200, `[${q.allHistory.all().map((r) => r.data).join(',')}]`);
  }
  if (p === '/api/data/history' && req.method === 'POST') {
    const list = await readBody(req);
    if (!Array.isArray(list)) return json(req, res, 400, { error: 'Expected an array' });
    inTx(() => {
      for (const h of list)
        if (h && typeof h.id === 'string') q.putHistory.run(h.id, String(h.puuid || ''), Number(h.startedAt) || 0, JSON.stringify(h));
    });
    return json(req, res, 200, { saved: list.length });
  }
  if (p === '/api/data' && req.method === 'DELETE') {
    inTx(() => {
      db.exec('DELETE FROM matches');
      db.exec('DELETE FROM history');
    });
    return json(req, res, 200, { ok: true });
  }
  const kv = p.match(/^\/api\/data\/kv\/([a-z0-9_-]{1,64})$/i);
  if (kv && req.method === 'GET') {
    const row = q.getKv.get(kv[1]);
    return send(req, res, 200, row ? row.value : 'null');
  }
  if (kv && req.method === 'PUT') {
    const value = await readBody(req);
    q.putKv.run(kv[1], JSON.stringify(value));
    return json(req, res, 200, { ok: true });
  }

  return json(req, res, 404, { error: 'Not found' });
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
};

function serveStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  let file = path.resolve(DIST, '.' + rel);
  if (!file.startsWith(DIST + path.sep)) return json(req, res, 400, { error: 'Bad path' });
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html'); // SPA fallback
  if (!fs.existsSync(file)) return send(req, res, 503, 'Site not built. Run npm run build.', { 'Content-Type': 'text/plain' });
  const ext = path.extname(file);
  const cache = rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
  send(req, res, 200, fs.readFileSync(file), { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': cache });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://localhost');
  try {
    if (url.pathname === '/healthz') return send(req, res, 200, 'ok', { 'Content-Type': 'text/plain' });
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(req, res, 405, { error: 'Method not allowed' });
    return serveStatic(req, res, url);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) json(req, res, e.status || 500, { error: e.status ? e.message : 'Server error' });
  }
});

server.listen(PORT, () => console.log(`Aimable listening on :${PORT} (data: ${DATA_DIR})`));
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    server.close();
    db.close();
    process.exit(0);
  });
}
