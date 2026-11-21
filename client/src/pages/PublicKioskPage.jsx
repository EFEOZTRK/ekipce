import React, { useEffect, useState, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { QrCode, Clock, CheckCircle2, LogOut, RefreshCw, ShieldCheck, AlertCircle } from 'lucide-react';
import api from '../api';

export default function PublicKioskPage() {
  const { kioskToken } = useParams();
  const [kioskData, setKioskData] = useState(null);
  const [error, setError] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(30);
  const [nowTime, setNowTime] = useState(new Date());

  const fetchKioskQr = useCallback(async () => {
    try {
      const { data } = await api.get(`/companies/public/kiosk/${kioskToken}`);
      setKioskData(data);
      setSecondsLeft(data.rotationSeconds || 30);
      setError('');
    } catch (err) {
      setError(err.response?.data?.message || 'Kiosk bağlantısı yüklenemedi.');
    }
  }, [kioskToken]);

  useEffect(() => {
    fetchKioskQr();
  }, [fetchKioskQr]);

  useEffect(() => {
    const timer = setInterval(() => {
      setNowTime(new Date());
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          fetchKioskQr();
          return kioskData?.rotationSeconds || 30;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [fetchKioskQr, kioskData?.rotationSeconds]);

  if (error) {
    return (
      <div className="min-h-screen bg-discord-darkest flex items-center justify-center p-6 text-center">
        <div className="max-w-md bg-discord-sidebar border border-gray-800 rounded-2xl p-8 space-y-4">
          <AlertCircle className="w-12 h-12 text-red-400 mx-auto" />
          <h1 className="text-xl font-bold text-white">Kiosk Ekranı Başlatılamadı</h1>
          <p className="text-sm text-gray-400">{error}</p>
        </div>
      </div>
    );
  }

  if (!kioskData) {
    return (
      <div className="min-h-screen bg-discord-darkest flex items-center justify-center text-gray-400">
        Kiosk Ekranı Hazırlanıyor...
      </div>
    );
  }

  const scanUrl = `${window.location.origin}/scan?token=${encodeURIComponent(kioskData.qrToken)}`;
  const rotationTotal = kioskData.rotationSeconds || 30;
  const progressPct = Math.max(0, Math.min(100, (secondsLeft / rotationTotal) * 100));

  return (
    <div className="min-h-screen bg-discord-darkest text-white flex flex-col justify-between p-6 md:p-10 select-none">
      {/* Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-gray-800 pb-6">
        <div className="flex items-center gap-4">
          <img
            src="/logo.jpg"
            alt="ekipçe"
            className="w-14 h-14 rounded-2xl object-cover shadow-lg border border-indigo-500/30 bg-white p-0.5"
          />
          <div>
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
              <span className="text-xs font-semibold uppercase tracking-widest text-emerald-400">
                EKİPÇE CANLI KİOSK TERMİNALİ
              </span>
            </div>
            <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight mt-0.5">
              {kioskData.company?.name}
            </h1>
          </div>
        </div>

        {/* Live Digital Clock */}
        <div className="bg-discord-sidebar border border-gray-800 rounded-2xl px-6 py-3 flex items-center gap-4">
          <Clock className="w-7 h-7 text-indigo-400" />
          <div className="text-right">
            <div className="text-2xl md:text-3xl font-mono font-bold tracking-wider text-white">
              {nowTime.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </div>
            <div className="text-xs text-gray-400">
              {nowTime.toLocaleDateString('tr-TR', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
                year: 'numeric'
              })}
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="my-auto py-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center max-w-6xl mx-auto w-full">
        {/* Left: Dynamic Rotating QR Card */}
        <div className="lg:col-span-7 bg-discord-sidebar border border-gray-800 rounded-3xl p-8 flex flex-col items-center text-center shadow-2xl relative overflow-hidden">
          <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-indigo-500/10 border border-indigo-500/30 text-indigo-300 text-xs font-semibold mb-6">
            <ShieldCheck className="w-4 h-4" />
            Dinamik Şifreli QR Kod ({secondsLeft} sn içinde yenilenir)
          </div>

          <div className="bg-white p-6 rounded-3xl shadow-2xl border-4 border-indigo-500/30">
            <QRCodeSVG value={scanUrl} size={280} level="M" includeMargin={false} />
          </div>

          {/* Countdown Progress Bar */}
          <div className="w-full max-w-xs mt-6">
            <div className="h-2 w-full bg-gray-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-discord-blurple transition-all duration-1000 ease-linear"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-xs text-gray-400 mt-2">
              <span className="inline-flex items-center gap-1">
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                Otomatik Yenileme Aktif
              </span>
              <span className="font-mono font-semibold text-gray-200">{secondsLeft}s</span>
            </div>
          </div>

          <h2 className="text-xl font-bold text-white mt-6">
            Giriş veya Çıkış İçin Telefonunuzla Okutun
          </h2>
          <p className="text-sm text-gray-400 mt-1 max-w-md">
            Telefonunuzun kamerasını QR koda tutun. Açılan bağlantıda personel oturumunuzla anında giriş/çıkış kaydınız oluşturulur.
          </p>
        </div>

        {/* Right: Instructions & Today's Recent Scans */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-discord-sidebar border border-gray-800 rounded-2xl p-6">
            <h3 className="text-sm font-bold uppercase tracking-wider text-gray-400 mb-3">
              Mesai Saatleri Bilgisi
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-discord-card p-3.5 rounded-xl border border-gray-800">
                <span className="text-xs text-gray-400">Mesai Başlangıç</span>
                <div className="text-lg font-bold text-emerald-400 mt-0.5">
                  {kioskData.company?.shiftStartTime || '09:00'}
                </div>
              </div>
              <div className="bg-discord-card p-3.5 rounded-xl border border-gray-800">
                <span className="text-xs text-gray-400">Mesai Bitiş</span>
                <div className="text-lg font-bold text-indigo-400 mt-0.5">
                  {kioskData.company?.shiftEndTime || '18:00'}
                </div>
              </div>
            </div>
          </div>

          <div className="bg-discord-sidebar border border-gray-800 rounded-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-bold uppercase tracking-wider text-gray-400">
                Son Okutmalar (Bugün)
              </h3>
              <QrCode className="w-4 h-4 text-gray-500" />
            </div>

            {!kioskData.recentScans?.length ? (
              <div className="text-center py-8 text-xs text-gray-500">
                Bugün henüz QR okutma işlemi yapılmadı.
              </div>
            ) : (
              <div className="space-y-2.5">
                {kioskData.recentScans.map((scan) => (
                  <div
                    key={scan._id}
                    className="flex items-center justify-between bg-discord-card px-4 py-3 rounded-xl border border-gray-800"
                  >
                    <div className="flex items-center gap-3">
                      {scan.type === 'CHECK_IN' ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                      ) : (
                        <LogOut className="w-5 h-5 text-amber-400 shrink-0" />
                      )}
                      <div>
                        <div className="text-sm font-semibold text-white">{scan.employeeName}</div>
                        <div className="text-[11px] text-gray-400">{scan.role || 'Personel'}</div>
                      </div>
                    </div>
                    <div className="text-right">
                      <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                          scan.type === 'CHECK_IN'
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : 'bg-amber-500/15 text-amber-400'
                        }`}
                      >
                        {scan.type === 'CHECK_IN' ? 'Giriş' : 'Çıkış'}
                      </span>
                      <div className="text-xs font-mono text-gray-400 mt-1">
                        {new Date(scan.timestamp).toLocaleTimeString('tr-TR', {
                          hour: '2-digit',
                          minute: '2-digit'
                        })}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </main>

      <footer className="text-center text-xs text-gray-500 border-t border-gray-800 pt-4 flex flex-wrap items-center justify-center gap-2">
        <span>ekipçe Güvenli Kiosk Modu • Her {rotationTotal} saniyede bir kriptografik imza yenilenir</span>
        <span>•</span>
        <span>
          Made by{' '}
          <a
            href="https://company.uxonis.co/"
            target="_blank"
            rel="noopener noreferrer"
            className="text-gray-300 hover:text-white font-semibold no-underline transition-colors"
          >
            Uxonis
          </a>
        </span>
      </footer>
    </div>
  );
}

