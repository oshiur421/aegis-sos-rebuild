'use client';

import { useState } from 'react';

export default function AuthModal({ isOpen, onClose, onLoginSuccess, showToast }) {
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setIsSubmitting(true);

    try {
      const res = await fetch('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.detail || `Authentication failed (HTTP ${res.status})`);
        return;
      }

      setPassword('');
      onLoginSuccess();
      onClose();
      showToast('⚡ Operator session authenticated');
    } catch (err) {
      setErrorMsg(`Network error: ${err.message}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="tactical-modal-backdrop"
      id="modal-auth"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-auth-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="tactical-modal-panel max-w-md">
        <div className="modal-header">
          <div className="modal-title-wrap">
            <span className="modal-beacon" />
            <h3 id="modal-auth-title" className="modal-title">
              OPERATOR AUTHENTICATION
            </h3>
          </div>
          <button
            type="button"
            className="modal-close-btn"
            aria-label="Close modal"
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        <form className="tactical-form" onSubmit={handleSubmit}>
          <p className="text-xs text-[#94a3b8] font-mono">
            Sign in with your operator password to acknowledge, resolve, or purge emergency alerts.
          </p>

          <div className="form-group">
            <label htmlFor="input-operator-password">OPERATOR PASSWORD *</label>
            <input
              id="input-operator-password"
              type="password"
              className="tactical-input"
              placeholder="Enter operator password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoFocus
              required
            />
          </div>

          {errorMsg && (
            <div className="text-xs font-mono text-[#FF3B30] bg-red-500/10 border border-red-500/40 rounded px-3 py-2">
              {errorMsg}
            </div>
          )}

          <div className="modal-footer">
            <button type="button" className="tactical-btn btn-ghost" onClick={onClose}>
              CANCEL
            </button>
            <button
              type="submit"
              className="tactical-btn btn-secondary-accent"
              disabled={isSubmitting}
            >
              {isSubmitting ? 'VERIFYING...' : 'AUTHENTICATE'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
