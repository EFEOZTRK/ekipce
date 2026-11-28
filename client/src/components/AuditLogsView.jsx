import React, { useEffect, useState, useCallback } from 'react';
import { Shield, Search, RefreshCw, Filter, Building2, UserCheck } from 'lucide-react';
import api from '../api';

const ACTION_LABELS = {
  COMPANY_CREATED: { label: 'Yeni Şube Oluşturuldu', color: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  COMPANY_SETTINGS_UPDATED: { label: 'Şube & GPS Ayarları Güncellendi', color: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30' },
  EMPLOYEE_CREATED: { label: 'Yeni Personel Eklendi', color: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  EMPLOYEE_UPDATED: { label: 'Personel Bilgisi Güncellendi', color: 'bg-sky-500/15 text-sky-300 border-sky-500/30' },
  BRANCH_MANAGER_TOGGLED: { label: 'Şube Müdürü Yetkisi Değiştirildi', color: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  PASSKEY_RESET: { label: 'Parmak İzi / FaceID Kilidi Sıfırlandı', color: 'bg-purple-500/15 text-purple-300 border-purple-500/30' },
  BRANCH_TRANSFER_CREATED: { label: 'Geçici Şube Görevlendirmesi', color: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30' },
  BRANCH_TRANSFER_DELETED: { label: 'Geçici Görevlendirme İptal Edildi', color: 'bg-gray-800 text-gray-300 border-gray-700' },
  EMPLOYEE_ARCHIVED: { label: 'Personel Arşive Taşındı', color: 'bg-red-500/15 text-red-300 border-red-500/30' },
  EMPLOYEE_RESTORED: { label: 'Personel Arşivden Geri Yüklendi', color: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  VACATION_CREATED: { label: 'Manuel İzin Tanımlandı', color: 'bg-teal-500/15 text-teal-300 border-teal-500/30' },
  VACATION_PRE_APPROVED: { label: 'İzin Ön Onayı (Şube Müdürü)', color: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  VACATION_APPROVED: { label: 'İzin Nihai Onayı (İşletme Sahibi)', color: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  VACATION_REJECTED: { label: 'İzin Talebi Reddedildi', color: 'bg-red-500/15 text-red-300 border-red-500/30' },
  VACATION_DELETED: { label: 'İzin Kaydı Silindi', color: 'bg-red-500/15 text-red-300 border-red-500/30' },
  SHIFTS_UPDATED: { label: 'Haftalık Mesai Güncellendi', color: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30' },
  SHIFTS_SUBMITTED_FOR_APPROVAL: { label: 'Mesai Planı Onaya Gönderildi', color: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  SHIFTS_APPROVED: { label: 'Mesai Planı Onaylandı', color: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  SHIFTS_REJECTED: { label: 'Mesai Planı Reddedildi', color: 'bg-red-500/15 text-red-300 border-red-500/30' },
  SHIFTS_COPIED_WEEK: { label: 'Geçen Hafta Vardiyası Kopyalandı', color: 'bg-sky-500/15 text-sky-300 border-sky-500/30' },
  MANUAL_ATTENDANCE_ADDED: { label: 'Manuel Giriş/Çıkış Eklendi', color: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  ANNOUNCEMENT_CREATED: { label: 'Duyuru Yayınlandı', color: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30' },
  ANNOUNCEMENT_DELETED: { label: 'Duyuru Silindi', color: 'bg-gray-800 text-gray-300 border-gray-700' }
};

export default function AuditLogsView({ companies = [], selectedCompany }) {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [companyFilter, setCompanyFilter] = useState('ALL');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [search, setSearch] = useState('');

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (companyFilter !== 'ALL') params.set('companyId', companyFilter);
      if (roleFilter !== 'ALL') params.set('actorRole', roleFilter);
      if (search.trim()) params.set('search', search.trim());

      const { data } = await api.get(`/audit-logs?${params.toString()}`);
      setLogs(data.logs || []);
    } catch (_) {
    } finally {
      setLoading(false);
    }
  }, [companyFilter, roleFilter, search]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-400">
            Yalnızca İşletme Sahibi Görebilir (Audit Log)
          </span>
          <h1 className="text-xl font-bold text-white mt-0.5">
            Sistem İşlem Kayıtları & Yönetici Denetim Geçmişi
          </h1>
          <p className="text-xs text-gray-400 mt-0.5">
            İşletme Sahibi ve Şube Müdürleri tarafından yapılan tüm personel, vardiya, izin, manuel yoklama ve ayar işlemlerinin tarih/saat bazlı kayıtları
          </p>
        </div>

        <button
          type="button"
          onClick={fetchLogs}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-discord-sidebar hover:bg-discord-hover border border-gray-700 text-xs font-semibold text-gray-200 transition"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Kayıtları Yenile
        </button>
      </div>

      {/* Filter Bar */}
      <div className="bg-discord-sidebar border border-gray-800 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="block text-[11px] font-semibold uppercase text-gray-400 mb-1 flex items-center gap-1">
            <Building2 className="w-3.5 h-3.5 text-indigo-400" />
            Şube Filtresi
          </label>
          <select
            value={companyFilter}
            onChange={(e) => setCompanyFilter(e.target.value)}
            className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs text-white"
          >
            <option value="ALL">Tüm Şubeler</option>
            {companies.map((c) => (
              <option key={c._id} value={c._id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold uppercase text-gray-400 mb-1 flex items-center gap-1">
            <UserCheck className="w-3.5 h-3.5 text-amber-400" />
            İşlemi Yapan Rol
          </label>
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs text-white"
          >
            <option value="ALL">Tümü (İşletme Sahibi + Şube Müdürü)</option>
            <option value="MODERATOR">İşletme Sahibi (Ana Yönetici)</option>
            <option value="BRANCH_MANAGER">Şube Müdürü</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold uppercase text-gray-400 mb-1 flex items-center gap-1">
            <Search className="w-3.5 h-3.5 text-gray-400" />
            Personel veya İşlem Ara
          </label>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Personel adı, şube veya işlem ara..."
            className="w-full bg-discord-darkest border border-gray-700 rounded-xl px-3 py-2 text-xs text-white placeholder-gray-500 outline-none"
          />
        </div>
      </div>

      {/* Audit Logs Table */}
      <div className="bg-discord-sidebar border border-gray-800 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-gray-800 text-gray-400 bg-discord-card whitespace-nowrap">
                <th className="py-3.5 px-4">Tarih & Saat</th>
                <th className="py-3.5 px-4">Şube</th>
                <th className="py-3.5 px-4">İşlemi Yapan Hesap</th>
                <th className="py-3.5 px-4">İşlem Türü</th>
                <th className="py-3.5 px-4">İlgili Kişi / Hedef</th>
                <th className="py-3.5 px-4">İşlem Özeti</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800/60">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-gray-400">
                    İşlem kayıtları yükleniyor...
                  </td>
                </tr>
              ) : !logs.length ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-gray-500">
                    Seçilen kriterlere uygun işlem kaydı bulunamadı.
                  </td>
                </tr>
              ) : (
                logs.map((log) => {
                  const meta = ACTION_LABELS[log.actionType] || {
                    label: log.actionType,
                    color: 'bg-gray-800 text-gray-300 border-gray-700'
                  };
                  return (
                    <tr key={log._id} className="hover:bg-discord-hover/40">
                      <td className="py-3 px-4 font-mono text-gray-300 whitespace-nowrap">
                        {new Date(log.createdAt).toLocaleDateString('tr-TR', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric'
                        })}{' '}
                        •{' '}
                        {new Date(log.createdAt).toLocaleTimeString('tr-TR', {
                          hour: '2-digit',
                          minute: '2-digit'
                        })}
                      </td>
                      <td className="py-3 px-4 font-semibold text-white whitespace-nowrap">
                        {log.companyName || '—'}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-gray-200">{log.actorName}</span>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              log.actorRole === 'MODERATOR'
                                ? 'bg-indigo-500/20 text-indigo-300'
                                : 'bg-amber-500/20 text-amber-300'
                            }`}
                          >
                            {log.actorRole === 'MODERATOR' ? 'İşletme Sahibi' : 'Şube Müdürü'}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-block text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${meta.color}`}
                        >
                          {meta.label}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-medium text-gray-200 whitespace-nowrap">
                        {log.targetName || '—'}
                      </td>
                      <td className="py-3 px-4 text-gray-300 leading-relaxed min-w-[260px]">
                        {log.summary}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
