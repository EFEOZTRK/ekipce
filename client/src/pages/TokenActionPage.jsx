import React, { useEffect, useState } from 'react';
import { useSearchParams, useNavigate, Link } from 'react-router-dom';
import {
  CheckCircle2,
  AlertTriangle,
  Lock,
  ArrowRight,
  ShieldAlert,
  Fingerprint,
  FileText,
  X
} from 'lucide-react';
import api, { saveAuthToken } from '../api';
import { createDevicePasskey, isWebAuthnSupported } from '../utils/webauthn';

export default function TokenActionPage({ mode, onAuthSuccess }) {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const token = searchParams.get('token') || '';
  const accountType = searchParams.get('type') || 'EMPLOYEE';

  const [status, setStatus] = useState('LOADING'); // 'LOADING' | 'READY' | 'SUCCESS' | 'ERROR'
  const [message, setMessage] = useState('');
  const [employeeInfo, setEmployeeInfo] = useState(null);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [kvkkApproved, setKvkkApproved] = useState(false);
  const [showKvkkModal, setShowKvkkModal] = useState(false);
  const [passkeyData, setPasskeyData] = useState(null);
  const [registeringPasskey, setRegisteringPasskey] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!token) {
      setStatus('ERROR');
      setMessage('Bağlantı anahtarı (token) bulunamadı veya geçersiz.');
      return;
    }

    if (mode === 'VERIFY_EMAIL') {
      api
        .post('/auth/verify-email', { token })
        .then(({ data }) => {
          saveAuthToken(data.token);
          if (onAuthSuccess) onAuthSuccess(data);
          setStatus('SUCCESS');
          setMessage(data.message || 'E-posta adresiniz doğrulandı!');
          setTimeout(() => navigate('/panel', { replace: true }), 1800);
        })
        .catch((err) => {
          setStatus('ERROR');
          setMessage(err.response?.data?.message || 'Doğrulama bağlantısı geçersiz veya süresi dolmuş.');
        });
    } else if (mode === 'SET_EMPLOYEE_PASSWORD') {
      api
        .get(`/auth/verify-invite?token=${encodeURIComponent(token)}`)
        .then(({ data }) => {
          setEmployeeInfo(data.employee);
          setStatus('READY');
        })
        .catch((err) => {
          setStatus('ERROR');
          setMessage(
            err.response?.data?.message ||
              'Bu davet bağlantısının 24 saatlik süresi dolmuş veya daha önce kullanılmış. Lütfen şirket yöneticinizden yeni bir aktivasyon bağlantısı göndermesini isteyin.'
          );
        });
    } else if (mode === 'RESET_PASSWORD') {
      setStatus('READY');
    }
  }, [mode, token, navigate, onAuthSuccess]);

  const handleBindPasskeyDuringSetup = async () => {
    setRegisteringPasskey(true);
    setMessage('');
    try {
      const pk = await createDevicePasskey({
        username: employeeInfo?.username || 'personel',
        displayName: `${employeeInfo?.firstName || ''} ${employeeInfo?.lastName || ''}`.trim() || 'Personel'
      });
      setPasskeyData(pk);
    } catch (err) {
      setMessage(err.message || 'Parmak İzi / FaceID eşleştirilemedi.');
    } finally {
      setRegisteringPasskey(false);
    }
  };

  const handleSetPasswordSubmit = async (e) => {
    e.preventDefault();
    if (password !== confirmPassword) {
      setMessage('Girdiğiniz şifreler birbiriyle eşleşmiyor.');
      return;
    }
    if (mode === 'SET_EMPLOYEE_PASSWORD' && !kvkkApproved) {
      setMessage('Devam etmek için KVKK Aydınlatma Metnini onaylamanız gerekmektedir.');
      return;
    }
    setSubmitting(true);
    setMessage('');

    try {
      if (mode === 'SET_EMPLOYEE_PASSWORD') {
        const { data } = await api.post('/auth/set-password', {
          token,
          password,
          kvkkApproved: true,
          passkey: passkeyData
        });
        saveAuthToken(data.token);
        if (onAuthSuccess) onAuthSuccess(data);
        setStatus('SUCCESS');
        setMessage(data.message);
        setTimeout(() => navigate('/m', { replace: true }), 1500);
      } else {
        const { data } = await api.post('/auth/reset-password', {
          token,
          password,
          accountType
        });
        setStatus('SUCCESS');
        setMessage(data.message);
        setTimeout(() => navigate('/login', { replace: true }), 1800);
      }
    } catch (err) {
      setMessage(err.response?.data?.message || 'İşlem sırasında bir hata oluştu.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-discord-darkest flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md bg-discord-sidebar border border-gray-800 rounded-2xl overflow-hidden shadow-2xl">
        <div className="bg-[#19142a] py-6 px-6 border-b border-gray-800 flex justify-center">
          <img src="/logoWithName.jpg" alt="ekipçe" className="h-20 object-contain" />
        </div>
        <div className="p-6">
          {status === 'LOADING' && (
            <div className="py-10 text-center space-y-3">
              <div className="w-10 h-10 border-4 border-discord-blurple border-t-transparent rounded-full animate-spin mx-auto" />
              <p className="text-sm text-gray-300">Bağlantı doğrulanıyor, lütfen bekleyin...</p>
            </div>
          )}

          {status === 'ERROR' && (
            <div className="text-center space-y-4 py-4">
              <div className="w-14 h-14 rounded-2xl bg-red-500/15 border border-red-500/30 text-red-400 flex items-center justify-center mx-auto">
                <ShieldAlert className="w-8 h-8" />
              </div>
              <h2 className="text-lg font-bold text-white">Bağlantı Geçersiz veya Süresi Doldu</h2>
              <p className="text-xs text-gray-300 leading-relaxed">{message}</p>
              <div className="pt-2">
                <Link
                  to="/login"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-discord-blurple hover:bg-discord-blurpleHover text-white text-xs font-semibold transition"
                >
                  Giriş Ekranına Dön
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            </div>
          )}

          {status === 'SUCCESS' && (
            <div className="text-center space-y-4 py-4">
              <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <h2 className="text-lg font-bold text-white">İşlem Başarılı!</h2>
              <p className="text-xs text-gray-300">{message}</p>
            </div>
          )}

          {status === 'READY' && (
            <form onSubmit={handleSetPasswordSubmit} className="space-y-4">
              <div className="border-b border-gray-800 pb-4">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-indigo-400">
                  {mode === 'SET_EMPLOYEE_PASSWORD' ? 'Personel Hesap Aktivasyonu' : 'Şifre Yenileme'}
                </span>
                <h2 className="text-lg font-bold text-white mt-1">
                  {mode === 'SET_EMPLOYEE_PASSWORD'
                    ? `Hoş Geldiniz, ${employeeInfo?.firstName} ${employeeInfo?.lastName}`
                    : 'Yeni Şifrenizi Belirleyin'}
                </h2>
                {employeeInfo && (
                  <p className="text-xs text-gray-400 mt-1">
                    <strong>{employeeInfo.companyName}</strong> bünyesindeki{' '}
                    <span className="text-gray-200 font-mono">{employeeInfo.username}</span> hesabınızı aktifleştirmek için şifrenizi oluşturun.
                  </p>
                )}
              </div>

              {message && (
                <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{message}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold uppercase text-gray-400 mb-1.5">
                  Yeni Şifreniz (En az 6 karakter)
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-gray-500 absolute left-3.5 top-3" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full bg-discord-darkest border border-gray-700 focus:border-discord-blurple rounded-xl pl-10 pr-4 py-2.5 text-sm text-white outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase text-gray-400 mb-1.5">
                  Yeni Şifreniz (Tekrar)
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-gray-500 absolute left-3.5 top-3" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full bg-discord-darkest border border-gray-700 focus:border-discord-blurple rounded-xl pl-10 pr-4 py-2.5 text-sm text-white outline-none"
                  />
                </div>
              </div>

              {/* Optional Device Biometric Passkey Binding (FaceID / Fingerprint) */}
              {mode === 'SET_EMPLOYEE_PASSWORD' && isWebAuthnSupported() && (
                <div className="p-3.5 rounded-xl bg-discord-card border border-gray-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-white flex items-center gap-1.5">
                      <Fingerprint className="w-4 h-4 text-indigo-400" />
                      Parmak İzi / FaceID Cihaz Kilidi
                    </span>
                    {passkeyData && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                        ✓ Eşleştirildi
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-gray-400 leading-relaxed">
                    Hesabınıza yalnızca kendi telefonunuzdan Parmak İzi veya FaceID ile giriş yapılabilmesi için cihazınızı şimdi eşleştirebilirsiniz.
                  </p>
                  {!passkeyData ? (
                    <button
                      type="button"
                      onClick={handleBindPasskeyDuringSetup}
                      disabled={registeringPasskey}
                      className="w-full py-2 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/30 text-indigo-300 text-xs font-semibold flex items-center justify-center gap-1.5 transition"
                    >
                      <Fingerprint className="w-3.5 h-3.5" />
                      {registeringPasskey ? 'Cihaz Doğrulanıyor...' : 'Parmak İzi / FaceID ile Cihazımı Eşleştir'}
                    </button>
                  ) : (
                    <div className="text-[11px] text-emerald-300 font-medium">
                      Kayıtlı Cihaz: <strong>{passkeyData.deviceName}</strong>
                    </div>
                  )}
                </div>
              )}

              {/* KVKK Aydınlatma Metni & Açık Rıza Onayı */}
              {mode === 'SET_EMPLOYEE_PASSWORD' && (
                <div className="p-3 rounded-xl bg-discord-darkest border border-gray-800 flex items-start gap-2.5 text-xs">
                  <input
                    id="kvkk-check"
                    type="checkbox"
                    checked={kvkkApproved}
                    onChange={(e) => setKvkkApproved(e.target.checked)}
                    className="mt-0.5 accent-indigo-500 w-4 h-4 rounded cursor-pointer"
                  />
                  <label htmlFor="kvkk-check" className="text-gray-300 leading-relaxed cursor-pointer">
                    <button
                      type="button"
                      onClick={() => setShowKvkkModal(true)}
                      className="text-indigo-400 hover:text-indigo-300 underline font-semibold"
                    >
                      6698 Sayılı KVKK Aydınlatma Metni ve Açık Rıza Beyanını
                    </button>{' '}
                    okudum, QR mesai takibi ve konum doğrulaması kapsamında kişisel verilerimin işlenmesini onaylıyorum.
                  </label>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full bg-discord-blurple hover:bg-discord-blurpleHover disabled:opacity-50 text-white font-semibold py-2.5 rounded-xl text-sm transition"
              >
                {submitting ? 'Kaydediliyor...' : 'Şifremi Kaydet ve Devam Et'}
              </button>
            </form>
          )}
        </div>
      </div>

      {/* KVKK Legal Modal */}
      {showKvkkModal && (
        <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-discord-sidebar border border-gray-800 rounded-2xl p-6 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-gray-800 pb-3">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-indigo-400" />
                <h3 className="text-sm font-bold text-white">
                  6698 Sayılı KVKK Aydınlatma Metni ve Açık Rıza Beyanı
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowKvkkModal(false)}
                className="text-gray-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="text-xs text-gray-300 space-y-2.5 leading-relaxed">
              <p>
                <strong>1. Veri Sorumlusu:</strong> İşvereniniz ({employeeInfo?.companyName || 'Şirket'}), 6698 sayılı Kişisel Verilerin Korunması Kanunu (“KVKK”) uyarınca personel özlük, vardiya, izin ve mesai giriş-çıkış kayıtlarınızı işlemektedir.
              </p>
              <p>
                <strong>2. İşlenen Veriler ve Amaç:</strong> Ad-soyad, iletişim bilgileri, özlük bilgileri, QR kod okutma zaman damgaları, yalnızca giriş/çıkış anında iş yeri konumunda bulunduğunuzu teyit eden anlık GPS mesafe bilgisi ve cihaz doğrulama anahtarı (WebAuthn Passkey - biyometrik veriniz telefonunuz dışına çıkmaz), İş Kanunu kapsamındaki puantaj ve devam takibi yükümlülüklerinin yerine getirilmesi amacıyla işlenir.
              </p>
              <p>
                <strong>3. Veri Güvenliği ve Saklama:</strong> Verileriniz şifrelenmiş bulut veritabanında güvenli olarak saklanır ve üçüncü şahıslarla reklam/pazarlama amacıyla paylaşılmaz.
              </p>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-gray-800">
              <button
                type="button"
                onClick={() => {
                  setKvkkApproved(true);
                  setShowKvkkModal(false);
                }}
                className="px-4 py-2 rounded-xl bg-discord-blurple hover:bg-discord-blurpleHover text-white text-xs font-semibold"
              >
                Okudum ve Onaylıyorum
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="mt-5 text-center text-xs text-gray-500">
        Made by{' '}
        <a
          href="https://company.uxonis.co/"
          target="_blank"
          rel="noopener noreferrer"
          className="text-gray-300 hover:text-white font-semibold no-underline transition-colors"
        >
          Uxonis
        </a>
      </div>
    </div>
  );
}
