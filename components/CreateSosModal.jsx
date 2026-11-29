'use client';

import { useState } from 'react';
import { DEFAULT_LAT, DEFAULT_LON, buildAlertPayload } from '../lib/alerts';

export default function CreateSosModal({ isOpen, onClose, onCreateAlert, showToast }) {
  const [threatLevel, setThreatLevel] = useState('CRITICAL');
  const [incidentType, setIncidentType] = useState('Duress Beacon Triggered');
  const [locationName, setLocationName] = useState('');
  const [sectorCode, setSectorCode] = useState('Sector 4B');
  const [details, setDetails] = useState('');
  const [assignedCam, setAssignedCam] = useState('CAM-01');
  const [autoDispatch, setAutoDispatch] = useState('ALPHA');
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();

    let assignedUnit = 'Unassigned';
    if (autoDispatch === 'ALPHA') assignedUnit = 'Rapid Squad Alpha (Dispatched)';
    else if (autoDispatch === 'MEDIC') assignedUnit = 'Medic Team 02 (En Route)';
    else if (autoDispatch === 'DRONE') assignedUnit = 'Recon Drone 01 (Airborne)';

    const payload = buildAlertPayload({
      title: incidentType,
      threatLevel,
      location: locationName,
      sector: sectorCode,
      latitude: DEFAULT_LAT,
      longitude: DEFAULT_LON,
      description: details || 'Operator registered emergency incident.',
      detection_source: assignedCam ? assignedCam.toUpperCase() : 'MANUAL_DISPATCH',
      raw_detection_data: {
        autoDispatch,
        assignedUnit,
        sector: sectorCode,
        telemetry: {
          hr: threatLevel === 'CRITICAL' ? '148 BPM' : '78 BPM',
          o2: '98%',
          signal: '-60 dBm',
          battery: '99%',
        },
      },
    });

    setIsSubmitting(true);
    try {
      await onCreateAlert(payload, threatLevel);
      setLocationName('');
      setDetails('');
      setSectorCode('Sector 4B');
      onClose();
    } catch (err) {
      showToast(`❌ Failed to register alert: ${err.message}`, true);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="tactical-modal-backdrop"
      id="modal-create-alert"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-create-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="tactical-modal-panel">
        <div className="modal-header">
          <div className="modal-title-wrap">
            <span className="modal-beacon" />
            <h3 id="modal-create-title" className="modal-title">
              DISPATCH NEW EMERGENCY SOS
            </h3>
          </div>
          <button
            id="btn-close-modal"
            type="button"
            className="modal-close-btn"
            aria-label="Close modal"
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        <form id="form-create-alert" className="tactical-form" onSubmit={handleSubmit}>
          <div className="form-row">
            <div className="form-group flex-1">
              <label htmlFor="input-threat-level">THREAT SEVERITY LEVEL *</label>
              <select
                id="input-threat-level"
                className="tactical-select"
                value={threatLevel}
                onChange={(e) => setThreatLevel(e.target.value)}
                required
              >
                <option value="CRITICAL">CRITICAL // LEVEL 1 (Immediate Life Threat)</option>
                <option value="HIGH">HIGH // LEVEL 2 (Active Security Breach / Hazard)</option>
                <option value="MODERATE">MODERATE // LEVEL 3 (Sensor Trip / Guarded)</option>
                <option value="LOW">LOW // LEVEL 4 (Maintenance / Advisory)</option>
              </select>
            </div>
            <div className="form-group flex-1">
              <label htmlFor="input-incident-type">INCIDENT CLASSIFICATION *</label>
              <select
                id="input-incident-type"
                className="tactical-select"
                value={incidentType}
                onChange={(e) => setIncidentType(e.target.value)}
                required
              >
                <option value="Duress Beacon Triggered">Duress Beacon Triggered</option>
                <option value="Perimeter Breach Detected">Perimeter Breach Detected</option>
                <option value="Toxic Chemical / Gas Vapor Leak">
                  Toxic Chemical / Gas Vapor Leak
                </option>
                <option value="Medical Emergency / Triage">Medical Emergency / Triage</option>
                <option value="Fire / Structural Anomaly">Fire / Structural Anomaly</option>
                <option value="Unauthorized Vehicle Incursion">
                  Unauthorized Vehicle Incursion
                </option>
              </select>
            </div>
          </div>

          <div className="form-row">
            <div className="form-group flex-1">
              <label htmlFor="input-location-name">LOCATION / ZONE NAME *</label>
              <input
                type="text"
                id="input-location-name"
                className="tactical-input"
                placeholder="e.g. Daffodil Smart City - Sector 4B"
                value={locationName}
                onChange={(e) => setLocationName(e.target.value)}
                required
              />
            </div>
            <div className="form-group flex-1">
              <label htmlFor="input-sector-code">SECTOR ID *</label>
              <input
                type="text"
                id="input-sector-code"
                className="tactical-input"
                placeholder="e.g. Sector 4B"
                value={sectorCode}
                onChange={(e) => setSectorCode(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="form-group">
            <label htmlFor="input-details">INCIDENT DETAILS &amp; SENSOR READINGS</label>
            <textarea
              id="input-details"
              className="tactical-textarea"
              rows={3}
              placeholder="Provide telemetry notes, operator badges involved, victim status, or immediate response instructions..."
              value={details}
              onChange={(e) => setDetails(e.target.value)}
            />
          </div>

          <div className="form-row">
            <div className="form-group flex-1">
              <label htmlFor="input-assigned-camera">LINKED SURVEILLANCE CAM</label>
              <select
                id="input-assigned-camera"
                className="tactical-select"
                value={assignedCam}
                onChange={(e) => setAssignedCam(e.target.value)}
              >
                <option value="CAM-01">CAM-01 (West Perimeter Gate)</option>
                <option value="CAM-02">CAM-02 (Chemical Storage Depot)</option>
                <option value="CAM-03">CAM-03 (Command Helipad)</option>
                <option value="DRONE-01">DRONE-01 (Aerial Overwatch)</option>
              </select>
            </div>
            <div className="form-group flex-1">
              <label htmlFor="input-auto-dispatch">AUTO-DISPATCH TACTICAL UNIT</label>
              <select
                id="input-auto-dispatch"
                className="tactical-select"
                value={autoDispatch}
                onChange={(e) => setAutoDispatch(e.target.value)}
              >
                <option value="ALPHA">Dispatch Rapid Squad Alpha</option>
                <option value="MEDIC">Dispatch Medic Team 02</option>
                <option value="DRONE">Deploy Recon Drone 01</option>
                <option value="NONE">Log Only (No Auto-Dispatch)</option>
              </select>
            </div>
          </div>

          <div className="modal-footer">
            <button
              type="button"
              id="btn-cancel-modal"
              className="tactical-btn btn-ghost"
              onClick={onClose}
            >
              CANCEL
            </button>
            <button
              type="submit"
              className="tactical-btn btn-critical-solid"
              disabled={isSubmitting}
            >
              {isSubmitting ? 'TRANSMITTING TO BACKEND...' : 'BROADCAST EMERGENCY SOS'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
