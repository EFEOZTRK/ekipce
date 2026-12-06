import React, { useEffect, useRef, useState, useCallback } from 'react';
import jsQR from 'jsqr';
import { RefreshCw, X, Upload, AlertTriangle, Camera } from 'lucide-react';

/**
 * Extracts either the `token` query param from a `/scan?token=...` URL or returns raw QR string.
 */
function extractQrToken(rawText) {
  if (!rawText) return '';
  const trimmed = String(rawText).trim();
  try {
    if (trimmed.includes('token=')) {
      const urlObj = new URL(trimmed, window.location.origin);
      return urlObj.searchParams.get('token') || trimmed;
    }
  } catch (_) {
    const match = trimmed.match(/[?&]token=([^&]+)/);
    if (match && match[1]) return decodeURIComponent(match[1]);
  }
  return trimmed;
}

function describeCameraError(err) {
  const name = err?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Kamera izni reddedildi. Tarayıcı adres çubuğundaki kilit/ayar simgesinden (iPhone Safari: "aA" veya Ayarlar > Safari > Kamera) bu site için Kamera iznini açıp "Tekrar Dene" butonuna basın.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'Cihazınızda kullanılabilir bir kamera bulunamadı. Aşağıdaki "Fotoğraf Çek / Seç" butonunu kullanabilirsiniz.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Kamera şu anda başka bir uygulama tarafından kullanılıyor. Diğer uygulamaları kapatıp "Tekrar Dene" butonuna basın.';
  }
  return 'Kameraya ulaşılamadı. Lütfen tarayıcı kamera iznini onaylayın ya da aşağıdaki "Fotoğraf Çek / Seç" butonunu kullanın.';
}

export default function CameraQrScanner({ initialStream = null, onScanDetected, onClose }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const rafRef = useRef(null);
  const watchdogRef = useRef(null);
  const detectedRef = useRef(false);
  const consumedInitialRef = useRef(false);

  const [facingMode, setFacingMode] = useState('environment'); // 'environment' (back) | 'user' (front)
  const [cameraError, setCameraError] = useState('');
  const [starting, setStarting] = useState(true);

  const stopCamera = useCallback(() => {
    if (watchdogRef.current) {
      clearTimeout(watchdogRef.current);
      watchdogRef.current = null;
    }
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const handleDecodedValue = useCallback(
    (rawValue) => {
      if (detectedRef.current) return;
      const token = extractQrToken(rawValue);
      if (!token) return;
      detectedRef.current = true;
      stopCamera();
      onScanDetected(token);
    },
    [onScanDetected, stopCamera]
  );

  const scanVideoFrame = useCallback(() => {
    if (detectedRef.current) return;
    const video = videoRef.current;
    const canvas = canvasRef.current;

    if (video && canvas && video.readyState >= video.HAVE_CURRENT_DATA) {
      const width = video.videoWidth;
      const height = video.videoHeight;
      if (width > 0 && height > 0) {
        if (watchdogRef.current) {
          clearTimeout(watchdogRef.current);
          watchdogRef.current = null;
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(video, 0, 0, width, height);
        const imageData = ctx.getImageData(0, 0, width, height);
        const code = jsQR(imageData.data, imageData.width, imageData.height, {
          inversionAttempts: 'dontInvert'
        });

        if (code && code.data) {
          handleDecodedValue(code.data);
          return;
        }
      }
    }

    rafRef.current = requestAnimationFrame(scanVideoFrame);
  }, [handleDecodedValue]);

  const attachStreamToVideo = useCallback(
    async (stream) => {
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) return;

      video.srcObject = stream;
      video.muted = true;
      video.playsInline = true;
      video.setAttribute('playsinline', 'true');
      video.setAttribute('webkit-playsinline', 'true');
      video.setAttribute('muted', 'true');

      // Wait briefly for metadata on iOS Safari before calling play()
      await new Promise((resolve) => {
        if (video.readyState >= 1) {
          resolve();
          return;
        }
        const onLoaded = () => {
          video.removeEventListener('loadedmetadata', onLoaded);
          resolve();
        };
        video.addEventListener('loadedmetadata', onLoaded, { once: true });
        setTimeout(resolve, 1500);
      });

      try {
        await video.play();
      } catch (playErr) {
        console.warn('[CameraQrScanner:play]', playErr);
      }

      setStarting(false);
      rafRef.current = requestAnimationFrame(scanVideoFrame);

      // Watchdog: if no actual video frames appear after 5s, notify the user instead of staying blank
      watchdogRef.current = setTimeout(() => {
        if (videoRef.current && videoRef.current.videoWidth === 0 && !detectedRef.current) {
          setCameraError(
            'Kamera görüntüsü alınamadı. Lütfen "Tekrar Dene" butonuna dokunun veya aşağıdaki "Fotoğraf Çek / Seç" seçeneğiyle QR kodu okutun.'
          );
        }
      }, 5000);
    },
    [scanVideoFrame]
  );

  const startCamera = useCallback(
    async (forceFreshRequest = false) => {
      stopCamera();
      setCameraError('');
      setStarting(true);

      // Use pre-acquired stream from the user's button click gesture on first open (critical for iOS Safari)
      if (!forceFreshRequest && initialStream && !consumedInitialRef.current) {
        consumedInitialRef.current = true;
        await attachStreamToVideo(initialStream);
        return;
      }

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setStarting(false);
        setCameraError(
          'Tarayıcınız canlı kamera erişimini desteklemiyor veya güvenli bağlantı (HTTPS) gerekiyor. Aşağıdaki "Fotoğraf Çek / Seç" butonunu kullanabilirsiniz.'
        );
        return;
      }

      try {
        let stream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: facingMode } },
            audio: false
          });
        } catch (constraintErr) {
          // Fallback to simplest video constraint if facingMode ideal is rejected
          if (constraintErr?.name === 'OverconstrainedError' || constraintErr?.name === 'NotFoundError') {
            stream = await navigator.mediaDevices.getUserMedia({
              video: true,
              audio: false
            });
          } else {
            throw constraintErr;
          }
        }

        await attachStreamToVideo(stream);
      } catch (err) {
        setStarting(false);
        setCameraError(describeCameraError(err));
      }
    },
    [facingMode, initialStream, attachStreamToVideo, stopCamera]
  );

  useEffect(() => {
    startCamera(false);
    return () => stopCamera();
  }, [startCamera, stopCamera]);

  // Fallback: Decode QR from native camera photo capture or gallery image
  const handleFileCapture = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = canvasRef.current || document.createElement('canvas');
        // Downscale huge mobile camera photos so jsQR decodes fast and accurately
        const maxDim = 1200;
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          const ratio = Math.min(maxDim / w, maxDim / h);
          w = Math.round(w * ratio);
          h = Math.round(h * ratio);
        }
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        const imageData = ctx.getImageData(0, 0, w, h);
        const code = jsQR(imageData.data, imageData.width, imageData.height);
        if (code && code.data) {
          handleDecodedValue(code.data);
        } else {
          setCameraError('Çekilen fotoğrafta geçerli bir QR kod okunamadı. Lütfen QR kodu yakından ve net çekin.');
        }
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="bg-discord-card border border-indigo-500/40 rounded-2xl p-4 space-y-3 shadow-2xl">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
          <span className="text-xs font-bold uppercase tracking-wider text-white">
            Canlı Kamera QR Okuyucu
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              consumedInitialRef.current = true;
              setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'));
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-discord-sidebar hover:bg-gray-800 border border-gray-700 text-[11px] font-semibold text-gray-300"
            title="Ön / Arka Kamera Değiştir"
          >
            <RefreshCw className="w-3 h-3" />
            Kamera Çevir
          </button>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="p-1.5 rounded-lg bg-discord-sidebar hover:bg-gray-800 text-gray-400 hover:text-white border border-gray-700"
            title="Kamerayı Kapat"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Live Video Viewport */}
      <div className="relative w-full aspect-square max-h-72 bg-black rounded-2xl overflow-hidden border border-gray-800 flex items-center justify-center mx-auto">
        <video
          ref={videoRef}
          autoPlay
          muted
          playsInline
          className="w-full h-full object-cover"
        />
        <canvas ref={canvasRef} className="hidden" />

        {/* Animated QR Target Reticle */}
        {!cameraError && !starting && (
          <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
            <div className="w-48 h-48 rounded-2xl border-2 border-indigo-400/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)] relative">
              <div className="absolute -top-0.5 -left-0.5 w-6 h-6 border-t-4 border-l-4 border-emerald-400 rounded-tl-xl" />
              <div className="absolute -top-0.5 -right-0.5 w-6 h-6 border-t-4 border-r-4 border-emerald-400 rounded-tr-xl" />
              <div className="absolute -bottom-0.5 -left-0.5 w-6 h-6 border-b-4 border-l-4 border-emerald-400 rounded-bl-xl" />
              <div className="absolute -bottom-0.5 -right-0.5 w-6 h-6 border-b-4 border-r-4 border-emerald-400 rounded-br-xl" />
              <div className="w-full h-0.5 bg-emerald-400/80 animate-pulse absolute top-1/2" />
            </div>
          </div>
        )}

        {starting && (
          <div className="absolute inset-0 bg-discord-darkest/90 flex flex-col items-center justify-center gap-2 text-xs text-gray-300">
            <div className="w-8 h-8 border-4 border-discord-blurple border-t-transparent rounded-full animate-spin" />
            <span>Kamera izni bekleniyor...</span>
          </div>
        )}

        {cameraError && (
          <div className="absolute inset-0 bg-discord-darkest/95 p-5 flex flex-col items-center justify-center text-center gap-3">
            <AlertTriangle className="w-8 h-8 text-amber-400 shrink-0" />
            <p className="text-xs text-gray-300 leading-relaxed">{cameraError}</p>
            <button
              type="button"
              onClick={() => startCamera(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-discord-blurple hover:bg-discord-blurpleHover text-white text-xs font-semibold transition"
            >
              <Camera className="w-3.5 h-3.5" />
              Tekrar Dene (İzin İste)
            </button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <p className="text-[11px] text-gray-400">
          Kamerayı Kiosk ekranındaki QR koda tuttuğunuzda otomatik okunur.
        </p>

        {/* Native Mobile Camera Capture Fallback */}
        <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-discord-sidebar hover:bg-gray-800 border border-gray-700 text-xs font-semibold text-indigo-300 cursor-pointer transition">
          <Upload className="w-3.5 h-3.5" />
          <span>Fotoğraf Çek / Seç</span>
          <input
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleFileCapture}
            className="hidden"
          />
        </label>
      </div>
    </div>
  );
}
