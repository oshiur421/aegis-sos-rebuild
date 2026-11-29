'use client';

import { useEffect, useRef, useState } from 'react';
import { parseUtcDate } from '../lib/alerts';
import { audioSynth } from '../lib/audio';

export default function EmergencyBanner({
  activeCriticalAlert,
  onInterceptFeed,
  onAcknowledge,
}) {
  const [elapsed, setElapsed] = useState('00:00:00');
  const lastAlertedIdRef = useRef(null);

  useEffect(() => {
    if (!activeCriticalAlert) {
      lastAlertedIdRef.current = null;
      return;
    }

    if (String(lastAlertedIdRef.current) !== String(activeCriticalAlert.id)) {
      lastAlertedIdRef.current = activeCriticalAlert.id;
      audioSynth.playEmergencyAlarm();
    }

    const updateTimer = () => {
      const dt = parseUtcDate(
        activeCriticalAlert.time ||
          activeCriticalAlert.timestamp ||
          activeCriticalAlert.created_at
      );
      if (!dt) {
        setElapsed('00:00:00');
        return;
      }
      const elSec = Math.max(0, Math.floor((Date.now() - dt.getTime()) / 1000));
      const m = String(Math.floor(elSec / 60)).padStart(2, '0');
      const s = String(elSec % 60).padStart(2, '0');
      setElapsed(`00:${m}:${s}`);
    };

    updateTimer();
    const timerId = setInterval(updateTimer, 250);
    return () => clearInterval(timerId);
  }, [activeCriticalAlert]);

  const isActive = Boolean(activeCriticalAlert);
  const message = isActive
    ? `ACTIVE EMERGENCY SOS: ${(activeCriticalAlert.incidentType || activeCriticalAlert.title || 'CRITICAL INCIDENT').toUpperCase()} IN ${(activeCriticalAlert.sector || 'SECTOR 4B').toUpperCase()}`
    : 'ACTIVE DURESS BEACON DETECTED IN SECTOR 4B. TACTICAL FIRST RESPONDERS DISPATCHED.';

  return (
    <aside
      className={`emergency-banner ${isActive ? 'active' : ''}`}
      id="emergency-banner"
      role="alert"
      aria-hidden={!isActive}
    >
      <div className="banner-content">
        <span className="banner-icon">⚠️</span>
        <strong className="banner-title">CRITICAL SOS BROADCAST:</strong>
        <span className="banner-msg" id="banner-message">
          {message}
        </span>
        <span className="banner-timer font-mono" id="banner-incident-time">
          {elapsed}
        </span>
      </div>
      <div className="banner-actions">
        <button
          id="btn-banner-view"
          type="button"
          className="banner-action-btn"
          onClick={() => activeCriticalAlert && onInterceptFeed(activeCriticalAlert)}
        >
          INTERCEPT FEED
        </button>
        <button
          id="btn-banner-ack"
          type="button"
          className="banner-action-btn btn-ack"
          onClick={() => activeCriticalAlert && onAcknowledge(activeCriticalAlert.id)}
        >
          ACKNOWLEDGE
        </button>
      </div>
    </aside>
  );
}
