import React, { useEffect, useState, useCallback } from 'react';
import {
  Megaphone,
  Send,
  Users,
  CheckSquare,
  Square,
  Trash2,
  AlertTriangle,
  Mail,
  CheckCircle2,
  Clock
} from 'lucide-react';
import api from '../api';

export default function AnnouncementsView({ company, employees, showNotice }) {
  const [announcements, setAnnouncements] = useState([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Form states
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [priority, setPriority] = useState('URGENT'); // 'NORMAL' | 'URGENT'
  const [sendToAll, setSendToAll] = useState(true);
  const [selectedIds, setSelectedIds] = useState([]);
  const [sendEmail, setSendEmail] = useState(true);

  const fetchAnnouncements = useCallback(async () => {
    if (!company?._id) return;
    setLoading(true);
    try {
      const { data } = await api.get(`/announcements?companyId=${company._id}`);
      setAnnouncements(data.announcements || []);
    } catch (_) {
    } finally {
      setLoading(false);
    }
  }, [company]);

  useEffect(() => {
    fetchAnnouncements();
  }, [fetchAnnouncements]);

  // Keep selectedIds synced when switching or loading employees
  useEffect(() => {
    if (sendToAll) {
      setSelectedIds(employees.map((e) => e._id));
    }
  }, [sendToAll, employees]);

  const toggleEmployeeSelection = (empId) => {
    setSendToAll(false);
    setSelectedIds((prev) =>
      prev.includes(empId) ? prev.filter((id) => id !== empId) : [...prev, empId]
    );
  };

  const handleSelectAll = () => {
    setSendToAll(true);
    setSelectedIds(employees.map((e) => e._id));
  };

  const handleClearSelection = () => {
    setSendToAll(false);
    setSelectedIds([]);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!company?._id) return;
    if (!sendToAll && selectedIds.length === 0) {
      showNotice('Lütfen duyurunun gönderileceği en az bir personel seçin.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const { data } = await api.post('/announcements', {
        companyId: company._id,
        title,
        content,
        priority,
        sendToAll,
        recipientIds: selectedIds,
        sendEmail
      });
      showNotice(data.message);
      setTitle('');
      setContent('');
      fetchAnnouncements();
    } catch (err) {
      showNotice(err.response?.data?.message || 'Duyuru gönderilemedi.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id) => {
    try {
      const { data } = await api.delete(`/announcements/${id}`);
      showNotice(data.message);
      setAnnouncements((prev) => prev.filter((a) => a._id !== id));
    } catch (err) {
      showNotice(err.response?.data?.message || 'Duyuru silinemedi.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-white">Şirket Duyuruları & Acil Bildirimler</h1>
        <p className="text-xs text-gray-400 mt-0.5">
          Tüm ekibe veya seçtiğiniz personellere önemli duyuruları (tatil, arıza, denetim vb.) hem e-posta hem de personel portalı üzerinden anında iletin.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Create Announcement & Select Recipients */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-6 bg-discord-sidebar border border-gray-800 rounded-2xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-gray-800 pb-3">
            <div className="flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-indigo-400" />
              <h2 className="text-sm font-bold text-white">Yeni Duyuru Oluştur</h2>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPriority('URGENT')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                  priority === 'URGENT'
                    ? 'bg-red-500/20 border-red-500/50 text-red-300'
                    : 'bg-discord-card border-gray-800 text-gray-400'
                }`}
              >
                Acil / Önemli
              </button>
              <button
                type="button"
                onClick={() => setPriority('NORMAL')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                  priority === 'NORMAL'
                    ? 'bg-discord-blurple border-indigo-400 text-white'
                    : 'bg-discord-card border-gray-800 text-gray-400'
                }`}
              >
                Normal
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase text-gray-400 mb-1.5">
              Duyuru Başlığı
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Örn: Yarın Su Kesintisi Nedeniyle Kapalıyız / Denetim Duyurusu"
              className="w-full bg-discord-darkest border border-gray-700 focus:border-discord-blurple rounded-xl px-3.5 py-2.5 text-xs text-white outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase text-gray-400 mb-1.5">
              Duyuru Mesajı
            </label>
            <textarea
              rows={4}
              required
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Personellere iletilecek detaylı açıklamayı buraya yazın..."
              className="w-full bg-discord-darkest border border-gray-700 focus:border-discord-blurple rounded-xl p-3.5 text-xs text-white outline-none resize-none leading-relaxed"
            />
          </div>

          {/* Recipient Checklist */}
          <div className="bg-discord-card border border-gray-800 rounded-xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-gray-300 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-indigo-400" />
                Gönderilecek Personeller ({selectedIds.length} / {employees.length})
              </span>
              <div className="flex items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={handleSelectAll}
                  className="text-indigo-400 hover:text-indigo-300 font-semibold"
                >
                  Tümünü Seç
                </button>
                <span className="text-gray-600">•</span>
                <button
                  type="button"
                  onClick={handleClearSelection}
                  className="text-gray-400 hover:text-gray-200"
                >
                  Temizle
                </button>
              </div>
            </div>

            <div className="max-h-44 overflow-y-auto divide-y divide-gray-800/60 pr-1">
              {!employees.length ? (
                <p className="text-xs text-gray-500 py-3 text-center">Aktif personel bulunmuyor.</p>
              ) : (
                employees.map((emp) => {
                  const checked = selectedIds.includes(emp._id);
                  return (
                    <div
                      key={emp._id}
                      onClick={() => toggleEmployeeSelection(emp._id)}
                      className="py-2 px-2 flex items-center justify-between rounded-lg hover:bg-discord-hover/50 cursor-pointer transition text-xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {checked ? (
                          <CheckSquare className="w-4 h-4 text-indigo-400 shrink-0" />
                        ) : (
                          <Square className="w-4 h-4 text-gray-500 shrink-0" />
                        )}
                        <div className="truncate">
                          <span className="font-semibold text-white">
                            {emp.firstName} {emp.lastName}
                          </span>
                          <span className="text-gray-400 ml-1.5">({emp.role})</span>
                        </div>
                      </div>
                      <span className="text-[11px] text-gray-500 truncate ml-2">{emp.email}</span>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Email Delivery Checkbox */}
          <label className="flex items-center gap-2.5 bg-discord-card px-3.5 py-2.5 rounded-xl border border-gray-800 cursor-pointer text-xs text-gray-200 select-none">
            <input
              type="checkbox"
              checked={sendEmail}
              onChange={(e) => setSendEmail(e.target.checked)}
              className="rounded accent-indigo-500"
            />
            <Mail className="w-4 h-4 text-indigo-400 shrink-0" />
            <span>
              Seçili personellere <strong>e-posta bildirimi</strong> de gönder (Portal duyurusuna ek olarak)
            </span>
          </label>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 rounded-xl bg-discord-blurple hover:bg-discord-blurpleHover disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-lg shadow-indigo-500/20 transition"
          >
            <Send className="w-3.5 h-3.5" />
            {submitting
              ? 'Duyuru Gönderiliyor...'
              : `Duyuruyu Yayınla ve Gönder (${selectedIds.length} Kişi)`}
          </button>
        </form>

        {/* Right Column: Sent Announcements History & Read Receipts */}
        <div className="lg:col-span-6 bg-discord-sidebar border border-gray-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-gray-800 pb-3">
            <h2 className="text-sm font-bold text-white">Gönderilen Duyurular</h2>
            <span className="text-xs text-gray-400">{announcements.length} Kayıt</span>
          </div>

          {loading ? (
            <p className="text-xs text-gray-400 py-8 text-center">Duyurular yükleniyor...</p>
          ) : !announcements.length ? (
            <p className="text-xs text-gray-500 py-10 text-center">
              Henüz gönderilmiş bir şirket duyurusu bulunmuyor.
            </p>
          ) : (
            <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
              {announcements.map((ann) => {
                const totalRecipients = ann.recipientIds?.length || 0;
                const readCount = ann.readBy?.length || 0;
                return (
                  <div
                    key={ann._id}
                    className={`p-4 rounded-xl border space-y-2 ${
                      ann.priority === 'URGENT'
                        ? 'bg-red-500/5 border-red-500/30'
                        : 'bg-discord-card border-gray-800'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                            ann.priority === 'URGENT'
                              ? 'bg-red-500/20 text-red-300 border border-red-500/30'
                              : 'bg-indigo-500/20 text-indigo-300'
                          }`}
                        >
                          {ann.priority === 'URGENT' ? 'Acil / Önemli' : 'Duyuru'}
                        </span>
                        <h3 className="text-sm font-bold text-white">{ann.title}</h3>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleDelete(ann._id)}
                        className="p-1 text-gray-500 hover:text-red-400 transition"
                        title="Duyuruyu Sil"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <p className="text-xs text-gray-300 whitespace-pre-line leading-relaxed">
                      {ann.content}
                    </p>

                    <div className="pt-2 border-t border-gray-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-400">
                      <div className="flex items-center gap-3">
                        <span className="inline-flex items-center gap-1">
                          <Users className="w-3.5 h-3.5 text-indigo-400" />
                          {ann.sendToAll ? `Tüm Ekip (${totalRecipients})` : `${totalRecipients} Seçili Personel`}
                        </span>
                        <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {readCount} / {totalRecipients} Portalda Okudu
                        </span>
                      </div>

                      <span className="inline-flex items-center gap-1 font-mono text-[10px] text-gray-500">
                        <Clock className="w-3 h-3" />
                        {new Date(ann.createdAt).toLocaleDateString('tr-TR', {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit'
                        })}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
