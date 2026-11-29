'use client';

import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { DEFAULT_LAT, DEFAULT_LON } from '../lib/alerts';

const THREAT_COLOR_MAP = {
  CRITICAL: '#ff1744',
  HIGH: '#ff9100',
  MODERATE: '#ffea00',
  MEDIUM: '#ffea00',
  LOW: '#00e5ff',
};

export default function IncidentMap({ alerts }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markersLayerRef = useRef(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [DEFAULT_LAT, DEFAULT_LON],
      zoom: 14,
      zoomControl: true,
      attributionControl: false,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);

    const layerGroup = L.layerGroup().addTo(map);

    const campusIcon = L.divIcon({
      className: 'campus-center-marker',
      html: '<div style="width: 10px; height: 10px; border-radius: 50%; background: #38bdf8; border: 2px solid #ffffff; box-shadow: 0 0 10px #38bdf8;"></div>',
      iconSize: [12, 12],
      iconAnchor: [6, 6],
    });

    L.marker([DEFAULT_LAT, DEFAULT_LON], { icon: campusIcon })
      .bindTooltip('<strong>DAFFODIL SMART CITY</strong><br>HQ Tactical Command', {
        direction: 'top',
        className: 'tactical-map-tooltip',
      })
      .addTo(map);

    mapRef.current = map;
    markersLayerRef.current = layerGroup;

    const timer = setTimeout(() => map.invalidateSize(), 350);
    const onResize = () => map.invalidateSize();
    window.addEventListener('resize', onResize);

    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', onResize);
      map.remove();
      mapRef.current = null;
      markersLayerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const layer = markersLayerRef.current;
    if (!layer) return;

    layer.clearLayers();
    const coordOccurrences = new Map();

    alerts.forEach((alert, index) => {
      if ((alert.status || '').toLowerCase() === 'resolved') return;

      const baseLat = parseFloat(alert.latitude ?? DEFAULT_LAT);
      const baseLon = parseFloat(alert.longitude ?? DEFAULT_LON);
      if (Number.isNaN(baseLat) || Number.isNaN(baseLon)) return;

      const coordKey = `${baseLat.toFixed(4)}_${baseLon.toFixed(4)}`;
      const occurrence = coordOccurrences.get(coordKey) || 0;
      coordOccurrences.set(coordKey, occurrence + 1);

      let plotLat = baseLat;
      let plotLon = baseLon;
      if (occurrence > 0) {
        const angle = occurrence * ((Math.PI * 2) / 6) + index * 0.4;
        const radius = 0.00035 * Math.ceil(occurrence / 6);
        plotLat += Math.sin(angle) * radius;
        plotLon += Math.cos(angle) * (radius * 1.1);
      }

      const rawThreat = (alert.threatLevel || alert.threat_level || 'LOW').toUpperCase();
      const threatLevel = rawThreat === 'MEDIUM' ? 'MODERATE' : rawThreat;
      const markerColor = THREAT_COLOR_MAP[threatLevel] || '#00e5ff';
      const isCritical = threatLevel === 'CRITICAL';

      const marker = L.circleMarker([plotLat, plotLon], {
        radius: isCritical ? 9 : 7,
        fillColor: markerColor,
        color: '#ffffff',
        weight: isCritical ? 2 : 1.5,
        opacity: 0.95,
        fillOpacity: 0.82,
      });

      const alertId = alert.id || 'N/A';
      const title = alert.title || alert.incidentType || 'Emergency Incident';
      const location = alert.location_name || alert.location || 'Daffodil Smart City';
      const timeStr = alert.timestamp
        ? new Date(alert.timestamp).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          })
        : '';

      marker.bindTooltip(`<strong>Alert #${alertId}</strong>: ${threatLevel}`, {
        direction: 'top',
        offset: [0, -6],
        className: 'tactical-map-tooltip',
      });

      marker.bindPopup(`
        <div style="font-family: monospace; font-size: 11px; line-height: 1.45; color: #f8fafc; min-width: 170px;">
          <div style="font-weight: 700; color: ${markerColor}; border-bottom: 1px solid #334155; padding-bottom: 4px; margin-bottom: 4px;">
            🚨 ALERT #${alertId} [${threatLevel}]
          </div>
          <div style="font-size: 11px; color: #cbd5e1; font-weight: 600;">${title}</div>
          <div style="font-size: 10px; color: #94a3b8; margin-top: 2px;">📍 ${location}</div>
          <div style="font-size: 9px; color: #64748b; margin-top: 4px;">
            LAT: ${baseLat.toFixed(4)} | LON: ${baseLon.toFixed(4)}
            ${timeStr ? '<br>TIME: ' + timeStr : ''}
          </div>
        </div>
      `);

      layer.addLayer(marker);
    });
  }, [alerts]);

  const activeCount = alerts.filter((a) => (a.status || '').toLowerCase() !== 'resolved').length;
  const statusLabel =
    alerts.length === 0
      ? 'DAFFODIL SMART CITY'
      : activeCount === 0
      ? 'NO ACTIVE INCIDENTS'
      : `${activeCount} ACTIVE INCIDENT${activeCount === 1 ? '' : 'S'}`;

  return (
    <div className="radar-module-box">
      <div className="radar-header">
        <div className="radar-title-wrap">
          <span className="radar-pulse-dot" />
          <h3 className="module-title">SECTOR GEO-SPATIAL RADAR</h3>
        </div>
        <span className="radar-range font-mono" id="map-status-label">
          {statusLabel}
        </span>
      </div>

      <div
        ref={containerRef}
        id="incident-map"
        style={{ width: '100%', height: '260px', borderRadius: '6px', zIndex: 1 }}
      />

      <div className="radar-legend font-mono">
        <span className="legend-item">
          <span
            className="legend-dot"
            style={{ background: '#ff1744', boxShadow: '0 0 5px #ff1744' }}
          />{' '}
          CRITICAL
        </span>
        <span className="legend-item">
          <span
            className="legend-dot"
            style={{ background: '#ff9100', boxShadow: '0 0 5px #ff9100' }}
          />{' '}
          HIGH
        </span>
        <span className="legend-item">
          <span
            className="legend-dot"
            style={{ background: '#ffea00', boxShadow: '0 0 5px #ffea00' }}
          />{' '}
          MODERATE
        </span>
        <span className="legend-item">
          <span
            className="legend-dot"
            style={{ background: '#00e5ff', boxShadow: '0 0 5px #00e5ff' }}
          />{' '}
          LOW
        </span>
      </div>
    </div>
  );
}
