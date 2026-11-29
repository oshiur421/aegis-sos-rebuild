'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import AlertLog from '../components/AlertLog';
import AuthModal from '../components/AuthModal';
import CreateSosModal from '../components/CreateSosModal';
import EmergencyBanner from '../components/EmergencyBanner';
import Header from '../components/Header';
import SurveillanceViewport from '../components/SurveillanceViewport';
import { DEFAULT_REMOTE_GATEWAY, mapBackendAlertToFrontend } from '../lib/alerts';
import { audioSynth } from '../lib/audio';

const IncidentMap = dynamic(() => import('../components/IncidentMap'), {
  ssr: false,
  loading: () => (
    <div className="radar-module-box">
      <div className="radar-header">
        <div className="radar-title-wrap">
          <span className="radar-pulse-dot" />
          <h3 className="module-title">SECTOR GEO-SPATIAL RADAR</h3>
        </div>
        <span className="radar-range font-mono">INITIALIZING...</span>
      </div>
      <div
        className="flex items-center justify-center font-mono text-xs text-[#64748b]"
        style={{ width: '100%', height: '260px', borderRadius: '6px', background: '#030816' }}
      >
        LOADING GEO-SPATIAL RADAR...
      </div>
    </div>
  ),
});

const AUTO_REFRESH_MS = 2500;

export default function CommandDashboardPage() {
  const [alerts, setAlerts] = useState([]);
  const [isOnline, setIsOnline] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [activeCamId, setActiveCamId] = useState('cam-1');
  const [gatewayConfig, setGatewayConfig] = useState({
    cameraServerUrl: DEFAULT_REMOTE_GATEWAY,
    voiceServerUrl: DEFAULT_REMOTE_GATEWAY,
  });

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [toasts, setToasts] = useState([]);

  const isFetchingRef = useRef(false);
  const cameraHeroRef = useRef(null);

  const showToast = useCallback((message, isCritical = false) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { id, message, isCritical }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  const mergeBackendAlerts = useCallback((rawList) => {
    const backendAlerts = (Array.isArray(rawList) ? rawList : []).map(mapBackendAlertToFrontend);
    const backendIds = new Set(backendAlerts.map((a) => String(a.id)));
    setAlerts((prev) => {
      const localVoiceAlerts = prev.filter(
        (a) => !backendIds.has(String(a.id)) && a.detection_source === 'AI-VOICE-SENSOR'
      );
      return [...localVoiceAlerts, ...backendAlerts];
    });
  }, []);

  const fetchAlertsFromBackend = useCallback(async () => {
    if (isFetchingRef.current) return false;
    isFetchingRef.current = true;
    try {
      const res = await fetch('/api/v1/alerts?size=100', {
        method: 'GET',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) {
        setIsOnline(false);
        return false;
      }
      setIsOnline(true);
      const data = await res.json();
      const list = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : [];
      mergeBackendAlerts(list);
      return true;
    } catch (_) {
      setIsOnline(false);
      return false;
    } finally {
      isFetchingRef.current = false;
    }
  }, [mergeBackendAlerts]);

  // Initial config, auth status, health check, alerts fetch, 2.5s polling, and Socket.IO
  useEffect(() => {
    fetch('/api/v1/config', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((cfg) => {
        if (!cfg) return;
        setGatewayConfig({
          cameraServerUrl: cfg.CAMERA_SERVER_URL || DEFAULT_REMOTE_GATEWAY,
          voiceServerUrl: cfg.VOICE_SERVER_URL || cfg.CAMERA_SERVER_URL || DEFAULT_REMOTE_GATEWAY,
        });
      })
      .catch(() => {});

    fetch('/api/v1/auth/status', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setIsAuthenticated(Boolean(data.authenticated));
      })
      .catch(() => {});

    fetch('/api/v1/health', { cache: 'no-store' })
      .then((r) => setIsOnline(r.ok))
      .catch(() => setIsOnline(false));

    fetchAlertsFromBackend();
    const pollId = setInterval(fetchAlertsFromBackend, AUTO_REFRESH_MS);

    let socket;
    try {
      socket = io({ transports: ['polling', 'websocket'] });
      socket.on('alerts', (list) => {
        setIsOnline(true);
        mergeBackendAlerts(list);
      });
      socket.on('alerts:updated', (list) => {
        setIsOnline(true);
        mergeBackendAlerts(list);
      });
    } catch (_) {
      // Fallback polling stays active
    }

    return () => {
      clearInterval(pollId);
      if (socket) socket.close();
    };
  }, [fetchAlertsFromBackend, mergeBackendAlerts]);

  // Escape closes modals
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setIsCreateOpen(false);
        setIsAuthOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const handleLogout = async () => {
    try {
      await fetch('/api/v1/auth/logout', { method: 'POST' });
    } catch (_) {}
    setIsAuthenticated(false);
    showToast('Operator session closed');
  };

  const handleCreateAlert = async (payload, threatLevel) => {
    const res = await fetch('/api/v1/alerts', {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`HTTP ${res.status}: ${errText}`);
    }

    const created = await res.json();
    const mapped = mapBackendAlertToFrontend(created);
    setAlerts((prev) => {
      if (prev.some((a) => String(a.id) === String(mapped.id))) return prev;
      return [mapped, ...prev];
    });

    if (threatLevel === 'CRITICAL') {
      audioSynth.playEmergencyAlarm();
    } else {
      audioSynth.playBeep(880, 'sine', 0.1, 0.15);
    }

    showToast(
      `⚡ Alert #${mapped.id} Registered in Command Backend`,
      threatLevel === 'CRITICAL'
    );
  };

  const handleUpdateAlertStatus = async (alertId, targetStatus) => {
    const numericId = parseInt(alertId, 10);
    if (Number.isNaN(numericId)) {
      showToast(`Invalid alert ID: ${alertId}`, true);
      return false;
    }

    try {
      const res = await fetch(`/api/v1/alerts/${numericId}`, {
        method: 'PATCH',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ status: targetStatus }),
      });

      if (res.status === 401) {
        setIsAuthenticated(false);
        setIsAuthOpen(true);
        showToast('Operator authentication required to modify alerts.', true);
        return false;
      }

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`HTTP ${res.status}: ${errText}`);
      }

      const updated = await res.json();
      const mapped = mapBackendAlertToFrontend(updated);
      setAlerts((prev) =>
        prev.map((a) => (String(a.id) === String(mapped.id) ? mapped : a))
      );

      if (targetStatus === 'ACKNOWLEDGED') {
        audioSynth.playAckTone();
        showToast(`⚡ Alert #${alertId} Acknowledged`);
      } else {
        audioSynth.playBeep(880, 'sine', 0.1, 0.1);
        showToast(`⚡ Incident #${alertId} Marked ${targetStatus}`);
      }
      return true;
    } catch (err) {
      showToast(`❌ Unable to update alert #${alertId}: ${err.message}`, true);
      return false;
    }
  };

  const handleAcknowledgeAll = async () => {
    const activeAlerts = alerts.filter((a) => a.status === 'active');
    if (activeAlerts.length === 0) {
      showToast('No active pending alerts to acknowledge');
      return;
    }

    let okCount = 0;
    for (const a of activeAlerts) {
      const res = await fetch(`/api/v1/alerts/${parseInt(a.id, 10)}`, {
        method: 'PATCH',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ status: 'ACKNOWLEDGED' }),
      });
      if (res.status === 401) {
        setIsAuthenticated(false);
        setIsAuthOpen(true);
        showToast('Operator authentication required to acknowledge alerts.', true);
        return;
      }
      if (res.ok) okCount++;
    }

    if (okCount > 0) {
      audioSynth.playAckTone();
      await fetchAlertsFromBackend();
      showToast(`⚡ Acknowledged ${okCount} of ${activeAlerts.length} alerts`);
    }
  };

  const handlePurgeAll = async () => {
    try {
      const res = await fetch('/api/v1/alerts', {
        method: 'DELETE',
        headers: { Accept: 'application/json' },
      });

      if (res.status === 401) {
        setIsAuthenticated(false);
        setIsAuthOpen(true);
        showToast('Operator authentication required to purge alert logs.', true);
        return;
      }

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const data = await res.json();
      const deletedCount = typeof data.deleted_count === 'number' ? data.deleted_count : 0;
      setAlerts([]);
      audioSynth.playAckTone();
      showToast(`🗑️ Alert logs purged (${deletedCount} records removed).`);
    } catch (err) {
      showToast(`❌ Failed to purge alert logs: ${err.message}`, true);
    }
  };

  const handleVoiceAlert = useCallback(
    (voiceAlert, keywordDisplay) => {
      setAlerts((prev) => {
        if (prev.some((a) => String(a.id) === String(voiceAlert.id))) return prev;
        return [voiceAlert, ...prev];
      });
      audioSynth.playEmergencyAlarm();
      showToast(
        `🚨 VOICE SOS: Distress Keyword ${keywordDisplay} Detected! Alert logged.`,
        true
      );
    },
    [showToast]
  );

  const handleLocateCam = useCallback((camKey) => {
    setActiveCamId(camKey || 'cam-1');
    cameraHeroRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  const activeCriticalAlert = alerts.find(
    (a) => a.threatLevel === 'CRITICAL' && a.status === 'active'
  );

  return (
    <div className="command-container">
      <Header
        isOnline={isOnline}
        isAuthenticated={isAuthenticated}
        onOpenAuth={() => setIsAuthOpen(true)}
        onLogout={handleLogout}
        showToast={showToast}
      />

      <EmergencyBanner
        activeCriticalAlert={activeCriticalAlert}
        onInterceptFeed={(alert) => handleLocateCam(alert.linkedCam || 'cam-1')}
        onAcknowledge={(id) => handleUpdateAlertStatus(id, 'ACKNOWLEDGED')}
      />

      <main className="dashboard-body" role="main">
        <div ref={cameraHeroRef}>
          <SurveillanceViewport
            activeCamId={activeCamId}
            onSelectCam={setActiveCamId}
            cameraServerUrl={gatewayConfig.cameraServerUrl}
            voiceServerUrl={gatewayConfig.voiceServerUrl}
            onVoiceAlert={handleVoiceAlert}
            showToast={showToast}
          />
        </div>

        <div className="bottom-command-grid">
          <AlertLog
            alerts={alerts}
            onOpenCreate={() => setIsCreateOpen(true)}
            onPurgeAll={handlePurgeAll}
            onAcknowledgeAll={handleAcknowledgeAll}
            onUpdateStatus={handleUpdateAlertStatus}
            onLocateCam={handleLocateCam}
            showToast={showToast}
          />

          <aside
            className="tactical-panel dispatch-telemetry-panel"
            aria-label="Geospatial radar and response dispatch"
          >
            <IncidentMap alerts={alerts} />

            {/* Rapid Dispatch Units Status Matrix */}
            <div className="dispatch-module-box">
              <div className="module-header">
                <h3 className="module-title">TACTICAL RESPONSE MATRIX</h3>
                <span className="units-available font-mono text-green">3/4 READY</span>
              </div>

              <div className="dispatch-unit-list" id="dispatch-units-list">
                <div className="unit-card unit-enroute">
                  <div className="unit-icon-badge">🚓</div>
                  <div className="unit-info">
                    <div className="unit-name-row">
                      <span className="unit-name font-bold">RAPID SQUAD ALPHA</span>
                      <span className="unit-status-tag status-enroute">EN ROUTE</span>
                    </div>
                    <div className="unit-meta font-mono">ASSIGNED: SECTOR 4B • ETA: 01m 45s</div>
                  </div>
                  <button
                    type="button"
                    className="unit-action-btn"
                    title="Contact Unit Alpha"
                    onClick={() => showToast('Radio ping sent to Rapid Squad Alpha')}
                  >
                    RADIO
                  </button>
                </div>

                <div className="unit-card unit-onscene">
                  <div className="unit-icon-badge">🚑</div>
                  <div className="unit-info">
                    <div className="unit-name-row">
                      <span className="unit-name font-bold">MEDIC TEAM 02</span>
                      <span className="unit-status-tag status-onscene">ON SCENE</span>
                    </div>
                    <div className="unit-meta font-mono">
                      LOCATION: CHEMICAL DEPOT • TRIAGE ACTIVE
                    </div>
                  </div>
                  <button
                    type="button"
                    className="unit-action-btn"
                    title="Contact Medic Team"
                    onClick={() => showToast('Radio ping sent to Medic Team 02')}
                  >
                    RADIO
                  </button>
                </div>

                <div className="unit-card unit-standby">
                  <div className="unit-icon-badge">🛸</div>
                  <div className="unit-info">
                    <div className="unit-name-row">
                      <span className="unit-name font-bold">RECON DRONE 01</span>
                      <span className="unit-status-tag status-standby">AIRBORNE</span>
                    </div>
                    <div className="unit-meta font-mono">
                      ORBIT: SECTOR 7 HELIPAD • BATTERY: 88%
                    </div>
                  </div>
                  <button
                    type="button"
                    className="unit-action-btn"
                    title="Reroute Drone"
                    onClick={() => {
                      handleLocateCam('cam-4');
                      showToast('Recon Drone 01 telemetry focused');
                    }}
                  >
                    ROUTE
                  </button>
                </div>
              </div>
            </div>

            {/* System Health & Mesh Telemetry */}
            <div className="system-mesh-box">
              <div className="module-header">
                <h3 className="module-title">SYSTEM TELEMETRY &amp; HARDWARE</h3>
                <span className="text-cyan font-mono">ALL SYSTEMS GO</span>
              </div>
              <div className="mesh-telemetry-grid font-mono">
                <div className="telemetry-cell">
                  <span className="cell-label">SOS SENSORS</span>
                  <span className="cell-value text-green">48 / 48 ACTIVE</span>
                </div>
                <div className="telemetry-cell">
                  <span className="cell-label">SATELLITE LINK</span>
                  <span className="cell-value text-green">14ms [SECURE]</span>
                </div>
                <div className="telemetry-cell">
                  <span className="cell-label">BACKUP POWER</span>
                  <span className="cell-value text-amber">98.2% [SOLAR/AUX]</span>
                </div>
                <div className="telemetry-cell">
                  <span className="cell-label">SIREN STATIONS</span>
                  <span className="cell-value text-green">8/8 ONLINE</span>
                </div>
              </div>
            </div>
          </aside>
        </div>
      </main>

      <CreateSosModal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        onCreateAlert={handleCreateAlert}
        showToast={showToast}
      />

      <AuthModal
        isOpen={isAuthOpen}
        onClose={() => setIsAuthOpen(false)}
        onLoginSuccess={() => setIsAuthenticated(true)}
        showToast={showToast}
      />

      {/* Toast Notifications */}
      <div id="toast-container" className="tactical-toast-shelf" aria-live="assertive">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`tactical-toast ${t.isCritical ? 'toast-critical' : ''}`}
          >
            <span className="toast-icon">{t.isCritical ? '🚨' : '⚡'}</span>
            <span className="toast-text font-mono">{t.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
