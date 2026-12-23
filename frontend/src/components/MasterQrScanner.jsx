import { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { apiRequest, formatDateTime, formatINR } from '../services/api';
import { Notice } from './ui';

/**
 * Master-Admin-only mobile camera QR scanner for room Check-In & Check-Out.
 * Uses getUserMedia (rear camera) + jsQR (with native BarcodeDetector fast-path when available),
 * plus image-capture and manual token fallbacks.
 */
export default function MasterQrScanner({ initialQr = '', onScanned }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const rafRef = useRef(0);
  const detectorRef = useRef(null);
  const lastAutoToken = useRef('');

  const [scanning, setScanning] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [manualInput, setManualInput] = useState(initialQr);
  const [inspecting, setInspecting] = useState(false);
  const [acting, setActing] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [inspected, setInspected] = useState(null); // { qrToken, qrStatus, booking }

  const stopCamera = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setScanning(false);
  }, []);

  useEffect(() => () => stopCamera(), [stopCamera]);

  const inspectToken = useCallback(async (rawValue) => {
    const token = String(rawValue || '').trim();
    if (!token) return;
    setError('');
    setMessage('');
    setInspecting(true);
    try {
      const res = await apiRequest('/master/bookings/qr-inspect', {
        method: 'POST',
        body: JSON.stringify({ qrToken: token }),
      });
      setInspected({ qrToken: token, ...res });
      setManualInput(token);
    } catch (err) {
      setInspected(null);
      setError(err.message);
    } finally {
      setInspecting(false);
    }
  }, []);

  useEffect(() => {
    if (initialQr && initialQr !== lastAutoToken.current) {
      lastAutoToken.current = initialQr;
      inspectToken(initialQr);
    }
  }, [initialQr, inspectToken]);

  const decodeCanvasFrame = useCallback(async (canvas) => {
    if (typeof window !== 'undefined' && 'BarcodeDetector' in window) {
      try {
        if (!detectorRef.current) {
          detectorRef.current = new window.BarcodeDetector({ formats: ['qr_code'] });
        }
        const found = await detectorRef.current.detect(canvas);
        if (found?.[0]?.rawValue) return found[0].rawValue;
      } catch {
        // Fall back to jsQR if BarcodeDetector fails on this platform.
      }
    }
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return '';
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const code = jsQR(imgData.data, imgData.width, imgData.height, { inversionAttempts: 'dontInvert' });
    return code?.data || '';
  }, []);

  const startCamera = async () => {
    setCameraError('');
    setError('');
    setMessage('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera access is not available in this browser. Use "Scan from photo" or paste the QR code below.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      setScanning(true);
      await new Promise((r) => requestAnimationFrame(r));
      const video = videoRef.current;
      if (!video) return;
      video.srcObject = stream;
      await video.play();

      let busyFrame = false;
      const tick = () => {
        if (!streamRef.current || !videoRef.current) return;
        const v = videoRef.current;
        if (!busyFrame && v.readyState >= 2 && v.videoWidth > 0) {
          busyFrame = true;
          const canvas = canvasRef.current;
          canvas.width = v.videoWidth;
          canvas.height = v.videoHeight;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
          decodeCanvasFrame(canvas)
            .then((raw) => {
              if (raw && streamRef.current) {
                stopCamera();
                inspectToken(raw);
              }
            })
            .finally(() => {
              busyFrame = false;
            });
        }
        if (streamRef.current) {
          rafRef.current = requestAnimationFrame(tick);
        }
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch (err) {
      stopCamera();
      setCameraError(err?.message ? `Could not open camera: ${err.message}` : 'Camera permission was denied.');
    }
  };

  const scanUploadedPhoto = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setCameraError('');
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('Could not read image.'));
        image.src = url;
      });
      const canvas = canvasRef.current;
      const maxDim = 1280;
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const raw = await decodeCanvasFrame(canvas);
      if (!raw) {
        setError('No QR code found in that image. Try holding the QR steadier and closer.');
        return;
      }
      inspectToken(raw);
    } catch (err) {
      setError(err.message);
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  const executeScan = async () => {
    if (!inspected?.qrToken) return;
    setError('');
    setMessage('');
    setActing(true);
    try {
      const res = await apiRequest('/master/bookings/qr-scan', {
        method: 'POST',
        body: JSON.stringify({ qrToken: inspected.qrToken }),
      });
      setMessage(res.message);
      setInspected({
        qrToken: inspected.qrToken,
        qrStatus: res.phase === 'checked_out' ? 'deactivated' : 'ready_checkout',
        booking: res.booking,
      });
      onScanned?.(res);
    } catch (err) {
      setError(err.message);
      inspectToken(inspected.qrToken);
    } finally {
      setActing(false);
    }
  };

  const b = inspected?.booking;

  return (
    <div className="form-stack">
      <div className="white-panel form-stack">
        <div>
          <h3 style={{ margin: 0 }}>Mobile Camera QR Scanner (Master Admin Only)</h3>
          <p className="field-hint" style={{ marginTop: 4 }}>
            Scan the member&apos;s room confirmation QR once to check in, and scan the same QR again at check-out. After check-out, the QR automatically deactivates.
          </p>
        </div>

        <Notice tone="error">{cameraError || error}</Notice>
        <Notice tone="success">{message}</Notice>

        <div className="btn-row">
          {!scanning ? (
            <button type="button" className="btn-primary-solid" style={{ width: 'auto' }} onClick={startCamera}>
              Open mobile camera scanner
            </button>
          ) : (
            <button type="button" className="btn-outline" onClick={stopCamera}>
              Stop camera
            </button>
          )}
          <label className="btn-outline" style={{ cursor: 'pointer', margin: 0 }}>
            <span>Scan from camera photo</span>
            <input type="file" accept="image/*" capture="environment" onChange={scanUploadedPhoto} hidden />
          </label>
        </div>

        {scanning && (
          <div style={{ position: 'relative', maxWidth: 460, borderRadius: 12, overflow: 'hidden', border: '2px solid var(--color-primary)', background: '#000' }}>
            <video ref={videoRef} playsInline muted style={{ width: '100%', display: 'block', maxHeight: 360, objectFit: 'cover' }} />
            <div
              style={{
                position: 'absolute', inset: '18%', border: '2px dashed rgba(194, 232, 255, 0.9)',
                borderRadius: 12, pointerEvents: 'none', boxShadow: '0 0 0 9999px rgba(1, 16, 37, 0.3)',
              }}
            />
          </div>
        )}
        <canvas ref={canvasRef} hidden />

        <form
          className="toolbar"
          style={{ marginBottom: 0 }}
          onSubmit={(e) => {
            e.preventDefault();
            inspectToken(manualInput);
          }}
        >
          <input
            className="text-input"
            style={{ flex: 1, minWidth: 220 }}
            aria-label="Or paste QR token / URL"
            placeholder="Or paste scanned QR URL / KEBSTAY-… token"
            value={manualInput}
            onChange={(e) => setManualInput(e.target.value)}
          />
          <button type="submit" className="btn-outline btn-sm" disabled={inspecting || !manualInput.trim()}>
            {inspecting ? 'Checking…' : 'Check QR'}
          </button>
        </form>
      </div>

      {b && (
        <div className="white-panel form-stack">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div>
              <h3 style={{ margin: 0 }}>{b.reference} — {b.applicantName}</h3>
              <small style={{ color: 'var(--text-muted)' }}>
                {b.memberNo ? `L.M. ${b.memberNo} · ` : ''}{b.applicantPhone}
              </small>
            </div>
            {inspected.qrStatus === 'ready_checkin' && <span className="badge badge-blue">Ready for Check-In</span>}
            {inspected.qrStatus === 'ready_checkout' && <span className="badge badge-green">Checked In · Ready for Check-Out</span>}
            {inspected.qrStatus === 'deactivated' && <span className="badge badge-gray">Checked Out · QR Deactivated</span>}
          </div>

          <div className="kv">
            <div>Rooms: <strong>{b.facilities.map((f) => f.name).join(', ')}</strong></div>
            <div>Booked stay: <strong>{formatDateTime(b.startsAt)}</strong> to <strong>{formatDateTime(b.endsAt)}</strong></div>
            <div>Total: <strong>{formatINR(b.totalAmountPaise)}</strong></div>
            <div>Paid: <strong>{formatINR(b.paidPaise)}</strong> · Balance: <strong>{formatINR(b.balancePaise)}</strong></div>
            {b.checkedInAt && <div>Checked in at: <strong>{formatDateTime(b.checkedInAt)}</strong></div>}
            {b.checkedOutAt && <div>Checked out at: <strong>{formatDateTime(b.checkedOutAt)}</strong></div>}
          </div>

          {inspected.qrStatus === 'deactivated' ? (
            <Notice tone="warn">This QR code has already been used for check-out and is permanently deactivated.</Notice>
          ) : inspected.qrStatus === 'not_confirmed' ? (
            <Notice tone="error">This booking is not an active confirmed room booking.</Notice>
          ) : (
            <div className="btn-row">
              {inspected.qrStatus === 'ready_checkin' && (
                <button type="button" className="btn-ok" disabled={acting} onClick={executeScan}>
                  {acting ? 'Recording Check-In…' : 'Confirm Check-In'}
                </button>
              )}
              {inspected.qrStatus === 'ready_checkout' && (
                <button type="button" className="btn-danger" disabled={acting} onClick={executeScan}>
                  {acting ? 'Recording Check-Out…' : 'Confirm Check-Out & Deactivate QR'}
                </button>
              )}
              <button
                type="button"
                className="btn-outline"
                onClick={() => {
                  setInspected(null);
                  setManualInput('');
                  setMessage('');
                  setError('');
                  startCamera();
                }}
              >
                Scan next QR
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
