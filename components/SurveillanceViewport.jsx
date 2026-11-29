'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CAMERA_PRESETS,
  DEFAULT_LAT,
  DEFAULT_LON,
  mapBackendAlertToFrontend,
} from '../lib/alerts';
import { audioSynth } from '../lib/audio';

const CAM_TABS = [
  { key: 'cam-1', label: 'CAM-01 [GATE-4B]' },
  { key: 'cam-2', label: 'CAM-02 [STORAGE-B]' },
  { key: 'cam-3', label: 'CAM-03 [HELIPAD]' },
  { key: 'cam-4', label: 'DRONE-01 [AERIAL]' },
];

export default function SurveillanceViewport({
  activeCamId,
  onSelectCam,
  cameraServerUrl,
  voiceServerUrl,
  onVoiceAlert,
  showToast,
}) {
  const [visionMode, setVisionMode] = useState('optical');
  const [ptz, setPtz] = useState({ pan: 0, tilt: -4.2, zoom: 1.0 });
  const [isTrackingActive, setIsTrackingActive] = useState(true);
  const [telemetry, setTelemetry] = useState({
    fps: '0.0 FPS',
    mbps: '0.00 Mbps',
    quality: '720p HD',
  });
  const [isLocalWebcamActive, setIsLocalWebcamActive] = useState(false);
  const [flashKey, setFlashKey] = useState(0);

  const videoRef = useRef(null);
  const imgRef = useRef(null);
  const localStreamRef = useRef(null);
  const frameCanvasRef = useRef(null);
  const isSendingFrameRef = useRef(false);
  const webcamStartedRef = useRef(false);
  const micStartedRef = useRef(false);
  const mediaRecorderRef = useRef(null);
  const micStreamRef = useRef(null);

  const preset = CAMERA_PRESETS[activeCamId] || CAMERA_PRESETS['cam-1'];
  const cleanCameraBase = (cameraServerUrl || '').replace(/\/+$/, '');
  const cleanVoiceBase = (voiceServerUrl || cameraServerUrl || '').replace(/\/+$/, '');

  // Update PTZ baseline when switching camera tabs
  useEffect(() => {
    const nextPreset = CAMERA_PRESETS[activeCamId] || CAMERA_PRESETS['cam-1'];
    setPtz((prev) => ({
      ...prev,
      pan: nextPreset.pan,
      tilt: nextPreset.tilt,
    }));
  }, [activeCamId]);

  const syncCameraFilterToServer = useCallback(
    async (mode) => {
      if (!cleanCameraBase) return;
      const modeMap = {
        optical: 'NORMAL',
        nv: 'NIGHT_VISION',
        thermal: 'THERMAL',
      };
      try {
        await fetch(`${cleanCameraBase}/api/camera/filter`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ filter: modeMap[mode] || 'NORMAL' }),
        });
      } catch (_) {
        // Quiet fail if remote sensor gateway is offline
      }
    },
    [cleanCameraBase]
  );

  const syncCameraPTZToServer = useCallback(
    async (nextPtz) => {
      if (!cleanCameraBase) return;
      try {
        await fetch(`${cleanCameraBase}/api/camera/ptz`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            zoom: nextPtz.zoom,
            pan: Math.round(nextPtz.pan * 6),
            tilt: Math.round(nextPtz.tilt * 6),
          }),
        });
      } catch (_) {
        // Quiet fail
      }
    },
    [cleanCameraBase]
  );

  const fetchCameraTelemetry = useCallback(async () => {
    if (!cleanCameraBase) return;
    try {
      const response = await fetch(`${cleanCameraBase}/status`, { cache: 'no-store' });
      if (!response.ok) return;
      const data = await response.json();
      setTelemetry((prev) => ({
        fps:
          data.fps !== undefined ? `${parseFloat(data.fps).toFixed(1)} FPS` : prev.fps,
        mbps:
          data.mbps !== undefined ? `${parseFloat(data.mbps).toFixed(2)} Mbps` : prev.mbps,
        quality: data.quality !== undefined ? String(data.quality) : prev.quality,
      }));
    } catch (_) {
      // Quiet fail
    }
  }, [cleanCameraBase]);

  // Poll camera hardware telemetry every 1000ms
  useEffect(() => {
    fetchCameraTelemetry();
    const id = setInterval(fetchCameraTelemetry, 1000);
    return () => clearInterval(id);
  }, [fetchCameraTelemetry]);

  // Local webcam frame capture & 500ms AI upload loop
  const captureAndSendWebcamFrame = useCallback(() => {
    const videoEl = videoRef.current;
    if (!videoEl || videoEl.readyState < 2) return;
    if (videoEl.videoWidth === 0 || videoEl.videoHeight === 0) return;
    if (isSendingFrameRef.current || !cleanCameraBase) return;

    if (!frameCanvasRef.current) {
      frameCanvasRef.current = document.createElement('canvas');
    }
    const canvas = frameCanvasRef.current;
    if (canvas.width !== videoEl.videoWidth || canvas.height !== videoEl.videoHeight) {
      canvas.width = videoEl.videoWidth;
      canvas.height = videoEl.videoHeight;
    }

    const ctx = canvas.getContext('2d');
    ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
    const base64Image = canvas.toDataURL('image/jpeg', 0.75);
    isSendingFrameRef.current = true;

    fetch(`${cleanCameraBase}/api/camera/frame`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ frame: base64Image, image: base64Image }),
    })
      .catch(() => {
        // Quiet fail when offline
      })
      .finally(() => {
        isSendingFrameRef.current = false;
      });
  }, [cleanCameraBase]);

  const initLocalWebcamCapture = useCallback(async () => {
    if (webcamStartedRef.current) return;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return;

    try {
      webcamStartedRef.current = true;
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      localStreamRef.current = stream;
      setIsLocalWebcamActive(true);
    } catch (_) {
      webcamStartedRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (!isLocalWebcamActive || !videoRef.current || !localStreamRef.current) return;
    const videoEl = videoRef.current;
    videoEl.srcObject = localStreamRef.current;
    videoEl.play().catch(() => {});

    const intervalId = setInterval(captureAndSendWebcamFrame, 500);
    return () => clearInterval(intervalId);
  }, [isLocalWebcamActive, captureAndSendWebcamFrame]);

  // Continuous 3-second microphone capture -> /api/voice/audio with fallback to CAMERA_SERVER_URL
  const initContinuousAudioCapture = useCallback(async () => {
    if (micStartedRef.current) return;
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      return;
    }

    try {
      micStartedRef.current = true;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = async (event) => {
        if (!event.data || event.data.size === 0 || !cleanVoiceBase) return;
        const formData = new FormData();
        formData.append('file', event.data, 'audio.wav');

        const primaryUrl = `${cleanVoiceBase}/api/voice/audio`;
        const fallbackUrl = `${cleanCameraBase}/api/voice/audio`;

        let response;
        try {
          response = await fetch(primaryUrl, { method: 'POST', body: formData });
          if (
            !response.ok &&
            [404, 502, 503].includes(response.status) &&
            primaryUrl !== fallbackUrl &&
            cleanCameraBase
          ) {
            const fb = await fetch(fallbackUrl, { method: 'POST', body: formData });
            if (fb.ok) response = fb;
          }
        } catch (err) {
          if (primaryUrl !== fallbackUrl && cleanCameraBase) {
            try {
              response = await fetch(fallbackUrl, { method: 'POST', body: formData });
            } catch (_) {
              return;
            }
          } else {
            return;
          }
        }

        if (!response || !response.ok) return;
        const data = await response.json();
        const threatLevel = (data.threat_level || '').toUpperCase();
        const recognizedKeyword = data.recognized_keyword || null;

        if ((threatLevel && threatLevel !== 'NONE') || recognizedKeyword) {
          const alertId = data.alert_id || Date.now();
          const timestamp = new Date().toISOString();
          const keywordDisplay = recognizedKeyword
            ? `"${recognizedKeyword.toUpperCase()}"`
            : 'DISTRESS';

          const voiceAlert = mapBackendAlertToFrontend({
            id: alertId,
            title: `Acoustic Distress: ${keywordDisplay} Detected`,
            threat_level: threatLevel || 'HIGH',
            detection_source: 'AI-VOICE-SENSOR',
            timestamp,
            created_at: timestamp,
            latitude: DEFAULT_LAT,
            longitude: DEFAULT_LON,
            location_name: 'Central Command - Acoustic Surveillance Zone',
            description: data.transcript
              ? `Voice analysis detected keyword ${keywordDisplay}. Transcript: "${data.transcript}"`
              : `Acoustic threat triggered by keyword ${keywordDisplay}.`,
            status: 'active',
            raw_detection_data: {
              keyword: recognizedKeyword,
              transcript: data.transcript || '',
              sensor: 'voice_emergency',
              sector: 'Sector 4B',
              assignedUnit: 'Rapid Acoustic Response Squad',
            },
          });

          onVoiceAlert(voiceAlert, keywordDisplay);
        }
      };

      recorder.start(3000);
    } catch (_) {
      micStartedRef.current = false;
    }
  }, [cleanCameraBase, cleanVoiceBase, onVoiceAlert]);

  useEffect(() => {
    if (!cleanCameraBase) return;
    initLocalWebcamCapture();
    initContinuousAudioCapture();

    const retryOnInteraction = () => {
      initLocalWebcamCapture();
      initContinuousAudioCapture();
    };
    window.addEventListener('click', retryOnInteraction, { once: true });
    window.addEventListener('keydown', retryOnInteraction, { once: true });

    return () => {
      window.removeEventListener('click', retryOnInteraction);
      window.removeEventListener('keydown', retryOnInteraction);
    };
  }, [cleanCameraBase, initLocalWebcamCapture, initContinuousAudioCapture]);

  // Cleanup media streams on unmount
  useEffect(() => {
    return () => {
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch (_) {}
      }
      if (micStreamRef.current) {
        micStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const handleCameraTab = (camKey) => {
    onSelectCam(camKey);
    const selected = CAMERA_PRESETS[camKey];
    audioSynth.playBeep(720, 'sine', 0.06, 0.1);
    showToast(`Switched optics to ${selected.name}`);
    fetchCameraTelemetry();
  };

  const handleVisionMode = (mode) => {
    setVisionMode(mode);
    audioSynth.playBeep(880, 'sine', 0.05, 0.1);
    showToast(`Vision filter mode set to ${mode.toUpperCase()}`);
    syncCameraFilterToServer(mode);
  };

  const adjustPtz = (delta) => {
    setPtz((prev) => {
      const next = {
        pan: prev.pan + (delta.pan || 0),
        tilt: prev.tilt + (delta.tilt || 0),
        zoom: Math.min(4.0, Math.max(1.0, +(prev.zoom + (delta.zoom || 0)).toFixed(1))),
      };
      syncCameraPTZToServer(next);
      return next;
    });
    audioSynth.playBeep(delta.zoom ? 640 : 520, delta.zoom ? 'triangle' : 'square', 0.04, 0.06);
  };

  const handleResetCam = () => {
    const resetPtz = { pan: preset.pan, tilt: preset.tilt, zoom: 1.0 };
    setPtz(resetPtz);
    setVisionMode('optical');
    audioSynth.playBeep(440, 'sine', 0.08, 0.1);
    syncCameraPTZToServer(resetPtz);
    syncCameraFilterToServer('optical');
  };

  const handleToggleTracking = () => {
    setIsTrackingActive((prev) => {
      const next = !prev;
      audioSynth.playBeep(580, 'sine', 0.06, 0.1);
      showToast(`AI Tracking overlay ${next ? 'ENABLED' : 'DISABLED'}`);
      return next;
    });
  };

  // Real PNG Snapshot Download from local <video> or remote <img>
  const handleSnapshot = () => {
    setFlashKey((k) => k + 1);
    audioSynth.playBeep(1200, 'square', 0.1, 0.2);

    const filename = `${preset.id}_CAP_${Date.now()}.png`;
    const videoEl = videoRef.current;
    const imgEl = imgRef.current;

    try {
      const canvas = document.createElement('canvas');
      let width = 0;
      let height = 0;

      if (isLocalWebcamActive && videoEl && videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
        width = videoEl.videoWidth;
        height = videoEl.videoHeight;
        canvas.width = width;
        canvas.height = height;
        canvas.getContext('2d').drawImage(videoEl, 0, 0, width, height);
      } else if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
        width = imgEl.naturalWidth;
        height = imgEl.naturalHeight;
        canvas.width = width;
        canvas.height = height;
        canvas.getContext('2d').drawImage(imgEl, 0, 0, width, height);
      } else {
        showToast('Snapshot failed: camera stream is not producing active frames yet.', true);
        return;
      }

      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();

      showToast(`Snapshot captured & downloaded: ${filename}`);
    } catch (err) {
      if (err && err.name === 'SecurityError') {
        showToast(
          'Remote stream blocked pixel export via CORS; connect local webcam or enable CORS on gateway.',
          true
        );
      } else {
        showToast(`Snapshot failed: ${err?.message || 'Unable to export frame'}`, true);
      }
    }
  };

  const remoteFeedUrl = cleanCameraBase ? `${cleanCameraBase}/video_feed` : '';

  return (
    <section className="camera-hero-section" aria-labelledby="cam-feed-title">
      <div className="tactical-panel camera-feed-panel">
        {/* Camera Feed Header & Controls */}
        <div className="panel-header camera-header">
          <div className="cam-info-left">
            <div className="cam-icon-tag" aria-hidden="true">
              <svg
                viewBox="0 0 24 24"
                width="18"
                height="18"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="M23 7l-7 5 7 5V7z" />
                <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
              </svg>
            </div>
            <div className="cam-title-wrap">
              <h2 id="cam-feed-title" className="cam-heading">
                LIVE SURVEILLANCE &amp; OPTICAL TELEMETRY
              </h2>
              <div className="cam-location-subtitle" id="active-cam-title">
                {preset.id} // {preset.location.toUpperCase()}
              </div>
            </div>
          </div>

          <div className="cam-nav-tabs" role="tablist" aria-label="Camera Selection">
            {CAM_TABS.map((tab) => {
              const active = activeCamId === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  className={`cam-tab ${active ? 'active' : ''}`}
                  data-cam-id={tab.key}
                  id={`tab-${tab.key}`}
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleCameraTab(tab.key)}
                >
                  <span className="tab-dot" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="cam-header-telemetry">
            <span className="cam-badge rec-badge" id="telemetry-quality">
              <span className="rec-blink-dot" /> REC {telemetry.quality}
            </span>
            <span className="cam-badge fps-badge font-mono" id="telemetry-fps">
              {telemetry.fps}
            </span>
            <span className="cam-badge bitrate-badge font-mono" id="telemetry-mbps">
              {telemetry.mbps}
            </span>
          </div>
        </div>

        {/* Video Viewport */}
        <div
          className={`camera-viewport-wrapper mode-${visionMode}`}
          id="camera-feed-container"
        >
          {isLocalWebcamActive ? (
            <video
              ref={videoRef}
              id="local-webcam-feed"
              autoPlay
              muted
              playsInline
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                borderRadius: '5px',
                transform: `scale(${ptz.zoom})`,
                transition: 'transform 0.2s ease',
              }}
            />
          ) : remoteFeedUrl ? (
            <img
              ref={imgRef}
              id="main-camera-feed"
              src={remoteFeedUrl}
              alt="AI Live Feed"
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                borderRadius: '5px',
                transform: `scale(${ptz.zoom})`,
                transition: 'transform 0.2s ease',
              }}
            />
          ) : (
            <div className="font-mono text-secondary text-sm">
              CONNECTING SENSOR GATEWAY...
            </div>
          )}

          {flashKey > 0 && <div key={flashKey} className="camera-flash-overlay" />}

          {/* Floating Controls */}
          <div className="camera-floating-controls" role="toolbar" aria-label="Camera controls">
            <div className="control-group vision-modes" role="radiogroup" aria-label="Surveillance Vision Mode">
              <button
                type="button"
                className={`hud-ctrl-btn ${visionMode === 'optical' ? 'active' : ''}`}
                id="btn-vision-optical"
                onClick={() => handleVisionMode('optical')}
              >
                <span>OPTICAL</span>
              </button>
              <button
                type="button"
                className={`hud-ctrl-btn ${visionMode === 'nv' ? 'active' : ''}`}
                id="btn-vision-nv"
                onClick={() => handleVisionMode('nv')}
              >
                <span>NIGHT VISION</span>
              </button>
              <button
                type="button"
                className={`hud-ctrl-btn ${visionMode === 'thermal' ? 'active' : ''}`}
                id="btn-vision-thermal"
                onClick={() => handleVisionMode('thermal')}
              >
                <span>THERMAL FLIR</span>
              </button>
            </div>

            <div className="control-group ptz-controls" aria-label="Pan Tilt Zoom">
              <button
                type="button"
                className="hud-icon-btn"
                id="btn-pan-left"
                title="Pan Left"
                aria-label="Pan camera left"
                onClick={() => adjustPtz({ pan: -5 })}
              >
                ◀
              </button>
              <button
                type="button"
                className="hud-icon-btn"
                id="btn-tilt-up"
                title="Tilt Up"
                aria-label="Tilt camera up"
                onClick={() => adjustPtz({ tilt: 4 })}
              >
                ▲
              </button>
              <button
                type="button"
                className="hud-icon-btn"
                id="btn-tilt-down"
                title="Tilt Down"
                aria-label="Tilt camera down"
                onClick={() => adjustPtz({ tilt: -4 })}
              >
                ▼
              </button>
              <button
                type="button"
                className="hud-icon-btn"
                id="btn-pan-right"
                title="Pan Right"
                aria-label="Pan camera right"
                onClick={() => adjustPtz({ pan: 5 })}
              >
                ▶
              </button>
              <div className="ctrl-sep" />
              <button
                type="button"
                className="hud-icon-btn"
                id="btn-zoom-in"
                title="Zoom In (+)"
                aria-label="Zoom in"
                onClick={() => adjustPtz({ zoom: 0.5 })}
              >
                +
              </button>
              <button
                type="button"
                className="hud-icon-btn"
                id="btn-zoom-out"
                title="Zoom Out (-)"
                aria-label="Zoom out"
                onClick={() => adjustPtz({ zoom: -0.5 })}
              >
                −
              </button>
              <button
                type="button"
                className="hud-icon-btn btn-reset"
                id="btn-cam-reset"
                title="Reset View"
                aria-label="Reset camera view"
                onClick={handleResetCam}
              >
                RESET
              </button>
            </div>

            <div className="control-group aux-controls">
              <button
                type="button"
                className={`hud-ctrl-btn ${isTrackingActive ? 'active' : ''}`}
                id="btn-toggle-motion"
                title="Toggle AI Motion Tracking"
                onClick={handleToggleTracking}
              >
                <span className="btn-bullet" /> AI TRACKING
              </button>
              <button
                type="button"
                className="hud-ctrl-btn"
                id="btn-cam-snapshot"
                title="Capture & Download Snapshot Frame"
                onClick={handleSnapshot}
              >
                <span>SNAPSHOT</span>
              </button>
            </div>
          </div>
        </div>

        {/* Camera Footer Telemetry Strip */}
        <div className="camera-footer-telemetry">
          <div className="telemetry-item">
            <span className="t-label">ENCRYPTION:</span>
            <span className="t-value text-green">QUANTUM-RESISTANT 256</span>
          </div>
          <div className="telemetry-item">
            <span className="t-label">PAN ANGLE:</span>
            <span className="t-value font-mono" id="telemetry-pan">
              {ptz.pan.toFixed(1)}°
            </span>
          </div>
          <div className="telemetry-item">
            <span className="t-label">TILT ANGLE:</span>
            <span className="t-value font-mono" id="telemetry-tilt">
              {ptz.tilt.toFixed(1)}°
            </span>
          </div>
          <div className="telemetry-item">
            <span className="t-label">AMBIENT LIGHT:</span>
            <span className="t-value font-mono" id="telemetry-lux">
              {preset.lux}
            </span>
          </div>
          <div className="telemetry-item">
            <span className="t-label">THERMAL SENSOR:</span>
            <span className="t-value font-mono text-amber">CALIBRATED (21.4°C)</span>
          </div>
        </div>
      </div>
    </section>
  );
}
