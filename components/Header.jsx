'use client';

import { useEffect, useState } from 'react';
import { audioSynth } from '../lib/audio';

export default function Header({
  isOnline,
  isAuthenticated,
  onOpenAuth,
  onLogout,
  showToast,
}) {
  const [isLightMode, setIsLightMode] = useState(false);
  const [isAudioOn, setIsAudioOn] = useState(true);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem('sos_system_theme');
      if (saved === 'light') {
        document.body.classList.add('light-mode');
        setIsLightMode(true);
      }
    } catch (_) {
      // Ignore storage access errors
    }
  }, []);

  const handleThemeToggle = () => {
    const nextLight = document.body.classList.toggle('light-mode');
    setIsLightMode(nextLight);
    try {
      window.localStorage.setItem('sos_system_theme', nextLight ? 'light' : 'dark');
    } catch (_) {
      // Ignore storage access errors
    }
    showToast(nextLight ? 'Switched to Light Mode' : 'Switched to Dark Mode');
  };

  const handleAudioToggle = () => {
    const unmuted = audioSynth.toggleMute();
    setIsAudioOn(unmuted);
    if (unmuted) {
      audioSynth.playBeep(980, 'sine', 0.1, 0.15);
      showToast('Tactical audio alerts enabled');
    } else {
      showToast('Tactical audio muted');
    }
  };

  return (
    <header className="tactical-header" role="banner">
      <div className="header-left">
        <h2 className="cyber-title" data-text="SOS SYSTEM">
          SOS SYSTEM
        </h2>
      </div>

      <div className="header-right header-controls">
        <button
          id="btn-theme-toggle"
          type="button"
          className="tactical-btn btn-ghost"
          title="Toggle Dark/Light Mode"
          aria-label="Toggle dark/light mode"
          onClick={handleThemeToggle}
        >
          <svg
            className="btn-icon"
            id="theme-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            {isLightMode ? (
              <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
            ) : (
              <>
                <circle cx="12" cy="12" r="5" />
                <path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
              </>
            )}
          </svg>
          <span id="theme-status-text">{isLightMode ? 'DARK MODE' : 'LIGHT MODE'}</span>
        </button>

        <button
          id="btn-audio-toggle"
          type="button"
          className={`tactical-btn btn-ghost ${isAudioOn ? 'btn-secondary-accent' : ''}`}
          title="Toggle Emergency Audio Feedback"
          aria-label="Audio alerts sound toggle"
          onClick={handleAudioToggle}
        >
          <svg
            className="btn-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path d="M11 5L6 9H2v6h4l5 4V5z M15.54 8.46a5 5 0 0 1 0 7.07 M19.07 4.93a10 10 0 0 1 0 14.14" />
          </svg>
          <span id="audio-status-text">{isAudioOn ? 'AUDIO ON' : 'AUDIO MUTED'}</span>
        </button>

        <button
          id="btn-auth-toggle"
          type="button"
          className={`tactical-btn ${isAuthenticated ? 'btn-secondary-accent' : 'btn-ghost'}`}
          title={isAuthenticated ? 'Sign out operator session' : 'Sign in for alert triage & purge'}
          onClick={isAuthenticated ? onLogout : onOpenAuth}
        >
          <span>{isAuthenticated ? 'OPERATOR: ON // LOGOUT' : 'OPERATOR LOGIN'}</span>
        </button>

        <div
          className={`header-status-indicator ${isOnline ? 'status-online' : 'status-offline'}`}
          id="header-status-indicator"
          role="status"
          aria-live="polite"
        >
          <span className="status-dot" id="status-dot" aria-hidden="true" />
          <span className="status-label" id="status-label">
            {isOnline ? 'SYSTEM: ACTIVE' : 'SYSTEM: OFFLINE'}
          </span>
        </div>
      </div>
    </header>
  );
}
