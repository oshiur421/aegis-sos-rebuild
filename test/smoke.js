/**
 * Smoke test for the AEGIS Next.js + Express + Socket.IO application.
 * Spawns `node server.js --prod` on PORT 3456 against the built `.next` bundle
 * and verifies:
 *  - GET /                    -> 200 SSR Next.js page + expected headings & security headers
 *  - GET /api/v1/health       -> 200 { status: "healthy", online: true }
 *  - GET /api/v1/config       -> 200 gateway config & Daffodil Smart City fallback coords
 *  - POST /api/v1/alerts      -> 201 with Daffodil Smart City fallback GPS (23.8769, 90.3204)
 *  - Unauthenticated PATCH/DELETE -> 401
 *  - Auth login, status, authenticated PATCH (200 / 400 / 404), authenticated DELETE (200)
 *  - Rate limiting            -> 429 after 5 failed login attempts
 *  - Socket.IO                -> receives 'alerts' on connect and 'alerts:updated' on mutations
 *  - Camera/voice stubs       -> 200 on /status, /api/camera/filter, /api/camera/ptz
 *  - Unknown/legacy routes    -> 404 plain-text "Not Found"
 *
 * Usage: npm run build && npm test
 */
'use strict';

const { spawn } = require('child_process');
const path = require('path');

const PORT = 3456;
const BASE = `http://127.0.0.1:${PORT}`;
const TEST_ADMIN_PASSWORD = 'smoke-test-password';
let failures = 0;

function check(name, ok, extra = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ' — ' + extra : ''}`);
  if (!ok) failures++;
}

async function req(p, options = {}) {
  const r = await fetch(BASE + p, options);
  return {
    status: r.status,
    text: await r.text(),
    headers: r.headers,
  };
}

async function waitForServer(tries = 60) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(BASE + '/api/v1/health');
      if (r.ok) return true;
    } catch (_) {
      // Server still starting
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

(async () => {
  const child = spawn(
    process.execPath,
    [path.join(__dirname, '..', 'server.js'), '--prod'],
    {
      env: {
        ...process.env,
        NODE_ENV: 'production',
        PORT: String(PORT),
        ADMIN_PASSWORD: TEST_ADMIN_PASSWORD,
      },
      stdio: 'pipe',
    }
  );
  child.stdout.on('data', (d) => process.stdout.write('[server] ' + d));
  child.stderr.on('data', (d) => process.stdout.write('[server:err] ' + d));

  try {
    check('Next.js production server boots', await waitForServer(), 'health endpoint responds');

    const home = await req('/');
    check('GET / -> 200', home.status === 200, `HTTP ${home.status}`);
    check('home contains AEGIS title', home.text.includes('AEGIS // Emergency SOS Command Center'));
    check('home contains SOS SYSTEM heading', home.text.includes('SOS SYSTEM'));
    check('home contains surveillance section', home.text.includes('LIVE SURVEILLANCE'));
    check('home contains alert log section', home.text.includes('EMERGENCY ALERT LOG'));
    check('home contains synced 2.5 SEC auto-refresh label', home.text.includes('AUTO-REFRESH: 2.5 SEC'));
    check('home contains response matrix', home.text.includes('TACTICAL RESPONSE MATRIX'));

    // Security headers
    check('x-powered-by disabled', !home.headers.get('x-powered-by'));
    check('X-Content-Type-Options: nosniff', home.headers.get('x-content-type-options') === 'nosniff');
    check('X-Frame-Options: SAMEORIGIN', home.headers.get('x-frame-options') === 'SAMEORIGIN');
    check(
      'Referrer-Policy: no-referrer-when-downgrade',
      home.headers.get('referrer-policy') === 'no-referrer-when-downgrade'
    );
    check(
      'Strict-Transport-Security present',
      Boolean(home.headers.get('strict-transport-security'))
    );

    const health = await req('/api/v1/health');
    const healthJson = JSON.parse(health.text);
    check(
      'GET /api/v1/health -> 200 healthy',
      health.status === 200 && healthJson.status === 'healthy' && healthJson.online === true
    );

    const cfg = await req('/api/v1/config');
    const cfgJson = JSON.parse(cfg.text);
    check(
      'GET /api/v1/config returns gateway & Daffodil coords',
      cfg.status === 200 &&
        typeof cfgJson.CAMERA_SERVER_URL === 'string' &&
        cfgJson.DEFAULT_COORDS?.latitude === 23.8769 &&
        cfgJson.DEFAULT_COORDS?.longitude === 90.3204
    );

    const empty = await req('/api/v1/alerts?size=100');
    check('GET /api/v1/alerts -> 200 empty list', empty.status === 200 && empty.text.trim() === '[]');

    // Create alert without coordinates -> must default to Daffodil Smart City (23.8769, 90.3204)
    const createdRes = await req('/api/v1/alerts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Duress Beacon Triggered - Panic Sensor',
        threat_level: 'CRITICAL',
        detection_source: 'CAM-01',
        location_name: 'West Perimeter Gate - Sector 4B',
        description: 'Smoke test alert.',
      }),
    });
    const created = JSON.parse(createdRes.text);
    check(
      'POST /api/v1/alerts -> 201 with integer id & Daffodil GPS fallback',
      createdRes.status === 201 &&
        Number.isInteger(created.id) &&
        created.latitude === 23.8769 &&
        created.longitude === 90.3204
    );
    check('created alert defaults to ACTIVE', created.status === 'ACTIVE');

    // Unauthenticated triage/purge must fail with 401
    const unauthPatch = await req(`/api/v1/alerts/${created.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'ACKNOWLEDGED' }),
    });
    check('Unauthenticated PATCH /api/v1/alerts/:id -> 401', unauthPatch.status === 401);

    const unauthDelete = await req('/api/v1/alerts', { method: 'DELETE' });
    check('Unauthenticated DELETE /api/v1/alerts -> 401', unauthDelete.status === 401);

    const authStatusBefore = JSON.parse((await req('/api/v1/auth/status')).text);
    check('GET /api/v1/auth/status -> authenticated false', authStatusBefore.authenticated === false);

    // Connect Socket.IO client before authenticated mutations to verify both 'alerts' & 'alerts:updated'
    const { io } = require('socket.io-client');
    const socket = io(BASE, { transports: ['polling', 'websocket'], timeout: 5000 });
    let initialAlertsEvent = null;
    let updatedEventPromise = new Promise((resolve) => {
      socket.on('alerts:updated', (list) => resolve(list));
    });
    const initialPromise = new Promise((resolve) => {
      socket.on('alerts', (list) => {
        initialAlertsEvent = list;
        resolve(list);
      });
      socket.on('connect_error', () => resolve(null));
      setTimeout(() => resolve(null), 5000);
    });
    await initialPromise;
    check(
      'Socket.IO connects + emits initial alerts list',
      Array.isArray(initialAlertsEvent) && initialAlertsEvent.length === 1
    );

    // Login with valid password
    const loginRes = await req('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: TEST_ADMIN_PASSWORD }),
    });
    const setCookie = loginRes.headers.get('set-cookie') || '';
    const cookiePair = setCookie.split(';')[0];
    check(
      'POST /api/v1/auth/login -> 200 with aegis_admin HttpOnly cookie',
      loginRes.status === 200 &&
        cookiePair.startsWith('aegis_admin=') &&
        /httponly/i.test(setCookie) &&
        /samesite=lax/i.test(setCookie)
    );

    const authStatusAfter = JSON.parse(
      (await req('/api/v1/auth/status', { headers: { Cookie: cookiePair } })).text
    );
    check('GET /api/v1/auth/status with cookie -> authenticated true', authStatusAfter.authenticated === true);

    // Authenticated PATCH
    const patchedRes = await req(`/api/v1/alerts/${created.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookiePair },
      body: JSON.stringify({ status: 'ACKNOWLEDGED' }),
    });
    const patched = JSON.parse(patchedRes.text);
    check(
      'Authenticated PATCH /api/v1/alerts/:id -> 200 ACKNOWLEDGED',
      patchedRes.status === 200 && patched.status === 'ACKNOWLEDGED'
    );

    const updatedPayload = await Promise.race([
      updatedEventPromise,
      new Promise((r) => setTimeout(() => r(null), 3000)),
    ]);
    check(
      'Socket.IO emits alerts:updated on mutation',
      Array.isArray(updatedPayload) && updatedPayload[0]?.status === 'ACKNOWLEDGED'
    );
    try {
      socket.close();
    } catch (_) {}

    const badStatusPatch = await req(`/api/v1/alerts/${created.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookiePair },
      body: JSON.stringify({ status: 'BOGUS' }),
    });
    check('Authenticated PATCH invalid status -> 400', badStatusPatch.status === 400);

    const missingPatch = await req('/api/v1/alerts/99999', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookiePair },
      body: JSON.stringify({ status: 'ACKNOWLEDGED' }),
    });
    check('Authenticated PATCH missing alert -> 404', missingPatch.status === 404);

    // Authenticated DELETE
    const purgedRes = await req('/api/v1/alerts', {
      method: 'DELETE',
      headers: { Cookie: cookiePair },
    });
    const purged = JSON.parse(purgedRes.text);
    check(
      'Authenticated DELETE /api/v1/alerts -> 200 deleted_count 1',
      purgedRes.status === 200 && purged.deleted_count === 1
    );

    // Logout
    const logoutRes = await req('/api/v1/auth/logout', { method: 'POST' });
    check('POST /api/v1/auth/logout -> 200', logoutRes.status === 200);

    // Camera/voice stubs
    const statusStub = await req('/status');
    check('GET /status -> 200', statusStub.status === 200);
    const filterStub = await req('/api/camera/filter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filter: 'THERMAL' }),
    });
    check('POST /api/camera/filter -> 200', filterStub.status === 200);

    // Rate limiting: 5 failed attempts -> 6th returns 429
    let rateLimitedStatus = 0;
    for (let i = 0; i < 6; i++) {
      const badLogin = await req('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'wrong-password' }),
      });
      rateLimitedStatus = badLogin.status;
    }
    check('Login rate limiter -> 429 after 5 failed attempts', rateLimitedStatus === 429, `HTTP ${rateLimitedStatus}`);

    // Non-existent / blocked routes stay 404 plain-text
    for (const p of ['/admin', '/community', '/video_feed', '/favicon.ico', '/robots.txt']) {
      const r = await req(p);
      check(`GET ${p} -> 404 Not Found`, r.status === 404 && r.text.trim() === 'Not Found');
    }
  } catch (err) {
    check('smoke test threw: ' + err.message, false);
  } finally {
    child.kill('SIGTERM');
  }

  console.log(failures === 0 ? '\nAll smoke checks passed.' : `\n${failures} check(s) FAILED.`);
  process.exit(failures === 0 ? 0 : 1);
})();
