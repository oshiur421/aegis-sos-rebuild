# AEGIS // Emergency SOS Command Center — Node.js + Tailwind Rebuild

Same-to-same rebuild of the live site **https://sos-system-06x2.onrender.com/**
(fetched 2026-11-29). This is **not** the SafetyGuard app — the Render link
serves a different, tactical-style command dashboard called **AEGIS**.
The SafetyGuard rebuild in `~/workspace/safetyguard-nodejs/` was left untouched.

## Run it

```bash
npm install
cp .env.example .env   # optional; defaults already work
npm start              # -> http://localhost:3000
```

Verify: `npm test` (spawns the server on port 3456 and checks every route).

No login, no password, no admin area — exactly like the live site
(`/admin` and `/community` return plain `Not Found`, see below).

## What the live site is (reverse-engineered)

### Frontend — single page, no framework, no build step

| Piece | Live fact |
|---|---|
| Page | `index.html`, 36,191 bytes, 693 lines. `<title>AEGIS // Emergency SOS Command Center</title>`, meta theme `#07090e`, anti-cache meta + a script that unregisters service workers and clears CacheStorage |
| CSS | `css/style.css`, 67,337 bytes, 3,094 lines. Custom tactical theme, no Tailwind in the original. Dark navy palette: `--bg-abyss #030816`, `--bg-primary #091326`, `--bg-secondary #0E1C36`; threat colours critical `#FF3B30`, high `#ff6d00`, moderate `#ffd600`, low `#1DA1F2`, normal `#00D25B`; Shurokkha blue `#0057FF` / cyan `#1DA1F2` |
| JS | `js/app.js`, 116,320 bytes, 2,833 lines, vanilla JS in one IIFE |
| Fonts | Google Fonts: Inter, JetBrains Mono, Chakra Petch |
| Map | Leaflet 1.9.4 (unpkg CDN) + OpenStreetMap tiles, dark filter (`invert(100%) hue-rotate(180deg)`), centred **Daffodil Smart City [23.8769, 90.3204]**, zoom 14 |
| Header | `SOS SYSTEM` glitch title; `LIGHT MODE` theme toggle (persisted in `localStorage` key `sos_system_theme`); `AUDIO ON` toggle (WebAudio beeps); status pill `SYSTEM: ACTIVE` (green) / `SYSTEM: OFFLINE` (red); clocks tick every 250 ms |
| Surveillance | `LIVE SURVEILLANCE & OPTICAL TELEMETRY`. Tabs CAM-01 // West Perimeter Gate, CAM-02 // Chemical Storage Depot, CAM-03 // Command Helipad & Roof, DRONE-01 // Aerial Overwatch (each with pan/tilt/lux preset + AI target box). Vision modes OPTICAL / NIGHT VISION / THERMAL FLIR. Pan/tilt/zoom/reset buttons, AI TRACKING toggle, snapshot button. Telemetry badges: `REC 720p HD`, `0.0 FPS`, `0.00 Mbps`. Live video is an `<img>` pointed at the sensor gateway `/video_feed` — on the live host it reads 0.0 FPS / 0.00 Mbps (no live video) |
| Alert log | `EMERGENCY ALERT LOG`. Counters CRITICAL / HIGH / MODERATE / LOW (all 0 live), search box, status filter tabs ALL / ACTIVE / ACK'D / RESOLVED, `+ NEW SOS DISPATCH` modal (threat level, incident type, location, sector, details, assigned camera, auto-dispatch), `PURGE` (DELETE, with confirm), `ACKNOWLEDGE ALL`, `EXPORT LOG` (client-side JSON download). Empty state: `NO ALERTS IN SYSTEM`, footer label `SHOWING 0 OF 0 ALERTS • AUTO-REFRESH: 1 SEC` (label text; the code actually polls every **2.5 s**) |
| Radar / dispatch | `SECTOR GEO-SPATIAL RADAR — DAFFODIL SMART CITY` (Leaflet map, legend CRITICAL/HIGH/MODERATE/LOW). `TACTICAL RESPONSE MATRIX — 3/4 READY`: Rapid Squad Alpha (EN ROUTE, Sector 4B, ETA 01m 45s), Medic Team 02 (ON SCENE, Chemical Depot), Recon Drone 01 (AIRBORNE, Sector 7 Helipad, battery 88%). `SYSTEM TELEMETRY & HARDWARE — ALL SYSTEMS GO`: SOS sensors 48/48, satellite link 14 ms, backup power 98.2%, siren stations 8/8 |
| Emergency banner | Hidden by default; flashes on a CRITICAL active alert (`ACTIVE DURESS BEACON DETECTED IN SECTOR 4B…`, `INTERCEPT FEED` / `ACKNOWLEDGE`, elapsed timer) |
| Footer | None — page ends in a large empty dark area |
| No-Google-Maps | No SafetyGuard text anywhere, no SOS card (no name/phone/gender/GPS/SOS button/speed/distance), no community page, no admin link, no GPS sharing |

### Backend the frontend expects — FastAPI microservices (NOT Node.js)

All backend URLs come from one gateway, resolved
`window.CAMERA_SERVER_URL → localStorage → https://sos-ai-sensor-1.onrender.com`:

| Call | Endpoint | Notes |
|---|---|---|
| Health | `GET {gateway}/api/v1/health` | Live reply verified 2026-11-29: `{"status":"healthy","service":"AEGIS Unified Sensor API Gateway","online":true}` |
| List alerts | `GET {gateway}/api/v1/alerts?size=100` | Live reply verified: `[]` (empty — matches the empty log). Polls every 2.5 s |
| Create alert | `POST {gateway}/api/v1/alerts` | `AlertCreate` schema: `title, threat_level (LOW/MEDIUM/HIGH/CRITICAL), detection_source, latitude, longitude, location_name, description, raw_detection_data, send_sms` (auto-true for HIGH/CRITICAL). Missing GPS falls back to 37.774929, -122.419416 |
| Update alert | `PATCH {gateway}/api/v1/alerts/{numericId}` | `{ status: ACKNOWLEDGED \| RESOLVED \| ACTIVE \| FALSE_ALARM, notes? }` |
| Purge alerts | `DELETE {gateway}/api/v1/alerts` | Returns `{ deleted_count }` |
| Video feed | `GET {gateway}/video_feed` | MJPEG `<img>` stream |
| Camera telemetry | `GET {gateway}/status` (every 1 s) | `{ fps, mbps, quality }` — live `/status` returns 200 |
| Webcam frames | `POST {gateway}/api/camera/frame` | Local webcam captured via `getUserMedia`, frames posted |
| PTZ | `POST {gateway}/api/camera/ptz` | Pan/tilt/zoom commands |
| Voice audio | `POST {gateway}/api/voice/audio` | Continuous mic capture chunks |
| Mock data | **None.** The 11 sample alerts (`INITIAL_ALERTS`) are commented out in the JS — alerts come strictly from the backend | |

### Routes that do NOT exist on the live host (verified by curl)

`GET /admin`, `/community`, `/api/health`, `/api/police-stations`, `/health`,
`/api/status`, `/api/sos`, `/video_feed`, `/socket.io/`, `/favicon.ico`,
`/robots.txt` → all **404, plain-text body `Not Found`** (10 bytes).
There is no Socket.IO on the live host and no server-side rendering — the
Render service is a static host for the three files (`/`, `/css/style.css`,
`/js/app.js`). Response headers: Cloudflare/Render (`Server: cloudflare`,
`cf-cache-status: HIT`, `etag`, `last-modified: Tue, 20 Oct 2026`).
## What this rebuild changes (and what it keeps)

**Kept byte-identical:** `index.html` structure/copy, `css/style.css`,
`js/app.js` logic — every section, label, camera preset, dispatch unit,
telemetry value and colour above.

**Changed, minimally and on purpose:**

1. **Backend is now Node.js** (Express + Socket.IO, `server.js`) implementing
   the same `/api/v1/*` endpoints with the same request/response shapes, so
   the app runs fully self-contained. Alerts live in server memory (restart
   clears them — same empty state as live on a fresh boot).
2. **`SOS_BACKEND_CONFIG.baseUrl`** in `app.js` now prefers
   `window.AEGIS_API_BASE` (same origin, injected by the server) and falls
   back to the sensor gateway exactly like live. Camera/voice traffic
   (`/video_feed`, `/status`, `/api/camera/*`, `/api/voice/*`) still points
   at the sensor gateway by default (`CAMERA_SERVER_URL` in `.env`).
3. **Tailwind CSS** wired in via the Play CDN in `<head>` with
   `preflight: false`, so the tactical theme CSS is untouched and the visuals
   do not shift. Tailwind utilities are available for future work.
4. **Socket.IO live push** added (`public/js/socket-bridge.js`): the server
   broadcasts `alerts:updated` on every create/update/purge and the bridge
   re-fetches the log. The original 2.5 s polling still runs unchanged, so
   if the socket drops, nothing breaks. (Live has no Socket.IO.)
5. **`/admin` and `/community` stay 404 `Not Found`**, like live. No login
   wall was added — the live site has no admin area to rebuild.

## API (this server)

| Method & path | Behaviour |
|---|---|
| `GET /api/v1/health` | `{ status: "healthy", service: "AEGIS SOS Command API — Node.js rebuild", online: true }` |
| `GET /api/v1/alerts?size=100` | Alerts, newest first |
| `GET /api/v1/alerts/:id` | One alert, or 404 |
| `POST /api/v1/alerts` | Create (201); same `AlertCreate` fields as the FastAPI schema |
| `PATCH /api/v1/alerts/:id` | `{ status }` → updated alert, or 404 / 400 |
| `DELETE /api/v1/alerts` | `{ deleted_count }`, clears the log |
| `GET /status` | `{ fps: 0, mbps: 0, quality: "720p HD" }` |
| `POST /api/camera/frame`, `/api/camera/ptz`, `/api/voice/audio` | Acknowledged `{ ok: true, ... }` |
| Socket.IO | `alerts` on connect, `alerts:updated` on every change |

## What could NOT be verified from outside

- The FastAPI backend's write paths (POST/PATCH/DELETE on the sensor
  gateway) were **not** exercised — only read-only `GET /api/v1/health`
  and `GET /api/v1/alerts?size=100` were probed, so no live data was changed.
  The request/response shapes above come from reading the frontend JS.
- Whether the sensor gateway's `/video_feed` actually streams (the live
  dashboard itself shows 0.0 FPS / 0.00 Mbps, i.e. no live video at check time).
- The browser check (1920 px) reported a clock/date/weather strip and a
  DISPATCH / SURVEILLANCE / TELEMETRY / COMMAND nav; the HTML served by the
  host (36,191 bytes, fetched by curl) contains **neither** — the rebuild
  matches the served HTML. The JS does reference `clock-local` / `clock-utc`
  / `session-uptime` element IDs that do not exist in the served HTML (guarded
  by `if`, so harmless).

## Deploy notes

- This is a long-running Node server — deploy to Render / Railway / Fly.io /
  a VPS with `npm install && npm start`, **not** Vercel (server + Socket.IO
  need a persistent process). Set `PORT` and `CAMERA_SERVER_URL` in the
  host's env vars.
- Camera feed, PTZ, telemetry and voice still depend on the sensor gateway
  (`sos-ai-sensor-1.onrender.com`) unless you point `CAMERA_SERVER_URL` at
  your own sensor service. If that gateway is down, the dashboard still
  loads; the header flips to `SYSTEM: OFFLINE` and the alert log stays empty.
