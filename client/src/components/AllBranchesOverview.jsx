import React, { useEffect, useState, useCallback } from 'react';
import {
  Building2,
  Users,
  CheckCircle2,
  AlertTriangle,
  Clock,
  MapPin,
  Mail,
  RefreshCw,
  ArrowRight,
  Palmtree,
  Bell
} from 'lucide-react';
import api from '../api';

export default function AllBranchesOverview({ onSelectBranch, showNotice }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [reportEnabled, setReportEnabled] = useState(true);
  const [reportTime, setReportTime] = useState('20:00');
  const [savingReportSettings, setSavingReportSettings] = useState(false);

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/companies/all-branches-overview');
      setData(res.data);
      if (res.data?.dailyReportSettings) {
        setReportEnabled(res.data.dailyReportSettings.enabled !== false);
        setReportTime(res.data.dailyReportSettings.sendTime || '20:00');
      }
    } catch (_) {
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  const handleSaveDailyReportSettings = async (e) => {
    e.preventDefault();
    setSavingReportSettings(true);
    try {
      const { data: resData } = await api.put('/auth/owner-settings', {
        dailyReportEnabled: reportEnabled,
        dailyReportSendTime: reportTime
      });
      if (showNotice) showNotice(resData.message);
    } catch (err) {
      if (showNotice) {
        showNotice(err.response?.data?.message || 'Rapor ayarları kaydedilemedi.', 'error');
      }
    } finally {
      setSavingReportSettings(false);
    }
  };

  const totals = data?.totals || {};
  const branches = data?.branches || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-400">
            Üst Yönetici (İşletme Sahibi) Genel Merkez Ekranı
          </span>
          <h1 className="text-xl font-bold text-white mt-0.5">
            Tüm Şubeler Genel Bakış & Karşılaştırma Raporu
          </h1>
          <p className="text-xs text-gray-400 mt-0.5">
            Tüm şubelerinizin bugünkü toplam personel devam durumu, şube karşılaştırma tablosu ve günlük otomatik e-posta rapor saati
          </p>
        </div>

        <button
          type="button"
          onClick={fetchOverview}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-discord-sidebar hover:bg-discord-hover border border-gray-700 text-xs font-semibold text-gray-200 transition"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Tüm Şubeleri Yenile
        </button>
      </div>

      {/* Top Executive KPI Cards Across All Branches */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
        <div className="bg-discord-sidebar border border-gray-800 rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-gray-400">
            <span>Toplam Şube</span>
            <Building2 className="w-4 h-4 text-indigo-400" />
          </div>
          <div className="text-2xl font-extrabold text-white mt-1.5">
            {totals.totalBranches ?? 0}
          </div>
          <span className="text-[11px] text-gray-500">Aktif işletme / şube</span>
        </div>

        <div className="bg-discord-sidebar border border-gray-800 rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-gray-400">
            <span>Toplam Personel</span>
            <Users className="w-4 h-4 text-sky-400" />
          </div>
          <div className="text-2xl font-extrabold text-sky-300 mt-1.5">
            {totals.totalEmployees ?? 0}
          </div>
          <span className="text-[11px] text-gray-500">Şu an içeride: {totals.currentlyInside ?? 0}</span>
        </div>

        <div className="bg-discord-sidebar border border-gray-800 rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-gray-400">
            <span>Bugün Gelen</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-2xl font-extrabold text-emerald-400 mt-1.5">
            {totals.presentToday ?? 0}
          </div>
          <span className="text-[11px] text-gray-500">Giriş yapan personel</span>
        </div>

        <div className="bg-discord-sidebar border border-gray-800 rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-gray-400">
            <span>Geç Kalanlar</span>
            <Clock className="w-4 h-4 text-red-400" />
          </div>
          <div className="text-2xl font-extrabold text-red-400 mt-1.5">
            {totals.lateToday ?? 0}
          </div>
          <span className="text-[11px] text-gray-500">Telafili çıkış zorunlu</span>
        </div>

        <div className="bg-discord-sidebar border border-gray-800 rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-gray-400">
            <span>İzinli / OFF</span>
            <Palmtree className="w-4 h-4 text-indigo-400" />
          </div>
          <div className="text-2xl font-extrabold text-indigo-300 mt-1.5">
            {totals.onLeaveToday ?? 0}
          </div>
          <span className="text-[11px] text-gray-500">Gelmeyen: {totals.absentToday ?? 0}</span>
        </div>

        <div className="bg-discord-sidebar border border-gray-800 rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-gray-400">
            <span>GPS / Onay Uyarı</span>
            <AlertTriangle className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-2xl font-extrabold text-amber-400 mt-1.5">
            {(totals.gpsFlaggedToday || 0) + (totals.pendingVacations || 0) + (totals.pendingShifts || 0)}
          </div>
          <span className="text-[11px] text-gray-500">
            GPS: {totals.gpsFlaggedToday ?? 0} • Onay: {(totals.pendingVacations || 0) + (totals.pendingShifts || 0)}
          </span>
        </div>
      </div>

      {/* Branch Comparison Table */}
      <div className="bg-discord-sidebar border border-gray-800 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-800 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-white">Şube Bazlı Performans & Yoklama Karşılaştırması</h3>
            <p className="text-xs text-gray-400">
              Herhangi bir şubeye tıklayarak doğrudan o şubenin detaylı yönetim paneline geçebilirsiniz.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-gray-800 text-gray-400 bg-discord-card whitespace-nowrap">
                <th className="py-3.5 px-4">Şube Adı</th>
                <th className="py-3.5 px-4">Personel</th>
                <th className="py-3.5 px-4">Bugün Gelen / İçeride</th>
                <th className="py-3.5 px-4">Geç Kalan</th>
                <th className="py-3.5 px-4">İzinli / Gelmeyen</th>
                <th className="py-3.5 px-4">GPS Doğrulama</th>
                <th className="py-3.5 px-4">Bekleyen Onaylar</th>
                <th className="py-3.5 px-4">Devam Oranı</th>
                <th className="py-3.5 px-4 text-right">Şubeye Git</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800/60">
              {loading ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-gray-400">
                    Şube verileri yükleniyor...
                  </td>
                </tr>
              ) : !branches.length ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-gray-500">
                    Henüz kayıtlı şube bulunmuyor.
                  </td>
                </tr>
              ) : (
                branches.map((b) => {
                  const pendingCount = (b.pendingVacations || 0) + (b.pendingShifts > 0 ? 1 : 0);
                  return (
                    <tr
                      key={b._id}
                      onClick={() => onSelectBranch && onSelectBranch(b._id)}
                      className="hover:bg-discord-hover/50 cursor-pointer transition"
                    >
                      <td className="py-3.5 px-4 font-bold text-white">
                        <div className="flex items-center gap-2">
                          <span>{b.name}</span>
                          {b.transferredInCount > 0 && (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                              +{b.transferredInCount} Geçici Görevli
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-semibold text-gray-200">
                        {b.totalEmployees} Kişi
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="font-bold text-emerald-400">{b.presentToday} Gelen</span>
                        <span className="text-gray-400 ml-1.5">({b.currentlyInside} içeride)</span>
                      </td>
                      <td className="py-3.5 px-4">
                        {b.lateToday > 0 ? (
                          <span className="font-bold text-red-400">{b.lateToday} Kişi</span>
                        ) : (
                          <span className="text-gray-500">0</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="text-indigo-300 font-semibold">{b.onLeaveToday} İzinli</span>
                        <span className="text-gray-500 mx-1">•</span>
                        <span className={b.absentToday > 0 ? 'text-amber-400 font-semibold' : 'text-gray-500'}>
                          {b.absentToday} Gelmeyen
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        {b.locationEnabled ? (
                          <div className="flex items-center gap-1.5">
                            <span className="text-emerald-400 flex items-center gap-1 font-medium">
                              <MapPin className="w-3.5 h-3.5" />
                              Aktif ({b.radiusMeters}m)
                            </span>
                            {b.gpsFlaggedToday > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-red-500/20 text-red-300 text-[10px] font-bold">
                                ⚠️ {b.gpsFlaggedToday} Uyarı
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-gray-500">Kapalı</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        {pendingCount > 0 ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {b.pendingVacations > 0 && (
                              <span className="px-2 py-0.5 rounded-full bg-red-500 text-white text-[10px] font-bold">
                                {b.pendingVacations} İzin Onayı
                              </span>
                            )}
                            {b.pendingShifts > 0 && (
                              <span className="px-2 py-0.5 rounded-full bg-amber-500 text-gray-950 text-[10px] font-bold">
                                Vardiya Onayı ({b.pendingShifts})
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-gray-500">Bekleyen Yok</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2">
                          <div className="w-16 h-2 rounded-full bg-gray-800 overflow-hidden">
                            <div
                              className="h-full bg-emerald-500 rounded-full"
                              style={{ width: `${Math.min(100, b.attendanceRate || 0)}%` }}
                            />
                          </div>
                          <span className="font-mono font-bold text-gray-200">%{b.attendanceRate}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (onSelectBranch) onSelectBranch(b._id);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-discord-card hover:bg-discord-blurple text-gray-200 hover:text-white border border-gray-700 text-[11px] font-semibold transition"
                        >
                          <span>Yönet</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Owner Account-Wide Daily Attendance Report Email Settings Card */}
      <form
        onSubmit={handleSaveDailyReportSettings}
        className="bg-discord-sidebar border border-gray-800 rounded-2xl p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Mail className="w-5 h-5 text-indigo-400" />
            <div>
              <h3 className="text-sm font-bold text-white">
                Günlük Tüm Şubeler Personel Devam Raporu (E-posta Bildirimi)
              </h3>
              <p className="text-xs text-gray-400">
                Seçtiğiniz saatte tüm şubelerinizin günlük giriş, geç kalma, izin ve eksik çıkış özeti yönetici e-posta adresinize otomatik gönderilir.
              </p>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold text-gray-200">
            <input
              type="checkbox"
              checked={reportEnabled}
              onChange={(e) => setReportEnabled(e.target.checked)}
              className="w-4 h-4 accent-indigo-500 rounded"
            />
            <span>Günlük E-posta Raporu Aktif</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-gray-800">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-amber-400" />
            <span className="text-xs text-gray-300 font-medium">Günlük Gönderim Saati:</span>
            <input
              type="time"
              value={reportTime}
              onChange={(e) => setReportTime(e.target.value)}
              className="bg-discord-darkest border border-gray-700 rounded-xl px-3 py-1.5 text-xs font-mono text-white"
            />
          </div>

          <button
            type="submit"
            disabled={savingReportSettings}
            className="px-4 py-2 rounded-xl bg-discord-blurple hover:bg-discord-blurpleHover text-white text-xs font-semibold transition"
          >
            {savingReportSettings ? 'Kaydediliyor...' : 'Rapor Saatini Kaydet'}
          </button>
        </div>
      </form>
    </div>
  );
}
