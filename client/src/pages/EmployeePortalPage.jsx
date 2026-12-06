import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import {
  QrCode,
  CheckCircle2,
  AlertTriangle,
  LogOut,
  Clock,
  Calendar,
  Wifi,
  Building2,
  Palmtree,
  Plus,
  X,
  Megaphone,
  Check,
  Camera,
  Shield,
  Fingerprint,
  MapPin,
  ArrowRightLeft
} from 'lucide-react';
import api from '../api';
import CameraQrScanner from '../components/CameraQrScanner';
import { createDevicePasskey, isWebAuthnSupported } from '../utils/webauthn';

/**
 * Helper to request current GPS coordinates with high-accuracy first and indoor low-accuracy fallback.
 */
function captureCurrentGpsPosition() {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      return resolve({ latitude: null, longitude: null, status: 'unavailable' });
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          status: 'granted'
        });
      },
      (err) => {
        if (err?.code === 1) {
          // PERMISSION_DENIED
          return resolve({ latitude: null, longitude: null, status: 'denied' });
        }
        // Retry once with enableHighAccuracy: false (better indoors)
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            resolve({
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
              status: 'granted'
            });
          },
          () => {
            resolve({ latitude: null, longitude: null, status: 'unavailable' });
          },
          { enableHighAccuracy: false, timeout: 4000, maximumAge: 60000 }
        );
      },
      { enableHighAccuracy: true, timeout: 6000, maximumAge: 30000 }
    );
  });
}

export default function EmployeePortalPage({ session, onLogout, onRefreshSession }) {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const qrTokenFromUrl = searchParams.get('token');

  const employee = session?.employee;
  const company = employee?.companyId;

  const [scanState, setScanState] = useState(qrTokenFromUrl ? 'SCANNING' : 'IDLE'); // 'IDLE' | 'SCANNING' | 'SUCCESS' | 'ERROR'
  const [scanMessage, setScanMessage] = useState('');
  const [scanResultLog, setScanResultLog] = useState(null);

  const [myStatus, setMyStatus] = useState(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [manualQrInput, setManualQrInput] = useState('');
  const [onlineLoading, setOnlineLoading] = useState(false);
  const [showCameraScanner, setShowCameraScanner] = useState(false);
  const [initialCameraStream, setInitialCameraStream] = useState(null);
  const [openingCamera, setOpeningCamera] = useState(false);
  const [bindingPasskey, setBindingPasskey] = useState(false);

  // Explicit GPS permission & cached coordinates state
  const [gpsStatus, setGpsStatus] = useState('idle'); // 'idle' | 'requesting' | 'granted' | 'denied' | 'unavailable'
  const cachedGpsRef = useRef({ latitude: null, longitude: null, capturedAt: 0 });

  // Employee Announcements / Notifications Bar State
  const [announcements, setAnnouncements] = useState([]);
  const [unreadAnnCount, setUnreadAnnCount] = useState(0);

  // Self-Service Vacation Request Modal State
  const [showLeaveModal, setShowLeaveModal] = useState(false);
  const [leaveSubmitting, setLeaveSubmitting] = useState(false);
  const [leaveFeedback, setLeaveFeedback] = useState(null);
  const [leaveForm, setLeaveForm] = useState({
    type: 'Ücretli',
    durationType: 'Tam Gün',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date().toISOString().slice(0, 10),
    hoursCount: 2,
    description: ''
  });

  const fetchMyStatus = useCallback(async () => {
    try {
      const [statusRes, annRes] = await Promise.all([
        api.get('/attendance/my-status'),
        api.get('/announcements/my')
      ]);
      setMyStatus(statusRes.data);
      setAnnouncements(annRes.data?.announcements || []);
      setUnreadAnnCount(annRes.data?.unreadCount || 0);
    } catch (_) {
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  const handleMarkAnnouncementRead = async (annId) => {
    try {
      await api.patch(`/announcements/${annId}/read`);
      setAnnouncements((prev) =>
        prev.map((a) => (a._id === annId ? { ...a, isRead: true } : a))
      );
      setUnreadAnnCount((prev) => Math.max(0, prev - 1));
    } catch (_) {}
  };

  const requestGpsPermission = useCallback(async () => {
    setGpsStatus('requesting');
    const result = await captureCurrentGpsPosition();
    if (result.latitude !== null && result.longitude !== null) {
      cachedGpsRef.current = {
        latitude: result.latitude,
        longitude: result.longitude,
        capturedAt: Date.now()
      };
      setGpsStatus('granted');
      return result;
    }
    setGpsStatus(result.status || 'denied');
    return result;
  }, []);

  // Check current geolocation permission on mount (without blocking) & pre-warm GPS if already granted
  useEffect(() => {
    if (typeof navigator === 'undefined') return;
    if (navigator.permissions && typeof navigator.permissions.query === 'function') {
      navigator.permissions
        .query({ name: 'geolocation' })
        .then((perm) => {
          if (perm.state === 'granted') {
            requestGpsPermission();
          } else if (perm.state === 'denied') {
            setGpsStatus('denied');
          }
        })
        .catch(() => {});
    }
  }, [requestGpsPermission]);

  const handleOpenCameraClick = async () => {
    // 1. Trigger GPS location permission right inside the user tap gesture (critical for iOS Safari)
    if (gpsStatus !== 'granted') {
      requestGpsPermission();
    }

    // 2. Request camera stream directly inside the user click gesture so iOS Safari immediately shows the permission prompt
    if (navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') {
      setOpeningCamera(true);
      try {
        let stream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' } },
            audio: false
          });
        } catch (err) {
          if (err?.name === 'OverconstrainedError' || err?.name === 'NotFoundError') {
            stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
          } else {
            throw err;
          }
        }
        setInitialCameraStream(stream);
      } catch (_) {
        // Let CameraQrScanner display the detailed permission error & retry/photo fallback
        setInitialCameraStream(null);
      } finally {
        setOpeningCamera(false);
        setShowCameraScanner(true);
      }
    } else {
      setInitialCameraStream(null);
      setShowCameraScanner(true);
    }
  };

  const executeQrScan = useCallback(
    async (tokenToUse) => {
      setScanState('SCANNING');
      setScanMessage('');
      try {
        // Reuse recent cached GPS (< 60s old) or capture a fresh GPS reading now
        const cached = cachedGpsRef.current;
        let coords =
          cached.latitude !== null && Date.now() - cached.capturedAt < 60000
            ? { latitude: cached.latitude, longitude: cached.longitude }
            : await requestGpsPermission();

        const { data } = await api.post('/attendance/scan', {
          qrToken: tokenToUse,
          latitude: coords.latitude,
          longitude: coords.longitude
        });
        setScanState('SUCCESS');
        setScanMessage(data.message);
        setScanResultLog(data.log);
        fetchMyStatus();
        navigate('/m', { replace: true });
      } catch (err) {
        setScanState('ERROR');
        setScanMessage(
          err.response?.data?.message || 'QR kod doğrulanamadı. Lütfen Kiosk ekranındaki güncel kodu tekrar okutun.'
        );
        navigate('/m', { replace: true });
      }
    },
    [fetchMyStatus, navigate, requestGpsPermission]
  );

  useEffect(() => {
    fetchMyStatus();
  }, [fetchMyStatus]);

  useEffect(() => {
    if (qrTokenFromUrl) {
      executeQrScan(qrTokenFromUrl);
    }
  }, [qrTokenFromUrl, executeQrScan]);

  const handleOnlineCheck = async () => {
    setOnlineLoading(true);
    setScanMessage('');
    try {
      const { data } = await api.post('/attendance/online-check');
      setScanState('SUCCESS');
      setScanMessage(data.message);
      setScanResultLog(data.log);
      fetchMyStatus();
    } catch (err) {
      setScanState('ERROR');
      setScanMessage(err.response?.data?.message || 'Online giriş/çıkış yapılamadı.');
    } finally {
      setOnlineLoading(false);
    }
  };

  const handleManualTokenSubmit = (e) => {
    e.preventDefault();
    if (!manualQrInput.trim()) return;
    let extracted = manualQrInput.trim();
    try {
      if (extracted.includes('token=')) {
        const urlObj = new URL(extracted, window.location.origin);
        extracted = urlObj.searchParams.get('token') || extracted;
      }
    } catch (_) {}
    executeQrScan(extracted);
    setManualQrInput('');
  };

  const handleBindPasskeyNow = async () => {
    setBindingPasskey(true);
    setLeaveFeedback(null);
    try {
      const pk = await createDevicePasskey({
        username: employee?.username || 'personel',
        displayName: `${employee?.firstName || ''} ${employee?.lastName || ''}`.trim()
      });
      const { data } = await api.post('/auth/passkey/register', pk);
      setLeaveFeedback({ type: 'success', msg: data.message });
      fetchMyStatus();
      if (onRefreshSession) onRefreshSession();
    } catch (err) {
      setLeaveFeedback({
        type: 'error',
        msg: err.response?.data?.message || err.message || 'Cihaz kilidi eşleştirilemedi.'
      });
    } finally {
      setBindingPasskey(false);
    }
  };

  const handleApproveKvkkNow = async () => {
    try {
      const { data } = await api.post('/auth/kvkk-approve');
      setLeaveFeedback({ type: 'success', msg: data.message });
      fetchMyStatus();
    } catch (_) {}
  };

  const handleRequestLeaveSubmit = async (e) => {
    e.preventDefault();
    setLeaveSubmitting(true);
    setLeaveFeedback(null);
    try {
      const { data } = await api.post('/vacations/request', leaveForm);
      setLeaveFeedback({ type: 'success', msg: data.message });
      setShowLeaveModal(false);
      setLeaveForm({
        type: 'Ücretli',
        durationType: 'Tam Gün',
        startDate: new Date().toISOString().slice(0, 10),
        endDate: new Date().toISOString().slice(0, 10),
        hoursCount: 2,
        description: ''
      });
      fetchMyStatus();
    } catch (err) {
      setLeaveFeedback({
        type: 'error',
        msg: err.response?.data?.message || 'İzin talebi gönderilemedi.'
      });
    } finally {
      setLeaveSubmitting(false);
    }
  };

  const renderVacationStatusBadge = (vac) => {
    if (vac.status === 'PENDING') {
      return (
        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
          Onay Bekliyor
        </span>
      );
    }
    if (vac.status === 'PRE_APPROVED') {
      return (
        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
          Şube Müdürü Ön Onayladı
        </span>
      );
    }
    if (vac.status === 'REJECTED') {
      return (
        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-red-500/15 text-red-400 border border-red-500/30">
          Reddedildi
        </span>
      );
    }
    return (
      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
        Onaylandı
      </span>
    );
  };

  const isBranchManager = Boolean(myStatus?.isBranchManager || employee?.isBranchManager);
  const firstInToday = myStatus?.firstInToday;

  return (
    <div className="min-h-screen bg-discord-darkest text-gray-100 pb-12">
      {/* Mobile Header */}
      <header className="bg-discord-sidebar border-b border-gray-800 px-4 py-3.5 sticky top-0 z-20">
        <div className="max-w-lg mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/logo.jpg"
              alt="ekipçe"
              className="w-10 h-10 rounded-xl object-cover bg-white p-0.5 border border-indigo-500/30 shrink-0"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h1 className="text-sm font-bold text-white truncate">
                  {employee?.firstName} {employee?.lastName}
                </h1>
                {isBranchManager && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 shrink-0">
                    Şube Müdürü
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 text-xs text-gray-400 truncate">
                <Building2 className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                <span className="truncate">{company?.name || 'Şirket Personeli'}</span>
                <span>•</span>
                <span className="truncate">{employee?.role}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isBranchManager && (
              <button
                type="button"
                onClick={() => navigate('/panel')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-discord-blurple hover:bg-discord-blurpleHover text-white text-xs font-semibold shadow transition"
              >
                <Shield className="w-3.5 h-3.5" />
                <span>Şube Yönetim Paneli</span>
              </button>
            )}
            <button
              onClick={onLogout}
              className="p-2 rounded-xl bg-discord-card hover:bg-gray-800 text-gray-400 hover:text-red-400 border border-gray-800 transition"
              title="Çıkış Yap"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-lg mx-auto px-4 pt-5 space-y-5">
        {/* Active Temporary Cross-Branch Assignment Banner */}
        {myStatus?.activeTransfer && (
          <div className="bg-indigo-500/15 border border-indigo-500/40 rounded-2xl p-4 flex items-start gap-3">
            <ArrowRightLeft className="w-5 h-5 text-indigo-300 shrink-0 mt-0.5" />
            <div className="text-xs space-y-1">
              <div className="font-bold text-white flex items-center gap-2">
                <span>🔄 Geçici Şube Görevlendirmesi Aktif</span>
              </div>
              <p className="text-indigo-200 leading-relaxed">
                <strong>
                  {new Date(myStatus.activeTransfer.startDate).toLocaleDateString('tr-TR')} –{' '}
                  {new Date(myStatus.activeTransfer.endDate).toLocaleDateString('tr-TR')}
                </strong>{' '}
                tarihleri arasında <strong>{myStatus.activeTransfer.toCompanyName}</strong> şubesinde görevlendirildiniz. Bu tarihlerde QR giriş/çıkış işlemlerinizi{' '}
                <strong>{myStatus.activeTransfer.toCompanyName}</strong> Kiosk ekranından yapabilirsiniz.
              </p>
              {myStatus.activeTransfer.note && (
                <div className="text-[11px] text-indigo-300">
                  Not: {myStatus.activeTransfer.note}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Instant Scan Result Feedback Banner */}
        {scanState === 'SCANNING' && (
          <div className="bg-discord-sidebar border border-indigo-500/40 rounded-2xl p-6 text-center space-y-3">
            <div className="w-10 h-10 border-4 border-discord-blurple border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-sm font-semibold text-white">QR ve Konum Doğrulanıyor...</p>
          </div>
        )}

        {scanState === 'SUCCESS' && (
          <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl p-5 flex items-start gap-3.5">
            <CheckCircle2 className="w-7 h-7 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-bold text-white">İşlem Başarılı!</h2>
              <p className="text-xs text-emerald-200 mt-1">{scanMessage}</p>
              {scanResultLog && (
                <div className="flex flex-wrap items-center gap-1.5 mt-2">
                  <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300">
                    {scanResultLog.type === 'CHECK_IN' ? 'Mesai Girişi' : 'Mesai Çıkışı'} •{' '}
                    {scanResultLog.status === 'LATE' ? `Geç Kalındı (${scanResultLog.lateMinutes || 0} dk)` : 'Zamanında'}
                  </span>
                  {scanResultLog.gps?.verified && (
                    <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300">
                      📍 Konum Doğrulandı ({scanResultLog.gps.distanceMeters}m)
                    </span>
                  )}
                  {scanResultLog.gps?.flagged && (
                    <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300">
                      ⚠️ {scanResultLog.gps.flagReason}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {scanState === 'ERROR' && (
          <div className="bg-red-500/10 border border-red-500/30 rounded-2xl p-5 flex items-start gap-3.5">
            <AlertTriangle className="w-6 h-6 text-red-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-bold text-white">Yoklama İşlemi Tamamlanamadı</h2>
              <p className="text-xs text-red-200 mt-1 leading-relaxed">{scanMessage}</p>
            </div>
          </div>
        )}

        {leaveFeedback && (
          <div
            className={`p-4 rounded-2xl border text-xs flex items-center justify-between ${
              leaveFeedback.type === 'error'
                ? 'bg-red-500/10 border-red-500/30 text-red-200'
                : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
            }`}
          >
            <span>{leaveFeedback.msg}</span>
            <button onClick={() => setLeaveFeedback(null)} className="text-gray-400 hover:text-white">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Company Announcements */}
        {announcements.length > 0 && (
          <div className="bg-discord-sidebar border border-gray-800 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-gray-300 flex items-center gap-2">
                <Megaphone className="w-4 h-4 text-indigo-400" />
                Şirket Duyuruları & Bildirimler
              </h3>
              {unreadAnnCount > 0 && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-500 text-white">
                  {unreadAnnCount} Yeni
                </span>
              )}
            </div>

            <div className="space-y-2 max-h-56 overflow-y-auto">
              {announcements.map((ann) => (
                <div
                  key={ann._id}
                  className={`p-3 rounded-xl border text-xs space-y-1.5 ${
                    ann.priority === 'URGENT'
                      ? 'bg-red-500/10 border-red-500/40'
                      : 'bg-discord-card border-gray-800'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {ann.priority === 'URGENT' && (
                        <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-red-500 text-white">
                          Acil
                        </span>
                      )}
                      <span className="font-bold text-white">{ann.title}</span>
                    </div>
                    {!ann.isRead ? (
                      <button
                        type="button"
                        onClick={() => handleMarkAnnouncementRead(ann._id)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-discord-blurple hover:bg-discord-blurpleHover text-white text-[10px] font-semibold shrink-0"
                      >
                        <Check className="w-3 h-3" />
                        Okudum
                      </button>
                    ) : (
                      <span className="text-[10px] text-emerald-400 font-medium shrink-0">
                        ✓ Okundu
                      </span>
                    )}
                  </div>
                  <p className="text-gray-300 leading-relaxed whitespace-pre-line">
                    {ann.content}
                  </p>
                  <div className="text-[10px] text-gray-500">
                    {new Date(ann.createdAt).toLocaleDateString('tr-TR', {
                      day: '2-digit',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit'
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Current Live Status Card + Late Make-Up (Geç Kalma Telafisi) Indicator */}
        <div className="bg-discord-sidebar border border-gray-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-gray-400">
              Bugünkü Mesai Durumunuz
            </span>
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full ${
                myStatus?.currentlyIn
                  ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                  : 'bg-gray-800 text-gray-400'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  myStatus?.currentlyIn ? 'bg-emerald-400 animate-pulse' : 'bg-gray-500'
                }`}
              />
              {myStatus?.currentlyIn ? 'Mesai İçerisinde (Aktif)' : 'Mesai Dışında'}
            </span>
          </div>

          {firstInToday && (firstInToday.lateMinutes || 0) > 0 && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-center justify-between">
              <div>
                <div className="font-bold text-amber-300">
                  ⏱️ Geç Kalma Telafisi ({firstInToday.lateMinutes} dk gecikme)
                </div>
                <div className="text-[11px] text-gray-300 mt-0.5">
                  Bugünkü telafili çıkış saatiniz: <strong className="text-white font-mono">{firstInToday.requiredCheckOutTime}</strong>
                </div>
              </div>
            </div>
          )}

          {/* Online Check-in Button for 'Online' workMode employees */}
          {employee?.workMode === 'Online' && (
            <button
              type="button"
              onClick={handleOnlineCheck}
              disabled={onlineLoading}
              className={`w-full py-3 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 transition shadow-lg ${
                myStatus?.currentlyIn
                  ? 'bg-amber-600 hover:bg-amber-500 text-white'
                  : 'bg-emerald-600 hover:bg-emerald-500 text-white'
              }`}
            >
              <Wifi className="w-4 h-4" />
              {onlineLoading
                ? 'Kaydediliyor...'
                : myStatus?.currentlyIn
                ? 'Online Mesai Çıkışı Yap'
                : 'Online Mesai Girişi Yap'}
            </button>
          )}
        </div>

        {/* This Week's Shift Strip (Bu Haftaki Çalışma Planım) with Branch Tag */}
        {myStatus?.weeklySchedule?.length > 0 && (
          <div className="bg-discord-sidebar border border-gray-800 rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400 flex items-center gap-2">
                <Calendar className="w-4 h-4 text-indigo-400" />
                Bu Haftaki Vardiya & Şube Planım
              </h3>
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-discord-card text-gray-300 border border-gray-700">
                {myStatus.scheduleType === 'DYNAMIC' ? 'Dinamik Vardiya' : 'Sabit Mesai'}
              </span>
            </div>

            <div className="grid grid-cols-7 gap-1.5 text-center">
              {myStatus.weeklySchedule.map((day) => (
                <div
                  key={day.dateKey}
                  className={`p-2 rounded-xl border flex flex-col items-center justify-between ${
                    day.isToday
                      ? 'bg-discord-blurple/20 border-indigo-500 text-white'
                      : day.isTransferredDay
                      ? 'bg-indigo-500/10 border-indigo-500/40 text-indigo-200'
                      : day.isOffDay
                      ? 'bg-discord-darkest/60 border-gray-800 text-gray-500'
                      : 'bg-discord-card border-gray-800 text-gray-200'
                  }`}
                >
                  <span className="text-[10px] font-bold uppercase">{day.dayName}</span>
                  <span className="text-[10px] text-gray-400 my-0.5">{day.dayNum.split(' ')[0]}</span>
                  {day.isOffDay ? (
                    <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-gray-800 text-gray-400 mt-1">
                      OFF
                    </span>
                  ) : (
                    <div className="text-[9px] font-mono text-indigo-300 mt-1 leading-tight">
                      <div>{day.startTime}</div>
                      <div className="text-gray-500">{day.endTime}</div>
                    </div>
                  )}
                  {day.isTransferredDay && (
                    <span
                      title={day.branchName}
                      className="mt-1 text-[8px] font-bold px-1 py-0.5 rounded bg-indigo-500/30 text-indigo-200 truncate max-w-full"
                    >
                      🔄 {day.branchName}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Kiosk Camera QR Scanner & Manual Link Card */}
        <div className="bg-discord-sidebar border border-gray-800 rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <QrCode className="w-4 h-4 text-indigo-400 shrink-0" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400 truncate">
                Kiosk QR Kod Okutma (GPS Destekli)
              </h3>
            </div>
            {!showCameraScanner && (
              <button
                type="button"
                disabled={openingCamera}
                onClick={handleOpenCameraClick}
                className="whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-discord-blurple hover:bg-discord-blurpleHover disabled:opacity-60 text-white text-xs font-semibold transition"
              >
                <Camera className="w-3.5 h-3.5" />
                {openingCamera ? 'İzin İsteniyor...' : 'Kamerayı Aç'}
              </button>
            )}
          </div>

          {/* Explicit GPS Permission & Status Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-discord-card border border-gray-800 text-[11px]">
            <div className="flex items-center gap-1.5 text-gray-300">
              <MapPin
                className={`w-3.5 h-3.5 shrink-0 ${
                  gpsStatus === 'granted'
                    ? 'text-emerald-400'
                    : gpsStatus === 'denied'
                    ? 'text-red-400'
                    : 'text-amber-400'
                }`}
              />
              <span>
                {gpsStatus === 'granted'
                  ? 'GPS Konum İzni Aktif (Doğrulamaya Hazır)'
                  : gpsStatus === 'requesting'
                  ? 'Konum bilgisi alınıyor...'
                  : gpsStatus === 'denied'
                  ? 'Konum İzni Engelli (Tarayıcı ayarlarından açabilirsiniz)'
                  : 'QR okutmadan önce GPS konum izni vermeniz önerilir.'}
              </span>
            </div>
            {gpsStatus !== 'granted' && (
              <button
                type="button"
                onClick={requestGpsPermission}
                disabled={gpsStatus === 'requesting'}
                className="px-2.5 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 font-semibold transition shrink-0"
              >
                {gpsStatus === 'requesting' ? 'Alınıyor...' : '📍 Konum İzni Ver'}
              </button>
            )}
          </div>

          {showCameraScanner ? (
            <CameraQrScanner
              initialStream={initialCameraStream}
              onScanDetected={(token) => {
                setShowCameraScanner(false);
                setInitialCameraStream(null);
                executeQrScan(token);
              }}
              onClose={() => {
                setShowCameraScanner(false);
                setInitialCameraStream(null);
              }}
            />
          ) : (
            <p className="text-xs text-gray-400 leading-relaxed">
              İş yerine geldiğinizde <strong>Kamerayı Aç</strong> butonuna dokunarak Kiosk ekranındaki QR kodu okutabilirsiniz. Konum doğrulaması için telefonunuzun GPS servisini açık tutun.
            </p>
          )}

          <details className="pt-1 border-t border-gray-800/70 text-xs text-gray-400">
            <summary className="cursor-pointer hover:text-gray-200 select-none font-medium text-[11px]">
              Manuel Bağlantı / Anahtar İle Okut (Test)
            </summary>
            <form onSubmit={handleManualTokenSubmit} className="pt-2.5 flex gap-2">
              <input
                type="text"
                value={manualQrInput}
                onChange={(e) => setManualQrInput(e.target.value)}
                placeholder="Kiosk bağlantısını veya QR anahtarını yapıştırın..."
                className="flex-1 bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs text-white placeholder-gray-500 outline-none focus:border-discord-blurple"
              />
              <button
                type="submit"
                className="px-3.5 py-2 rounded-xl bg-discord-card hover:bg-gray-700 border border-gray-700 text-white text-xs font-semibold shrink-0 transition"
              >
                Okut
              </button>
            </form>
          </details>
        </div>

        {/* Annual Leave & Self-Service Vacation Request Card */}
        <div className="bg-discord-sidebar border border-gray-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400 flex items-center gap-2">
              <Palmtree className="w-4 h-4 text-emerald-400" />
              Yıllık İzin & İzin Taleplerim
            </h3>
            <button
              type="button"
              onClick={() => setShowLeaveModal(true)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-discord-blurple hover:bg-discord-blurpleHover text-white text-xs font-semibold transition"
            >
              <Plus className="w-3.5 h-3.5" />
              İzin Talebi Oluştur
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2.5 text-center">
            <div className="bg-discord-card p-3 rounded-xl border border-gray-800">
              <span className="text-[10px] text-gray-400">Toplam Hak</span>
              <div className="text-sm font-bold text-white mt-0.5">
                {myStatus?.annualLeaveTotal ?? 14} Gün
              </div>
            </div>
            <div className="bg-discord-card p-3 rounded-xl border border-gray-800">
              <span className="text-[10px] text-gray-400">Kullanılan</span>
              <div className="text-sm font-bold text-amber-400 mt-0.5">
                {myStatus?.annualLeaveUsed ?? 0} Gün
              </div>
            </div>
            <div className="bg-discord-card p-3 rounded-xl border border-gray-800">
              <span className="text-[10px] text-gray-400">Kalan İzin</span>
              <div className="text-sm font-bold text-emerald-400 mt-0.5">
                {myStatus?.annualLeaveRemaining ?? 14} Gün
              </div>
            </div>
          </div>

          {/* Employee's Vacation & Request List */}
          <div className="space-y-2 pt-1">
            {!myStatus?.vacations?.length ? (
              <p className="text-xs text-gray-500 text-center py-2">
                Henüz tanımlanmış bir izin veya izin talebiniz bulunmuyor.
              </p>
            ) : (
              myStatus.vacations.map((vac) => (
                <div
                  key={vac._id}
                  className="bg-discord-card px-3.5 py-2.5 rounded-xl border border-gray-800 flex items-center justify-between text-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-white">
                        {vac.type} İzin ({vac.daysCount} gün)
                      </span>
                      <span className="text-[10px] text-gray-500">
                        • {vac.createdBy === 'EMPLOYEE' ? 'Talebiniz' : 'Yönetici Ataması'}
                      </span>
                    </div>
                    <div className="text-[11px] text-gray-400 mt-0.5">
                      {new Date(vac.startDate).toLocaleDateString('tr-TR')} —{' '}
                      {new Date(vac.endDate).toLocaleDateString('tr-TR')}
                      {vac.description ? ` (${vac.description})` : ''}
                    </div>
                    {vac.moderatorNote && (
                      <div className="text-[11px] text-indigo-300 mt-0.5">
                        Yönetici Notu: {vac.moderatorNote}
                      </div>
                    )}
                  </div>
                  <div className="shrink-0">{renderVacationStatusBadge(vac)}</div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Device Passkey (FaceID / Fingerprint) & KVKK Security Card */}
        <div className="bg-discord-sidebar border border-gray-800 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400 flex items-center gap-2">
              <Fingerprint className="w-4 h-4 text-indigo-400" />
              Cihaz Kilidi (Parmak İzi / FaceID) & KVKK
            </h3>
            {myStatus?.hasPasskey ? (
              <span className="text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                ✓ Cihaz Eşleştirildi
              </span>
            ) : (
              <span className="text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                Eşleştirilmedi
              </span>
            )}
          </div>

          {myStatus?.hasPasskey ? (
            <p className="text-xs text-gray-300 leading-relaxed">
              Hesabınız <strong>{myStatus.passkeyDeviceName || 'Biyometrik Cihaz'}</strong> ile korunuyor. Başka bir cihazdan sizin adınıza giriş yapılamaz. Telefonunuzu değiştirdiğinizde yöneticinizden kilidi sıfırlamasını isteyebilirsiniz.
            </p>
          ) : (
            <div className="space-y-2.5">
              <p className="text-xs text-gray-400 leading-relaxed">
                Hesabınıza yalnızca kendi telefonunuzdan Parmak İzi veya FaceID ile giriş yapılabilmesi için cihazınızı eşleştirin:
              </p>
              {isWebAuthnSupported() && (
                <button
                  type="button"
                  onClick={handleBindPasskeyNow}
                  disabled={bindingPasskey}
                  className="w-full py-2.5 rounded-xl bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-500/40 text-indigo-200 text-xs font-semibold flex items-center justify-center gap-2 transition"
                >
                  <Fingerprint className="w-4 h-4" />
                  {bindingPasskey ? 'Parmak İzi / FaceID Doğrulanıyor...' : 'Bu Cihazı Parmak İzi / FaceID ile Eşleştir'}
                </button>
              )}
            </div>
          )}

          {!myStatus?.kvkkApprovedAt && (
            <div className="pt-2 border-t border-gray-800 flex items-center justify-between text-xs">
              <span className="text-gray-400">6698 Sayılı KVKK Aydınlatma Metni:</span>
              <button
                type="button"
                onClick={handleApproveKvkkNow}
                className="px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 font-semibold text-[11px]"
              >
                KVKK Metnini Onayla
              </button>
            </div>
          )}
        </div>

        {/* Recent Logs */}
        <div className="bg-discord-sidebar border border-gray-800 rounded-2xl p-5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-3 flex items-center gap-2">
            <Clock className="w-4 h-4 text-indigo-400" />
            Son Giriş / Çıkış Kayıtlarım
          </h3>

          {loadingStatus ? (
            <p className="text-xs text-gray-500 py-4 text-center">Yükleniyor...</p>
          ) : !myStatus?.recentLogs?.length ? (
            <p className="text-xs text-gray-500 py-4 text-center">Henüz yoklama kaydınız bulunmuyor.</p>
          ) : (
            <div className="space-y-2">
              {myStatus.recentLogs.map((log) => (
                <div
                  key={log._id}
                  className="flex items-center justify-between bg-discord-card px-3.5 py-2.5 rounded-xl border border-gray-800 text-xs"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        log.type === 'CHECK_IN' ? 'bg-emerald-400' : 'bg-amber-400'
                      }`}
                    />
                    <span className="font-semibold text-white">
                      {log.type === 'CHECK_IN' ? 'Giriş' : 'Çıkış'}
                    </span>
                    {log.companyId?.name && (
                      <span className="text-[10px] text-gray-400">({log.companyId.name})</span>
                    )}
                    {log.status === 'LATE' && (
                      <span className="text-[10px] px-2 py-0.5 rounded bg-red-500/15 text-red-400 font-medium">
                        Geç {log.lateMinutes ? `(${log.lateMinutes} dk)` : ''}
                      </span>
                    )}
                    {log.gps?.verified && (
                      <span className="text-[10px] text-emerald-400 flex items-center gap-0.5">
                        <MapPin className="w-3 h-3" />
                        {log.gps.distanceMeters}m
                      </span>
                    )}
                  </div>
                  <div className="text-gray-400 font-mono shrink-0">
                    {new Date(log.timestamp).toLocaleDateString('tr-TR', {
                      day: '2-digit',
                      month: 'short'
                    })}{' '}
                    •{' '}
                    {new Date(log.timestamp).toLocaleTimeString('tr-TR', {
                      hour: '2-digit',
                      minute: '2-digit'
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Subtle UxonIs Footer Credit */}
        <div className="pt-2 text-center text-xs text-gray-500">
          ekipçe • Made by{' '}
          <a
            href="https://company.uxonis.co/"
            target="_blank"
            rel="noopener noreferrer"
            className="text-gray-300 hover:text-white font-semibold no-underline transition-colors"
          >
            Uxonis
          </a>
        </div>
      </main>

      {/* MODAL: Employee Self-Service Vacation Request */}
      {showLeaveModal && (
        <div className="fixed inset-0 bg-black/75 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleRequestLeaveSubmit}
            className="w-full max-w-md bg-discord-sidebar border border-gray-800 rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-gray-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-white">Yeni İzin Talebi Oluştur</h3>
                <p className="text-[11px] text-gray-400">
                  Kalan Yıllık İzin Bakiyeniz: <strong>{myStatus?.annualLeaveRemaining ?? 14} Gün</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowLeaveModal(false)}
                className="text-gray-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-gray-400 mb-1">İzin Türü</label>
                <select
                  value={leaveForm.type}
                  onChange={(e) => setLeaveForm({ ...leaveForm, type: e.target.value })}
                  className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs text-white"
                >
                  <option value="Ücretli">Ücretli (Yıllık İzinden)</option>
                  <option value="Ücretsiz">Ücretsiz İzin</option>
                  <option value="Mazeret">Mazeret İzni</option>
                  <option value="Raporlu">Raporlu / İstirahat</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-gray-400 mb-1">Süre Tipi</label>
                <select
                  value={leaveForm.durationType}
                  onChange={(e) => setLeaveForm({ ...leaveForm, durationType: e.target.value })}
                  className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs text-white"
                >
                  <option value="Tam Gün">Tam Gün</option>
                  <option value="Saatlik">Saatlik</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-gray-400 mb-1">Başlangıç Tarihi</label>
                <input
                  type="date"
                  required
                  value={leaveForm.startDate}
                  onChange={(e) => setLeaveForm({ ...leaveForm, startDate: e.target.value })}
                  className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-gray-400 mb-1">Bitiş Tarihi</label>
                <input
                  type="date"
                  required
                  value={leaveForm.endDate}
                  onChange={(e) => setLeaveForm({ ...leaveForm, endDate: e.target.value })}
                  className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
            </div>

            {leaveForm.durationType === 'Saatlik' && (
              <div>
                <label className="block text-[11px] text-gray-400 mb-1">Kaç Saat?</label>
                <input
                  type="number"
                  min={1}
                  max={8}
                  value={leaveForm.hoursCount}
                  onChange={(e) => setLeaveForm({ ...leaveForm, hoursCount: Number(e.target.value) })}
                  className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
            )}

            <div>
              <label className="block text-[11px] text-gray-400 mb-1">Açıklama / Mazeret Notu</label>
              <input
                type="text"
                required
                placeholder="Örn: Yıllık izin talebi / Doktor randevusu..."
                value={leaveForm.description}
                onChange={(e) => setLeaveForm({ ...leaveForm, description: e.target.value })}
                className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs text-white"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowLeaveModal(false)}
                className="px-4 py-2 rounded-xl bg-gray-800 text-xs font-semibold text-gray-300"
              >
                İptal
              </button>
              <button
                type="submit"
                disabled={leaveSubmitting}
                className="px-5 py-2 rounded-xl bg-discord-blurple hover:bg-discord-blurpleHover text-xs font-semibold text-white"
              >
                {leaveSubmitting ? 'Gönderiliyor...' : 'Onaya Gönder'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
