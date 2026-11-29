export const DEFAULT_LAT = 23.8769;
export const DEFAULT_LON = 90.3204;
export const DEFAULT_LOCATION_NAME = 'Daffodil Smart City - Ashulia, Dhaka';
export const DEFAULT_REMOTE_GATEWAY = 'https://sos-ai-sensor-1.onrender.com';

export const CAMERA_PRESETS = {
  'cam-1': {
    id: 'CAM-01',
    name: 'CAM-01 // WEST PERIMETER GATE',
    location: 'Sector 4B - West Barrier Checkpoint',
    coords: '23°52\'36.8"N 90°19\'13.4"E • ELEV 24M',
    pan: 0.0,
    tilt: -4.2,
    lux: '14.2 LUX',
  },
  'cam-2': {
    id: 'CAM-02',
    name: 'CAM-02 // CHEMICAL STORAGE DEPOT',
    location: 'Sector 3A - Hazardous Material Bay',
    coords: '23°52\'39.1"N 90°19\'18.0"E • SUB-LEVEL 2',
    pan: 45.0,
    tilt: -12.0,
    lux: '4.8 LUX',
  },
  'cam-3': {
    id: 'CAM-03',
    name: 'CAM-03 // COMMAND HELIPAD & ROOF',
    location: 'Sector 1 - Alpha Tower Rooftop',
    coords: '23°52\'34.2"N 90°19\'11.1"E • ELEV 88M',
    pan: -22.5,
    tilt: 8.4,
    lux: '8.4 LUX',
  },
  'cam-4': {
    id: 'DRONE-01',
    name: 'DRONE-01 // AERIAL OVERWATCH',
    location: 'Sector 7 - Dynamic Orbit (Alt 120m)',
    coords: '23°52\'41.0"N 90°19\'15.5"E • AIRBORNE',
    pan: 120.0,
    tilt: -45.0,
    lux: '18.9 LUX',
  },
};

/**
 * Convert degree-minute-second (DMS) GPS coordinates into decimal degrees.
 */
export function parseCoordinates(coordStr) {
  if (!coordStr || typeof coordStr !== 'string') return null;
  const match = coordStr.match(
    /(\d+)°(\d+)'([\d.]+)"\s*([NSEW])\s+(\d+)°(\d+)'([\d.]+)"\s*([NSEW])/i
  );
  if (!match) return null;

  const latDeg = parseFloat(match[1]) + parseFloat(match[2]) / 60 + parseFloat(match[3]) / 3600;
  const lat = match[4].toUpperCase() === 'S' ? -latDeg : latDeg;
  const lonDeg = parseFloat(match[5]) + parseFloat(match[6]) / 60 + parseFloat(match[7]) / 3600;
  const lon = match[8].toUpperCase() === 'W' ? -lonDeg : lonDeg;

  return {
    latitude: parseFloat(lat.toFixed(6)),
    longitude: parseFloat(lon.toFixed(6)),
  };
}

/**
 * Parse naive or ISO timestamps ensuring UTC interpretation when offset is absent.
 */
export function parseUtcDate(dateInput) {
  if (!dateInput) return null;
  if (dateInput instanceof Date) {
    return Number.isNaN(dateInput.getTime()) ? null : dateInput;
  }
  if (typeof dateInput === 'number') {
    const d = new Date(dateInput);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof dateInput === 'string') {
    let str = dateInput.trim();
    if (!str) return null;
    if (str.includes(' ') && !str.includes('T')) {
      str = str.replace(' ', 'T');
    }
    if (!/[zZ]$/.test(str) && !/[+-]\d{2}(?::?\d{2})?$/.test(str)) {
      str += 'Z';
    }
    const d = new Date(str);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const fallback = new Date(dateInput);
  return Number.isNaN(fallback.getTime()) ? null : fallback;
}

export function getRelativeTimeString(dateInput) {
  if (!dateInput) return 'Just now';
  const date = parseUtcDate(dateInput);
  if (!date || Number.isNaN(date.getTime())) return 'Just now';

  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 10) return 'Just now';
  if (diffSec < 45) return 'a few seconds ago';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHrs = Math.floor(diffMin / 60);
  if (diffHrs < 24) return `${diffHrs}h ago`;
  const diffDays = Math.floor(diffHrs / 24);
  return `${diffDays}d ago`;
}

export function getExactTimeString(dateInput) {
  if (!dateInput) return '--:--:--';
  const date = parseUtcDate(dateInput);
  if (!date || Number.isNaN(date.getTime())) return '--:--:--';
  return date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

/**
 * Normalize backend AlertResponse object into the frontend alert shape.
 */
export function mapBackendAlertToFrontend(item) {
  const raw = item.raw_detection_data || {};
  const lat = item.latitude ?? DEFAULT_LAT;
  const lon = item.longitude ?? DEFAULT_LON;
  const formattedCoords = `${Math.abs(lat).toFixed(4)}°${lat >= 0 ? 'N' : 'S'} ${Math.abs(lon).toFixed(4)}°${lon >= 0 ? 'E' : 'W'}`;

  let threat = (item.threat_level || item.threatLevel || 'HIGH').toUpperCase();
  if (threat === 'MEDIUM') threat = 'MODERATE';

  let cam = 'cam-1';
  if (item.detection_source) {
    const match = item.detection_source.toLowerCase().match(/cam-?\d|drone-?\d/);
    if (match) cam = match[0].replace(/(\w+)(\d)/, '$1-$2');
  }

  const rawTimeInput =
    item.timestamp ||
    item.created_at ||
    (item.time instanceof Date ? item.time.toISOString() : item.time) ||
    new Date().toISOString();
  const dateObj = parseUtcDate(rawTimeInput) || new Date();
  const isoTime = dateObj.toISOString();

  return {
    id: item.id,
    title: item.title || item.incidentType || 'Emergency Incident Alert',
    threat_level: item.threat_level || threat,
    detection_source: item.detection_source || item.source || 'AI SENSOR',
    timestamp: isoTime,
    created_at: isoTime,
    latitude: lat,
    longitude: lon,
    location_name: item.location_name || item.location || DEFAULT_LOCATION_NAME,
    description: item.description || 'Emergency telemetry alert registered.',
    raw_detection_data: raw,
    snapshot_b64: item.snapshot_b64 || (raw && raw.snapshot_b64) || null,
    status: (item.status || 'ACTIVE').toLowerCase(),
    sms_status: item.sms_status || null,
    threatLevel: threat,
    time: dateObj,
    incidentType: item.title || item.incidentType || 'Emergency Incident Alert',
    location: item.location_name || item.location || DEFAULT_LOCATION_NAME,
    source: item.detection_source || item.source || 'AI SENSOR',
    sector: raw.sector || 'Sector 4B',
    coords: raw.coords || formattedCoords,
    telemetry: raw.telemetry || { hr: '--', o2: '--', signal: '-60 dBm', battery: '95%' },
    linkedCam: cam,
    assignedUnit: raw.assignedUnit || 'Rapid Squad Alpha',
  };
}

/**
 * Construct AlertCreate payload with standardized Daffodil Smart City GPS fallback.
 */
export function buildAlertPayload(detectionData = {}) {
  let rawThreatLevel = (detectionData.threatLevel || detectionData.threat_level || 'HIGH')
    .toString()
    .toUpperCase();
  if (rawThreatLevel === 'MODERATE') rawThreatLevel = 'MEDIUM';
  if (!['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].includes(rawThreatLevel)) {
    rawThreatLevel = 'HIGH';
  }

  const locationName =
    detectionData.location ||
    detectionData.location_name ||
    detectionData.loc ||
    DEFAULT_LOCATION_NAME;

  let latitude = typeof detectionData.latitude === 'number' ? detectionData.latitude : null;
  let longitude = typeof detectionData.longitude === 'number' ? detectionData.longitude : null;

  if ((latitude === null || longitude === null) && detectionData.coords) {
    const parsedCoords = parseCoordinates(detectionData.coords);
    if (parsedCoords) {
      latitude = parsedCoords.latitude;
      longitude = parsedCoords.longitude;
    }
  }

  // Standardized fallback: Daffodil Smart City (23.8769, 90.3204)
  if (latitude === null) latitude = DEFAULT_LAT;
  if (longitude === null) longitude = DEFAULT_LON;

  return {
    title:
      detectionData.title ||
      detectionData.incidentType ||
      detectionData.type ||
      'Emergency Detection Alert',
    threat_level: rawThreatLevel,
    detection_source:
      detectionData.detection_source ||
      detectionData.detectionSource ||
      (detectionData.linkedCam ? detectionData.linkedCam.toUpperCase() : 'AI_CAMERA'),
    latitude: Number(latitude.toFixed(6)),
    longitude: Number(longitude.toFixed(6)),
    location_name: locationName,
    description:
      detectionData.description ||
      detectionData.desc ||
      `Detection incident logged at ${locationName}.`,
    raw_detection_data: detectionData.raw_detection_data || {
      sector: detectionData.sector || null,
      telemetry: detectionData.telemetry || null,
      confidence: detectionData.confidence || null,
      alertId: detectionData.id || null,
      coords: detectionData.coords || null,
      source: 'AEGIS_SOS_SYSTEM',
    },
    send_sms:
      typeof detectionData.send_sms === 'boolean'
        ? detectionData.send_sms
        : rawThreatLevel === 'CRITICAL' || rawThreatLevel === 'HIGH',
  };
}
