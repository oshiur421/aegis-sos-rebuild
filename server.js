/**
 * AEGIS // Emergency SOS Command Center — Single-Process Custom Server
 * =====================================================================
 * Integrates:
 *   - Next.js (App Router) frontend served at `/` and `/_next/*`
 *   - Express REST API (`/api/v1/*`, `/status`, `/api/camera/*`, `/api/voice/*`)
 *   - Socket.IO real-time alert push (`alerts`, `alerts:updated`)
 *   - Security headers, IP-based login rate limiting, and cookie-based operator auth
 */
'use strict';

if (process.argv.includes('--prod')) {
  process.env.NODE_ENV = 'production';
}

require('dotenv').config();

const crypto = require('crypto');
const http = require('http');
const path = require('path');
const express = require('express');
const next = require('next');
const { Server } = require('socket.io');

const dev = process.env.NODE_ENV !== 'production';
const PORT = parseInt(process.env.PORT || '3000', 10);
const CAMERA_SERVER_URL = process.env.CAMERA_SERVER_URL || 'https://sos-ai-sensor-1.onrender.com';
const VOICE_SERVER_URL = process.env.VOICE_SERVER_URL || '';
const CORS_ORIGIN = process.env.CORS_ORIGIN || '';

if (!process.env.ADMIN_PASSWORD) {
  console.warn(
    '[AEGIS Security] ADMIN_PASSWORD is not set; defaulting to "admin123". ' +
      'Set ADMIN_PASSWORD in your environment before deploying to production.'
  );
}
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123';

// Ephemeral per-process HMAC key for signing `aegis_admin` session cookies
const SESSION_SECRET = crypto.randomBytes(32);
const SESSION_COOKIE_NAME = 'aegis_admin';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

// IP-based login rate limiting: max 5 failed attempts per 15 minutes
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_LOGIN_FAILURES = 5;
const loginFailures = new Map();

// ---------------------------------------------------------------------------
// Crypto & Auth Helpers
// ---------------------------------------------------------------------------
function sha256Buffer(value) {
  return crypto.createHash('sha256').update(String(value || ''), 'utf8').digest();
}

function verifyAdminPassword(submitted) {
  if (typeof submitted !== 'string' || submitted.length === 0) return false;
  const submittedHash = sha256Buffer(submitted);
  const expectedHash = sha256Buffer(ADMIN_PASSWORD);
  return crypto.timingSafeEqual(submittedHash, expectedHash);
}

function signSessionToken() {
  const nonce = crypto.randomBytes(16).toString('hex');
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const payload = `${nonce}.${expiresAt}`;
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

function verifySessionToken(token) {
  if (typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [nonce, expiresStr, sigHex] = parts;
  const expiresAt = Number(expiresStr);
  if (!nonce || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) return false;
  if (!/^[a-f0-9]{64}$/i.test(sigHex)) return false;

  const expectedHex = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`${nonce}.${expiresStr}`)
    .digest('hex');

  const sigBuf = Buffer.from(sigHex, 'hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (sigBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expectedBuf);
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const cookies = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(val);
      } catch (_) {
        cookies[key] = val;
      }
    }
  }
  return cookies;
}

function isAuthenticated(req) {
  const cookies = parseCookies(req);
  return verifySessionToken(cookies[SESSION_COOKIE_NAME]);
}

function requireAdmin(req, res, nextFn) {
  if (!isAuthenticated(req)) {
    return res.status(401).json({ detail: 'Operator authentication required' });
  }
  return nextFn();
}

function getClientIp(req) {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function getRateLimitEntry(ip) {
  const now = Date.now();
  const entry = loginFailures.get(ip);
  if (!entry) return null;
  if (now >= entry.resetAt) {
    loginFailures.delete(ip);
    return null;
  }
  return entry;
}

function recordFailedLogin(ip) {
  const now = Date.now();
  const existing = getRateLimitEntry(ip);
  if (!existing) {
    loginFailures.set(ip, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
  } else {
    existing.count += 1;
  }
}

// ---------------------------------------------------------------------------
// In-memory alert store (FastAPI AlertResponse compatible)
// ---------------------------------------------------------------------------
let alerts = [];
let nextId = 1;

const VALID_STATUSES = new Set(['ACTIVE', 'ACKNOWLEDGED', 'RESOLVED', 'FALSE_ALARM']);
const VALID_THREATS = new Set(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);
const DEFAULT_LAT = 23.8769;
const DEFAULT_LON = 90.3204;

function normaliseThreat(raw) {
  let t = String(raw || 'HIGH').toUpperCase();
  if (t === 'MODERATE') t = 'MEDIUM';
  return VALID_THREATS.has(t) ? t : 'HIGH';
}

function toAlertResponse(rec) {
  return {
    id: rec.id,
    title: rec.title,
    threat_level: rec.threat_level,
    detection_source: rec.detection_source,
    latitude: rec.latitude,
    longitude: rec.longitude,
    location_name: rec.location_name,
    description: rec.description,
    raw_detection_data: rec.raw_detection_data,
    send_sms: rec.send_sms,
    sms_status: rec.sms_status,
    status: rec.status,
    snapshot_b64: rec.snapshot_b64,
    timestamp: rec.timestamp,
    created_at: rec.created_at,
  };
}

// ---------------------------------------------------------------------------
// Bootstrap Next.js + Express + Socket.IO
// ---------------------------------------------------------------------------
const nextApp = next({ dev, dir: __dirname });
const handle = nextApp.getRequestHandler();

nextApp
  .prepare()
  .then(() => {
    const app = express();
    const server = http.createServer(app);
    const io = new Server(server, {
      cors: CORS_ORIGIN
        ? {
            origin: CORS_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean),
            credentials: true,
          }
        : undefined,
    });

    app.disable('x-powered-by');
    app.set('trust proxy', 1);

    // Security headers & optional CORS
    app.use((req, res, nextFn) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Frame-Options', 'SAMEORIGIN');
      res.setHeader('Referrer-Policy', 'no-referrer-when-downgrade');
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');

      if (CORS_ORIGIN) {
        const allowed = CORS_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean);
        const reqOrigin = req.headers.origin;
        if (allowed.includes('*')) {
          res.setHeader('Access-Control-Allow-Origin', '*');
        } else if (reqOrigin && allowed.includes(reqOrigin)) {
          res.setHeader('Access-Control-Allow-Origin', reqOrigin);
          res.setHeader('Vary', 'Origin');
          res.setHeader('Access-Control-Allow-Credentials', 'true');
        }
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
        if (req.method === 'OPTIONS') return res.sendStatus(204);
      }

      return nextFn();
    });

    function broadcastAlerts() {
      const sorted = [...alerts].sort((a, b) => b.id - a.id).map(toAlertResponse);
      io.emit('alerts:updated', sorted);
    }

    // Body parsers scoped to API/status routes so Next.js streams are untouched
    const jsonParser = express.json({ limit: '10mb' });
    const urlEncodedParser = express.urlencoded({ extended: true, limit: '10mb' });

    // -----------------------------------------------------------------------
    // Health & Runtime Config
    // -----------------------------------------------------------------------
    app.get('/api/v1/health', (req, res) => {
      res.json({
        status: 'healthy',
        service: 'AEGIS SOS Command API — Next.js + Express',
        online: true,
      });
    });

    app.get('/api/v1/config', (req, res) => {
      res.json({
        CAMERA_SERVER_URL,
        VOICE_SERVER_URL: VOICE_SERVER_URL || CAMERA_SERVER_URL,
        DEFAULT_COORDS: { latitude: DEFAULT_LAT, longitude: DEFAULT_LON },
      });
    });

    // -----------------------------------------------------------------------
    // Operator Authentication
    // -----------------------------------------------------------------------
    app.get('/api/v1/auth/status', (req, res) => {
      res.json({ authenticated: isAuthenticated(req) });
    });

    app.post('/api/v1/auth/login', jsonParser, (req, res) => {
      const ip = getClientIp(req);
      const limitEntry = getRateLimitEntry(ip);

      if (limitEntry && limitEntry.count >= MAX_LOGIN_FAILURES) {
        const retryAfter = Math.max(1, Math.ceil((limitEntry.resetAt - Date.now()) / 1000));
        res.setHeader('Retry-After', String(retryAfter));
        return res.status(429).json({
          detail: 'Too many failed login attempts. Please try again later.',
          retry_after_seconds: retryAfter,
        });
      }

      const password = req.body && typeof req.body.password === 'string' ? req.body.password : '';
      if (!verifyAdminPassword(password)) {
        recordFailedLogin(ip);
        return res.status(401).json({ detail: 'Invalid operator credentials' });
      }

      loginFailures.delete(ip);
      const token = signSessionToken();
      const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';

      res.cookie(SESSION_COOKIE_NAME, token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: !dev && isHttps,
        maxAge: SESSION_TTL_MS,
        path: '/',
      });

      return res.json({ authenticated: true });
    });

    app.post('/api/v1/auth/logout', (req, res) => {
      res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
      res.json({ authenticated: false });
    });

    // -----------------------------------------------------------------------
    // Alerts API (FastAPI-compatible; PATCH/DELETE protected by requireAdmin)
    // -----------------------------------------------------------------------
    app.get('/api/v1/alerts', (req, res) => {
      const size = Math.max(1, Math.min(500, parseInt(req.query.size || '100', 10) || 100));
      const sorted = [...alerts].sort((a, b) => b.id - a.id);
      res.json(sorted.slice(0, size).map(toAlertResponse));
    });

    app.get('/api/v1/alerts/:id', (req, res) => {
      const rec = alerts.find((a) => a.id === parseInt(req.params.id, 10));
      if (!rec) return res.status(404).json({ detail: 'Alert not found' });
      return res.json(toAlertResponse(rec));
    });

    app.post('/api/v1/alerts', jsonParser, urlEncodedParser, (req, res) => {
      const b = req.body || {};
      const now = new Date().toISOString();
      const lat =
        typeof b.latitude === 'number' && Number.isFinite(b.latitude) ? b.latitude : DEFAULT_LAT;
      const lon =
        typeof b.longitude === 'number' && Number.isFinite(b.longitude) ? b.longitude : DEFAULT_LON;
      const threat = normaliseThreat(b.threat_level || b.threatLevel);

      const rec = {
        id: nextId++,
        title: b.title || 'Emergency Detection Alert',
        threat_level: threat,
        detection_source: b.detection_source || b.detectionSource || 'AI_CAMERA',
        latitude: Number(lat.toFixed(6)),
        longitude: Number(lon.toFixed(6)),
        location_name: b.location_name || b.location || 'Daffodil Smart City - Ashulia, Dhaka',
        description: b.description || 'Emergency telemetry alert registered.',
        raw_detection_data: b.raw_detection_data || {
          sector: b.sector || null,
          source: 'AEGIS_SOS_SYSTEM',
        },
        send_sms:
          typeof b.send_sms === 'boolean' ? b.send_sms : threat === 'CRITICAL' || threat === 'HIGH',
        sms_status: null,
        status: 'ACTIVE',
        snapshot_b64: b.snapshot_b64 || null,
        timestamp: now,
        created_at: now,
      };

      alerts.push(rec);
      broadcastAlerts();
      return res.status(201).json(toAlertResponse(rec));
    });

    app.patch('/api/v1/alerts/:id', requireAdmin, jsonParser, (req, res) => {
      const rec = alerts.find((a) => a.id === parseInt(req.params.id, 10));
      if (!rec) return res.status(404).json({ detail: 'Alert not found' });

      const status = String((req.body || {}).status || '').toUpperCase();
      if (!VALID_STATUSES.has(status)) {
        return res
          .status(400)
          .json({ detail: `Invalid status (use one of ${[...VALID_STATUSES].join(', ')})` });
      }

      rec.status = status;
      if (req.body && req.body.notes) {
        rec.raw_detection_data = { ...rec.raw_detection_data, notes: req.body.notes };
      }

      broadcastAlerts();
      return res.json(toAlertResponse(rec));
    });

    app.delete('/api/v1/alerts', requireAdmin, (req, res) => {
      const deletedCount = alerts.length;
      alerts = [];
      broadcastAlerts();
      return res.json({ deleted_count: deletedCount });
    });

    // -----------------------------------------------------------------------
    // Camera / Voice Microservice Stubs (same-origin fallbacks)
    // -----------------------------------------------------------------------
    app.get('/status', (req, res) => {
      res.json({ fps: 0, mbps: 0, quality: '720p HD' });
    });

    app.post('/api/camera/frame', express.raw({ type: '*/*', limit: '10mb' }), (req, res) => {
      res.json({ ok: true, received: true, bytes: req.body ? req.body.length : 0 });
    });

    app.post('/api/camera/ptz', jsonParser, (req, res) => {
      res.json({ ok: true, ...(req.body || {}) });
    });

    app.post('/api/camera/filter', jsonParser, (req, res) => {
      res.json({ ok: true, filter: (req.body && req.body.filter) || 'NORMAL' });
    });

    app.post('/api/voice/audio', express.raw({ type: '*/*', limit: '10mb' }), (req, res) => {
      res.json({ ok: true, received: true, bytes: req.body ? req.body.length : 0 });
    });

    // -----------------------------------------------------------------------
    // Socket.IO
    // -----------------------------------------------------------------------
    io.on('connection', (socket) => {
      const sorted = [...alerts].sort((a, b) => b.id - a.id).map(toAlertResponse);
      socket.emit('alerts', sorted);
    });

    // -----------------------------------------------------------------------
    // Next.js App Router & Static Assets
    // -----------------------------------------------------------------------
    app.get('/', (req, res) => handle(req, res));
    app.all('/_next/*', (req, res) => handle(req, res));
    if (dev) {
      app.all('/__nextjs*', (req, res) => handle(req, res));
    }

    // Everything else stays plain-text 404 Not Found (/admin, /community, /video_feed, ...)
    app.use((req, res) => {
      res.status(404).type('text/plain').send('Not Found\n');
    });

    server.listen(PORT, () => {
      console.log(
        `AEGIS SOS Command Center (${dev ? 'dev' : 'production'}) listening on http://localhost:${PORT}`
      );
      console.log(`Camera/voice gateway: ${CAMERA_SERVER_URL}`);
    });
  })
  .catch((err) => {
    console.error('[AEGIS Server] Failed to prepare Next.js app:', err);
    process.exit(1);
  });
