'use client';

import { useMemo, useState } from 'react';
import {
  DEFAULT_LAT,
  DEFAULT_LON,
  getExactTimeString,
  getRelativeTimeString,
} from '../lib/alerts';
import { audioSynth } from '../lib/audio';

const THREAT_CHIPS = [
  { key: 'ALL', label: 'ALL', className: '' },
  { key: 'CRITICAL', label: 'CRITICAL', className: 'chip-critical' },
  { key: 'HIGH', label: 'HIGH', className: 'chip-high' },
  { key: 'MODERATE', label: 'MODERATE', className: 'chip-moderate' },
  { key: 'LOW', label: 'LOW', className: 'chip-low' },
];

const STATUS_TABS = [
  { key: 'all', label: 'ALL' },
  { key: 'active', label: 'ACTIVE' },
  { key: 'acknowledged', label: "ACK'D" },
  { key: 'resolved', label: 'RESOLVED' },
];

export default function AlertLog({
  alerts,
  onOpenCreate,
  onPurgeAll,
  onAcknowledgeAll,
  onUpdateStatus,
  onLocateCam,
  showToast,
}) {
  const [threatFilter, setThreatFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedAlert, setSelectedAlert] = useState(null);
  const [isPurging, setIsPurging] = useState(false);
  const [isAckingAll, setIsAckingAll] = useState(false);
  const [isUpdatingDossier, setIsUpdatingDossier] = useState(false);

  const counts = useMemo(() => {
    let crit = 0;
    let high = 0;
    let mod = 0;
    let low = 0;
    alerts.forEach((a) => {
      if ((a.status || '').toLowerCase() !== 'resolved') {
        const t = (a.threat_level || a.threatLevel || '').toUpperCase();
        if (t === 'CRITICAL') crit++;
        else if (t === 'HIGH') high++;
        else if (t === 'MODERATE' || t === 'MEDIUM') mod++;
        else if (t === 'LOW') low++;
      }
    });
    return { crit, high, mod, low };
  }, [alerts]);

  const filteredAlerts = useMemo(() => {
    return alerts.filter((item) => {
      const itemThreat = (item.threat_level || item.threatLevel || '').toUpperCase();
      if (threatFilter !== 'ALL') {
        if (threatFilter === 'MODERATE') {
          if (itemThreat !== 'MEDIUM' && itemThreat !== 'MODERATE') return false;
        } else if (itemThreat !== threatFilter) {
          return false;
        }
      }

      const itemStatus = (item.status || '').toLowerCase();
      if (statusFilter !== 'all' && itemStatus !== statusFilter) {
        return false;
      }

      if (searchQuery.trim() !== '') {
        const q = searchQuery.toLowerCase();
        const hay = [
          String(item.id || ''),
          item.title || item.incidentType || '',
          item.location_name || item.location || '',
          item.detection_source || item.source || '',
          item.sector || '',
          item.description || '',
          itemThreat,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [alerts, threatFilter, statusFilter, searchQuery]);

  const handleExportLog = () => {
    const dataStr =
      'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(alerts, null, 2));
    const dlAnchor = document.createElement('a');
    dlAnchor.setAttribute('href', dataStr);
    dlAnchor.setAttribute('download', `AEGIS_SOS_INCIDENT_LOG_${Date.now()}.json`);
    dlAnchor.click();
    showToast('Exported Emergency SOS log dossier to JSON');
  };

  const handlePurgeClick = async () => {
    if (
      !window.confirm(
        'Are you sure you want to purge all alert logs? This action cannot be undone.'
      )
    ) {
      return;
    }
    setIsPurging(true);
    try {
      await onPurgeAll();
    } finally {
      setIsPurging(false);
    }
  };

  const handleAckAllClick = async () => {
    setIsAckingAll(true);
    try {
      await onAcknowledgeAll();
    } finally {
      setIsAckingAll(false);
    }
  };

  const handleDossierStatus = async (alertId, targetStatus) => {
    setIsUpdatingDossier(true);
    try {
      const ok = await onUpdateStatus(alertId, targetStatus);
      if (ok) setSelectedAlert(null);
    } finally {
      setIsUpdatingDossier(false);
    }
  };

  const rawSnapshot =
    selectedAlert &&
    (selectedAlert.snapshot_b64 || selectedAlert.raw_detection_data?.snapshot_b64 || null);
  const snapshotSrc =
    rawSnapshot && typeof rawSnapshot === 'string' && rawSnapshot.trim().length > 50
      ? rawSnapshot.startsWith('data:')
        ? rawSnapshot
        : `data:image/jpeg;base64,${rawSnapshot.trim()}`
      : null;

  return (
    <section className="tactical-panel alert-log-panel" aria-labelledby="alert-log-heading">
      {/* Header & Threat Summary */}
      <div className="panel-header alert-panel-header">
        <div className="alert-header-title-block">
          <div className="alert-icon-ring" aria-hidden="true">
            <span className="alert-bell-pulse" />
            <svg
              viewBox="0 0 24 24"
              width="18"
              height="18"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
              <path d="M13.73 21a2 2 0 0 1-3.46 0" />
            </svg>
          </div>
          <div>
            <h2 id="alert-log-heading" className="panel-title">
              EMERGENCY ALERT LOG
            </h2>
            <div className="panel-subtitle">
              REAL-TIME THREAT TELEMETRY &amp; INCIDENT DISPATCH QUEUE
            </div>
          </div>
        </div>

        <div className="threat-counts-summary" aria-label="Threat level summary">
          <div className="threat-stat-pill threat-crit" title="Critical Threats">
            <span className="stat-dot dot-critical" />
            <span className="stat-count font-mono" id="count-critical">
              {counts.crit}
            </span>
            <span className="stat-name">CRITICAL</span>
          </div>
          <div className="threat-stat-pill threat-high" title="High Threats">
            <span className="stat-dot dot-high" />
            <span className="stat-count font-mono" id="count-high">
              {counts.high}
            </span>
            <span className="stat-name">HIGH</span>
          </div>
          <div className="threat-stat-pill threat-mod" title="Moderate Threats">
            <span className="stat-dot dot-moderate" />
            <span className="stat-count font-mono" id="count-moderate">
              {counts.mod}
            </span>
            <span className="stat-name">MOD</span>
          </div>
          <div className="threat-stat-pill threat-low" title="Low Threat Advisories">
            <span className="stat-dot dot-low" />
            <span className="stat-count font-mono" id="count-low">
              {counts.low}
            </span>
            <span className="stat-name">LOW</span>
          </div>
        </div>

        <div className="alert-header-actions flex items-center gap-2">
          <button
            id="btn-open-create-alert"
            type="button"
            className="tactical-btn btn-secondary-accent"
            title="Manually dispatch or register new emergency alert"
            onClick={() => {
              audioSynth.playBeep(640, 'sine', 0.05, 0.08);
              onOpenCreate();
            }}
          >
            <span>+ NEW SOS DISPATCH</span>
          </button>
          <button
            id="btn-purge-alerts"
            type="button"
            className="tactical-btn btn-critical-solid"
            title="Purge all alert records and reset data"
            disabled={isPurging}
            onClick={handlePurgeClick}
          >
            <span>{isPurging ? 'PURGING...' : 'PURGE LOGS'}</span>
          </button>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="alert-filter-toolbar">
        <div className="filter-threat-chips" role="group" aria-label="Filter alerts by threat level">
          <span className="filter-group-label">THREAT FILTER:</span>
          {THREAT_CHIPS.map((chip) => {
            const active = threatFilter === chip.key;
            return (
              <button
                key={chip.key}
                type="button"
                className={`threat-chip ${chip.className} ${active ? 'active' : ''}`}
                onClick={() => {
                  setThreatFilter(chip.key);
                  audioSynth.playBeep(700, 'sine', 0.04, 0.08);
                }}
              >
                {chip.key !== 'ALL' && <span className="chip-dot" />}
                <span>
                  {chip.key === 'ALL' ? `ALL (${alerts.length})` : chip.label}
                </span>
              </button>
            );
          })}
        </div>

        <div className="filter-search-group">
          <div className="search-input-wrapper">
            <svg
              className="search-icon"
              viewBox="0 0 24 24"
              width="14"
              height="14"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input
              type="text"
              id="alert-search-input"
              placeholder="Search by location, threat, ID or keyword..."
              aria-label="Search emergency alerts"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchQuery.length > 0 && (
              <button
                id="btn-clear-search"
                type="button"
                className="clear-search-btn"
                title="Clear search"
                aria-label="Clear search"
                onClick={() => setSearchQuery('')}
              >
                ✕
              </button>
            )}
          </div>

          <div className="status-tab-selector" role="group" aria-label="Filter by incident status">
            {STATUS_TABS.map((tab) => (
              <button
                key={tab.key}
                type="button"
                className={`status-tab-btn ${statusFilter === tab.key ? 'active' : ''}`}
                onClick={() => {
                  setStatusFilter(tab.key);
                  audioSynth.playBeep(700, 'sine', 0.04, 0.08);
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Alert Feed */}
      <div
        className="alert-cards-container"
        id="alert-list-container"
        role="feed"
        aria-label="Emergency alerts feed"
      >
        {alerts.length === 0 ? (
          <div className="alert-empty-state">
            <div className="empty-icon">🛡️</div>
            <div className="font-bold">NO ALERTS IN SYSTEM</div>
            <p className="font-mono text-secondary">
              All monitored sectors operating within expected parameters.
            </p>
          </div>
        ) : filteredAlerts.length === 0 ? (
          <div className="alert-empty-state">
            <div className="empty-icon">🛡️</div>
            <div className="font-bold">NO MATCHING ALERTS RECORDED</div>
            <p className="font-mono text-secondary">
              No alerts match the current filter criteria.
            </p>
          </div>
        ) : (
          filteredAlerts.map((alert) => {
            const rawThreat = (alert.threat_level || alert.threatLevel || 'HIGH').toUpperCase();
            let threatClass = 'low';
            if (rawThreat === 'CRITICAL') threatClass = 'critical';
            else if (rawThreat === 'HIGH') threatClass = 'high';
            else if (rawThreat === 'MEDIUM' || rawThreat === 'MODERATE') threatClass = 'moderate';

            const status = (alert.status || 'ACTIVE').toLowerCase();
            let statusTagClass = 'status-tag-active';
            let statusText = status.toUpperCase();
            if (status === 'acknowledged') {
              statusTagClass = 'status-tag-acknowledged';
              statusText = 'ACKNOWLEDGED';
            } else if (status === 'resolved') {
              statusTagClass = 'status-tag-resolved';
              statusText = 'RESOLVED';
            }

            const title = alert.title || alert.incidentType || 'Emergency Incident Alert';
            const sourceLabel =
              alert.detection_source || alert.source || alert.location_name || 'AI SENSOR';
            const formattedTime = getExactTimeString(
              alert.timestamp || alert.created_at || alert.time
            );

            return (
              <article
                key={alert.id}
                className={`alert-row alert-card threat-${threatClass} status-${status}`}
                id={`alert-card-${alert.id}`}
                tabIndex={0}
                onClick={() => {
                  audioSynth.playBeep(720, 'sine', 0.05, 0.08);
                  setSelectedAlert(alert);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedAlert(alert);
                  }
                }}
              >
                <div className="alert-col-threat">
                  <span className={`threat-level-badge badge-threat-${threatClass}`}>
                    {rawThreat}
                  </span>
                </div>
                <div className="alert-col-info">
                  <span className="alert-title">{title}</span>
                  <span className="alert-source-sep" aria-hidden="true">
                    •
                  </span>
                  <span className="alert-source font-mono">{sourceLabel}</span>
                </div>
                <div className="alert-col-time font-mono">
                  <span className="time-exact">{formattedTime}</span>
                </div>
                <div className="alert-col-status">
                  <span className={`incident-status-tag ${statusTagClass}`}>{statusText}</span>
                </div>
              </article>
            );
          })
        )}
      </div>

      {/* Footer */}
      <div className="alert-log-footer">
        <div className="footer-status-text font-mono">
          SHOWING <span id="visible-alert-count">{filteredAlerts.length}</span> OF{' '}
          <span id="total-pool-count">{alerts.length}</span> ALERTS • AUTO-REFRESH: 2.5 SEC
        </div>
        <div className="footer-actions">
          <button
            id="btn-ack-all"
            type="button"
            className="tactical-btn btn-ghost-sm"
            disabled={isAckingAll}
            onClick={handleAckAllClick}
          >
            {isAckingAll ? 'UPDATING...' : 'ACKNOWLEDGE ALL'}
          </button>
          <button
            id="btn-export-log"
            type="button"
            className="tactical-btn btn-ghost-sm"
            onClick={handleExportLog}
          >
            EXPORT LOG
          </button>
        </div>
      </div>

      {/* Incident Dossier Modal */}
      {selectedAlert && (
        <div
          className="tactical-modal-backdrop"
          id="modal-alert-details"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-detail-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedAlert(null);
          }}
        >
          <div className="tactical-modal-panel modal-lg">
            <div className="modal-header">
              <div className="modal-title-wrap">
                <span
                  className={`detail-threat-pill badge-threat-${
                    (selectedAlert.threat_level || selectedAlert.threatLevel || 'high').toLowerCase() ===
                    'medium'
                      ? 'moderate'
                      : (selectedAlert.threat_level || selectedAlert.threatLevel || 'high').toLowerCase()
                  }`}
                  id="detail-threat-badge"
                >
                  {(selectedAlert.threat_level || selectedAlert.threatLevel || 'HIGH').toUpperCase()}
                </span>
                <h3 id="modal-detail-title" className="modal-title">
                  INCIDENT TELEMETRY DOSSIER
                </h3>
              </div>
              <button
                id="btn-close-detail-modal"
                type="button"
                className="modal-close-btn"
                aria-label="Close modal"
                onClick={() => setSelectedAlert(null)}
              >
                ✕
              </button>
            </div>

            <div className="modal-body-detail">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="bg-black/40 p-3 rounded-md border border-[#1B2C4B]">
                  <div className="text-[0.68rem] text-[#64748b] font-bold">INCIDENT IDENTIFIER</div>
                  <div className="text-lg font-bold text-white font-mono">
                    #{selectedAlert.id}
                  </div>
                  <div className="text-xs text-[#1DA1F2] mt-1">
                    {selectedAlert.title || selectedAlert.incidentType}
                  </div>
                </div>
                <div className="bg-black/40 p-3 rounded-md border border-[#1B2C4B]">
                  <div className="text-[0.68rem] text-[#64748b] font-bold">
                    TIMESTAMP &amp; DURATION
                  </div>
                  <div className="text-sm font-semibold text-white font-mono">
                    {getExactTimeString(
                      selectedAlert.timestamp || selectedAlert.created_at || selectedAlert.time
                    )}
                  </div>
                  <div className="text-xs text-[#94a3b8] mt-1">
                    Elapsed:{' '}
                    {getRelativeTimeString(
                      selectedAlert.timestamp || selectedAlert.created_at || selectedAlert.time
                    )}
                  </div>
                </div>
              </div>

              <div className="bg-black/35 p-3 rounded-md border border-[#1B2C4B]">
                <div className="text-[0.68rem] text-[#64748b] font-bold mb-1">
                  LOCATION &amp; GEODETIC COORDINATES
                </div>
                <div className="text-white text-sm font-semibold">
                  📍 {selectedAlert.location_name || selectedAlert.location}
                </div>
                <div className="font-mono text-cyan text-xs mt-0.5">
                  GPS: LAT {selectedAlert.latitude ?? DEFAULT_LAT}, LON{' '}
                  {selectedAlert.longitude ?? DEFAULT_LON} [
                  {selectedAlert.detection_source || selectedAlert.source || 'AI SENSOR'}]
                </div>
              </div>

              <div className="bg-black/40 p-3.5 rounded-lg border border-[#1B2C4B]">
                <div className="text-[0.7rem] text-[#64748b] font-bold mb-2.5 flex justify-between items-center tracking-wider">
                  <span>PRIMARY OPTICAL SNAPSHOT // INCIDENT VISUAL TELEMETRY</span>
                  {snapshotSrc && (
                    <span className="text-[#ff3366] text-[0.68rem] font-bold font-mono">
                      LIVE AI OPTICAL CAPTURE
                    </span>
                  )}
                </div>

                {snapshotSrc ? (
                  <div className="w-full rounded-md overflow-hidden bg-[#050811] border border-red-500/45 text-center">
                    <img
                      src={snapshotSrc}
                      alt="Live Optical Incident Snapshot"
                      className="w-full max-h-[440px] min-h-[220px] object-contain block mx-auto bg-[#070a10]"
                    />
                  </div>
                ) : (
                  <div className="p-7 text-center bg-red-500/5 border border-dashed border-red-500/25 rounded-md">
                    <div className="text-2xl mb-1.5">📷</div>
                    <div className="text-xs font-bold text-white font-tactical tracking-wider">
                      NO OPTICAL SNAPSHOT AVAILABLE
                    </div>
                    <div className="text-xs text-[#64748b] mt-1 font-mono">
                      Hardware camera feed was offline, disengaged, or occupied during distress
                      detection.
                    </div>
                  </div>
                )}
              </div>

              <div className="bg-black/30 p-3 rounded-md border border-[#1B2C4B]">
                <div className="text-[0.68rem] text-[#64748b] font-bold mb-1">
                  INCIDENT LOG DETAILS
                </div>
                <p className="text-xs leading-relaxed text-[#f8fafc] m-0">
                  {selectedAlert.description || 'Emergency telemetry alert registered.'}
                </p>
              </div>

              <div className="bg-black/30 p-3 rounded-md border border-[#1B2C4B] flex justify-between items-center">
                <div>
                  <div className="text-[0.68rem] text-[#64748b] font-bold">
                    ASSIGNED RESPONDER MATRIX
                  </div>
                  <div className="text-sm font-bold text-white">
                    {selectedAlert.assignedUnit || 'Rapid Squad Alpha'}
                  </div>
                </div>
                <button
                  type="button"
                  className="tactical-btn btn-secondary-accent"
                  onClick={() =>
                    showToast('Dispatch radio transmission active on emergency channel 4')
                  }
                >
                  DISPATCH RADIO
                </button>
              </div>
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="tactical-btn btn-ghost"
                onClick={() => setSelectedAlert(null)}
              >
                CLOSE DOSSIER
              </button>
              <button
                type="button"
                className="tactical-btn btn-secondary-accent"
                onClick={() => {
                  const cam = selectedAlert.linkedCam || 'cam-1';
                  setSelectedAlert(null);
                  onLocateCam(cam);
                }}
              >
                LOCATE ON OPTICS
              </button>
              {selectedAlert.status === 'active' && (
                <button
                  type="button"
                  className="tactical-btn btn-critical-solid"
                  disabled={isUpdatingDossier}
                  onClick={() => handleDossierStatus(selectedAlert.id, 'ACKNOWLEDGED')}
                >
                  {isUpdatingDossier ? 'UPDATING...' : 'ACKNOWLEDGE THREAT'}
                </button>
              )}
              {selectedAlert.status !== 'resolved' && (
                <button
                  type="button"
                  className="tactical-btn btn-secondary-accent"
                  disabled={isUpdatingDossier}
                  onClick={() => handleDossierStatus(selectedAlert.id, 'RESOLVED')}
                >
                  MARK RESOLVED
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
