import React, { useEffect, useState, useCallback } from 'react';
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
  Camera
} from 'lucide-react';
import api from '../api';
import CameraQrScanner from '../components/CameraQrScanner';

export default function EmployeePortalPage({ session, onLogout }) {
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

  const executeQrScan = useCallback(
    async (tokenToUse) => {
      setScanState('SCANNING');
      setScanMessage('');
      try {
        const { data } = await api.post('/attendance/scan', { qrToken: tokenToUse });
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
    [fetchMyStatus, navigate]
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

  return (
    <div className="min-h-screen bg-discord-darkest text-gray-100 pb-12">
      {/* Mobile Header */}
      <header className="bg-discord-sidebar border-b border-gray-800 px-4 py-3.5 sticky top-0 z-20">
        <div className="max-w-lg mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img
              src="/logo.jpg"
              alt="ekipçe"
              className="w-10 h-10 rounded-xl object-cover bg-white p-0.5 border border-indigo-500/30 shrink-0"
            />
            <div>
              <h1 className="text-sm font-bold text-white">
                {employee?.firstName} {employee?.lastName}
              </h1>
              <div className="flex items-center gap-1.5 text-xs text-gray-400">
                <Building2 className="w-3.5 h-3.5 text-indigo-400" />
                <span>{company?.name || 'Şirket Personeli'}</span>
                <span>•</span>
                <span>{employee?.role}</span>
              </div>
            </div>
          </div>

          <button
            onClick={onLogout}
            className="p-2 rounded-xl bg-discord-card hover:bg-gray-800 text-gray-400 hover:text-red-400 border border-gray-800 transition"
            title="Çıkış Yap"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      <main className="max-w-lg mx-auto px-4 pt-5 space-y-5">
        {/* Instant Scan Result Feedback Banner */}
        {scanState === 'SCANNING' && (
          <div className="bg-discord-sidebar border border-indigo-500/40 rounded-2xl p-6 text-center space-y-3">
            <div className="w-10 h-10 border-4 border-discord-blurple border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-sm font-semibold text-white">QR Yoklama Kaydediliyor...</p>
          </div>
        )}

        {scanState === 'SUCCESS' && (
          <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl p-5 flex items-start gap-3.5">
            <CheckCircle2 className="w-7 h-7 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-bold text-white">İşlem Başarılı!</h2>
              <p className="text-xs text-emerald-200 mt-1">{scanMessage}</p>
              {scanResultLog && (
                <span className="inline-block mt-2 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300">
                  {scanResultLog.type === 'CHECK_IN' ? 'Mesai Girişi' : 'Mesai Çıkışı'} •{' '}
                  {scanResultLog.status === 'LATE' ? 'Geç Kalındı' : 'Zamanında'}
                </span>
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

        {/* Current Live Status Card */}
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

        {/* Current Live Status Card */}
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

        {/* This Week's Shift Strip (Bu Haftaki Çalışma Planım) */}
        {myStatus?.weeklySchedule?.length > 0 && (
          <div className="bg-discord-sidebar border border-gray-800 rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400 flex items-center gap-2">
                <Calendar className="w-4 h-4 text-indigo-400" />
                Bu Haftaki Vardiya & Çalışma Planım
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
                </div>
              ))}
            </div>
          </div>
        )}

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

        {/* Kiosk Camera QR Scanner & Manual Link Card */}
        <div className="bg-discord-sidebar border border-gray-800 rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <QrCode className="w-4 h-4 text-indigo-400 shrink-0" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400 truncate">
                Kiosk QR Kod Okutma
              </h3>
            </div>
            {!showCameraScanner && (
              <button
                type="button"
                onClick={() => setShowCameraScanner(true)}
                className="whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-discord-blurple hover:bg-discord-blurpleHover text-white text-xs font-semibold transition"
              >
                <Camera className="w-3.5 h-3.5" />
                Kamerayı Aç
              </button>
            )}
          </div>

          {showCameraScanner ? (
            <CameraQrScanner
              onScanDetected={(token) => {
                setShowCameraScanner(false);
                executeQrScan(token);
              }}
              onClose={() => setShowCameraScanner(false)}
            />
          ) : (
            <p className="text-xs text-gray-400 leading-relaxed">
              İş yerine geldiğinizde <strong>Kamerayı Aç</strong> butonuna dokunarak Kiosk ekranındaki QR kodu okutabilirsiniz.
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
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        log.type === 'CHECK_IN' ? 'bg-emerald-400' : 'bg-amber-400'
                      }`}
                    />
                    <span className="font-semibold text-white">
                      {log.type === 'CHECK_IN' ? 'Giriş' : 'Çıkış'}
                    </span>
                    {log.status === 'LATE' && (
                      <span className="text-[10px] px-2 py-0.5 rounded bg-red-500/15 text-red-400 font-medium">
                        Geç
                      </span>
                    )}
                  </div>
                  <div className="text-gray-400 font-mono">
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
                  <option value="Ücretsiz">Ücretsiz (Acil / Mazeret)</option>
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
