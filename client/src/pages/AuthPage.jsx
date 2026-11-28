import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ShieldCheck,
  Building2,
  Mail,
  Lock,
  User,
  ArrowRight,
  RefreshCw,
  KeyRound,
  Fingerprint
} from 'lucide-react';
import api, { saveAuthToken } from '../api';
import { verifyDevicePasskey } from '../utils/webauthn';

export default function AuthPage({ onAuthSuccess, redirectAfter, defaultTab = 'ALL' }) {
  const navigate = useNavigate();
  const [mode, setMode] = useState('LOGIN'); // 'LOGIN' | 'REGISTER' | 'FORGOT'
  const [loginRole, setLoginRole] = useState(defaultTab); // 'ALL' | 'MODERATOR' | 'EMPLOYEE'

  // Form states
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [companyName, setCompanyName] = useState('');

  // Passkey (FaceID / Fingerprint) verification state when an employee has a bound device
  const [passkeyChallenge, setPasskeyChallenge] = useState(null); // { expectedCredentialId, deviceName, message }
  const [verifyingPasskey, setVerifyingPasskey] = useState(false);

  // Feedback states
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [unverifiedEmail, setUnverifiedEmail] = useState('');
  const [resendingVerify, setResendingVerify] = useState(false);

  const completeLoginSuccess = (data) => {
    saveAuthToken(data.token);
    onAuthSuccess(data);

    if (redirectAfter) {
      navigate(redirectAfter, { replace: true });
    } else {
      navigate(data.role === 'MODERATOR' ? '/panel' : '/m', { replace: true });
    }
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    setUnverifiedEmail('');
    setLoading(true);

    try {
      const { data } = await api.post('/auth/login', {
        identifier,
        password,
        loginType: loginRole === 'ALL' ? undefined : loginRole
      });

      // If this employee account has a bound Passkey (FaceID / Fingerprint), require biometric verification
      if (data.requiresPasskey) {
        setPasskeyChallenge({
          expectedCredentialId: data.expectedCredentialId,
          deviceName: data.deviceName || 'Kayıtlı Telefon',
          message: data.message
        });
        setLoading(false);
        return;
      }

      completeLoginSuccess(data);
    } catch (err) {
      const resData = err.response?.data;
      if (resData?.code === 'EMAIL_NOT_VERIFIED') {
        setUnverifiedEmail(resData.email || identifier);
      }
      setError(resData?.message || 'Giriş yapılamadı. Lütfen bilgilerinizi kontrol edin.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyPasskeyLogin = async () => {
    if (!passkeyChallenge) return;
    setVerifyingPasskey(true);
    setError('');

    try {
      const credentialId = await verifyDevicePasskey(passkeyChallenge.expectedCredentialId);
      const { data } = await api.post('/auth/login', {
        identifier,
        password,
        loginType: loginRole === 'ALL' ? undefined : loginRole,
        passkeyCredentialId: credentialId
      });
      completeLoginSuccess(data);
    } catch (err) {
      setError(
        err.response?.data?.message ||
          err.message ||
          'Parmak İzi / FaceID doğrulaması başarısız oldu. Bu hesap başka bir cihaza tanımlı olabilir.'
      );
    } finally {
      setVerifyingPasskey(false);
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    setLoading(true);

    try {
      const { data } = await api.post('/auth/register', {
        name,
        email: identifier,
        password,
        companyName
      });

      setSuccessMsg(data.message);
      setUnverifiedEmail(data.email || identifier);
      setMode('LOGIN');
      setPassword('');
    } catch (err) {
      setError(err.response?.data?.message || 'Kayıt sırasında bir hata oluştu.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    setLoading(true);

    try {
      const { data } = await api.post('/auth/forgot-password', {
        identifier
      });
      setSuccessMsg(data.message);
    } catch (err) {
      setError(err.response?.data?.message || 'Şifre sıfırlama bağlantısı gönderilemedi.');
    } finally {
      setLoading(false);
    }
  };

  const handleResendVerification = async () => {
    if (!unverifiedEmail) return;
    setResendingVerify(true);
    setError('');
    try {
      const { data } = await api.post('/auth/resend-verification', {
        email: unverifiedEmail
      });
      setSuccessMsg(data.message);
    } catch (err) {
      setError(err.response?.data?.message || 'Doğrulama e-postası gönderilemedi.');
    } finally {
      setResendingVerify(false);
    }
  };

  return (
    <div className="min-h-screen bg-discord-darkest flex flex-col justify-center items-center px-4 py-10">
      <div className="w-full max-w-md bg-discord-sidebar border border-gray-800 rounded-2xl shadow-2xl overflow-hidden">
        {/* Header with Larger ekipçe Brand Banner */}
        <div className="bg-[#19142a] px-6 py-7 border-b border-gray-800 flex flex-col items-center text-center">
          <img
            src="/logoWithName.jpg"
            alt="ekipçe"
            className="h-24 sm:h-28 w-auto object-contain select-none"
          />
          <div className="flex items-center gap-2 mt-2">
            <p className="text-xs text-gray-300">
              Canlı QR Yoklama, Vardiya ve İK Yönetim Sistemi
            </p>
            <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
              Ücretsiz
            </span>
          </div>
        </div>

        {/* Mode Switcher */}
        <div className="grid grid-cols-2 bg-discord-rail p-1.5 m-6 mb-2 rounded-xl border border-gray-800">
          <button
            type="button"
            onClick={() => {
              setMode('LOGIN');
              setPasskeyChallenge(null);
              setError('');
            }}
            className={`py-2 text-xs font-semibold rounded-lg transition ${
              mode === 'LOGIN' || mode === 'FORGOT'
                ? 'bg-discord-blurple text-white shadow'
                : 'text-gray-400 hover:text-gray-200'
            }`}
          >
            Giriş Yap (Yönetici / Personel)
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('REGISTER');
              setPasskeyChallenge(null);
              setError('');
              setSuccessMsg('');
            }}
            className={`py-2 text-xs font-semibold rounded-lg transition ${
              mode === 'REGISTER'
                ? 'bg-discord-blurple text-white shadow'
                : 'text-gray-400 hover:text-gray-200'
            }`}
          >
            İşletme Kaydı Oluştur
          </button>
        </div>

        <div className="p-6 pt-4">
          {redirectAfter && (
            <div className="mb-4 p-3 rounded-xl bg-indigo-500/10 border border-indigo-500/30 text-xs text-indigo-300">
              QR kod okuma işlemini tamamlamak için lütfen personel hesabınızla giriş yapın.
            </div>
          )}

          {error && (
            <div className="mb-4 p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300 leading-relaxed">
              {error}
              {unverifiedEmail && (
                <div className="mt-2.5 pt-2.5 border-t border-red-500/20 flex items-center justify-between">
                  <span className="text-[11px] text-red-200">Doğrulama e-postası ulaşmadı mı?</span>
                  <button
                    type="button"
                    onClick={handleResendVerification}
                    disabled={resendingVerify}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-white font-semibold text-[11px] transition"
                  >
                    <RefreshCw className={`w-3 h-3 ${resendingVerify ? 'animate-spin' : ''}`} />
                    Tekrar Gönder
                  </button>
                </div>
              )}
            </div>
          )}

          {successMsg && (
            <div className="mb-4 p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300 leading-relaxed">
              {successMsg}
            </div>
          )}

          {/* Biometric Passkey Step during Login */}
          {mode === 'LOGIN' && passkeyChallenge && (
            <div className="space-y-4 py-2">
              <div className="p-4 rounded-2xl bg-indigo-500/10 border border-indigo-500/30 text-center space-y-2.5">
                <div className="w-12 h-12 rounded-2xl bg-indigo-500/20 border border-indigo-500/40 text-indigo-300 flex items-center justify-center mx-auto">
                  <Fingerprint className="w-7 h-7" />
                </div>
                <h3 className="text-sm font-bold text-white">Parmak İzi / FaceID Doğrulaması</h3>
                <p className="text-xs text-gray-300 leading-relaxed">
                  {passkeyChallenge.message ||
                    'Başkasının sizin yerinize giriş yapmasını önlemek için kayıtlı cihazınızın Parmak İzi veya FaceID doğrulamasını tamamlayın.'}
                </p>
                <div className="text-[11px] text-indigo-300 font-medium">
                  Kayıtlı Cihaz: <strong>{passkeyChallenge.deviceName}</strong>
                </div>
              </div>

              <button
                type="button"
                onClick={handleVerifyPasskeyLogin}
                disabled={verifyingPasskey}
                className="w-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold py-3 rounded-xl text-sm flex items-center justify-center gap-2 transition shadow-lg"
              >
                <Fingerprint className="w-4 h-4" />
                {verifyingPasskey ? 'Doğrulanıyor...' : 'Parmak İzi / FaceID ile Doğrula'}
              </button>

              <button
                type="button"
                onClick={() => setPasskeyChallenge(null)}
                className="w-full py-2 rounded-xl bg-gray-800 hover:bg-gray-700 text-xs text-gray-300 font-semibold transition"
              >
                Geri Dön
              </button>
            </div>
          )}

          {mode === 'LOGIN' && !passkeyChallenge && (
            <form onSubmit={handleLogin} className="space-y-4">
              {/* Role Filter Pill */}
              <div className="flex items-center justify-between text-xs text-gray-400 bg-discord-card px-3 py-2 rounded-lg border border-gray-800">
                <span>Giriş Türü:</span>
                <div className="flex gap-1.5">
                  {[
                    { id: 'ALL', label: 'Otomatik' },
                    { id: 'MODERATOR', label: 'Yönetici' },
                    { id: 'EMPLOYEE', label: 'Personel' }
                  ].map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setLoginRole(t.id)}
                      className={`px-2 py-0.5 rounded text-[11px] font-medium transition ${
                        loginRole === t.id
                          ? 'bg-discord-blurple text-white'
                          : 'text-gray-400 hover:text-gray-200'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-gray-400 mb-1.5">
                  E-posta veya Kullanıcı Adı
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-gray-500 absolute left-3.5 top-3" />
                  <input
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="ornek@sirket.com veya kullanici_adi"
                    className="w-full bg-discord-darkest border border-gray-700 focus:border-discord-blurple rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder-gray-500 outline-none transition"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-gray-400">
                    Şifre
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('FORGOT');
                      setError('');
                      setSuccessMsg('');
                    }}
                    className="text-xs text-indigo-400 hover:text-indigo-300 font-medium"
                  >
                    Şifremi Unuttum?
                  </button>
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-gray-500 absolute left-3.5 top-3" />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full bg-discord-darkest border border-gray-700 focus:border-discord-blurple rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder-gray-500 outline-none transition"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full bg-discord-blurple hover:bg-discord-blurpleHover disabled:opacity-50 text-white font-semibold py-2.5 rounded-xl text-sm flex items-center justify-center gap-2 transition shadow-lg shadow-indigo-500/20"
              >
                {loading ? 'Giriş Yapılıyor...' : 'Giriş Yap'}
                <ArrowRight className="w-4 h-4" />
              </button>

              <p className="text-[11px] text-gray-400 text-center pt-1 leading-relaxed">
                <strong>Not:</strong> Personel hesapları yalnızca şirket yöneticisi tarafından gönderilen e-posta davetiyle aktifleştirilir.
              </p>
            </form>
          )}

          {mode === 'REGISTER' && (
            <form onSubmit={handleRegister} className="space-y-4">
              <div className="p-3 rounded-xl bg-discord-card border border-gray-800 text-xs text-gray-300 flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>
                  Bu alan yalnızca <strong>İşletme Sahipleri / Yöneticiler</strong> içindir. Kayıt sonrası e-posta adresinize doğrulama bağlantısı gönderilir.
                </span>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-gray-400 mb-1.5">
                  Adınız Soyadınız
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-gray-500 absolute left-3.5 top-3" />
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ahmet Yılmaz"
                    className="w-full bg-discord-darkest border border-gray-700 focus:border-discord-blurple rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder-gray-500 outline-none transition"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-gray-400 mb-1.5">
                  Kurumsal E-posta Adresiniz
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-gray-500 absolute left-3.5 top-3" />
                  <input
                    type="email"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="ahmet@sirketiniz.com"
                    className="w-full bg-discord-darkest border border-gray-700 focus:border-discord-blurple rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder-gray-500 outline-none transition"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-gray-400 mb-1.5">
                  İlk Şirketinizin Adı
                </label>
                <div className="relative">
                  <Building2 className="w-4 h-4 text-gray-500 absolute left-3.5 top-3" />
                  <input
                    type="text"
                    required
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder="Örn: Nova Teknoloji A.Ş."
                    className="w-full bg-discord-darkest border border-gray-700 focus:border-discord-blurple rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder-gray-500 outline-none transition"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-gray-400 mb-1.5">
                  Şifre (En az 6 karakter)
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
                    className="w-full bg-discord-darkest border border-gray-700 focus:border-discord-blurple rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder-gray-500 outline-none transition"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold py-2.5 rounded-xl text-sm flex items-center justify-center gap-2 transition shadow-lg shadow-emerald-600/20"
              >
                {loading ? 'Hesap Oluşturuluyor...' : 'Ücretsiz Yönetici Hesabı Oluştur'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          )}

          {mode === 'FORGOT' && (
            <form onSubmit={handleForgotPassword} className="space-y-4">
              <div className="p-3 rounded-xl bg-discord-card border border-gray-800 text-xs text-gray-300 flex items-start gap-2.5">
                <KeyRound className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
                <span>
                  Yönetici veya personel hesabınıza ait e-posta adresini (veya kullanıcı adınızı) girin; şifre sıfırlama bağlantısını e-postanıza gönderelim.
                </span>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-gray-400 mb-1.5">
                  E-posta veya Kullanıcı Adı
                </label>
                <input
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="ornek@sirket.com"
                  className="w-full bg-discord-darkest border border-gray-700 focus:border-discord-blurple rounded-xl px-4 py-2.5 text-sm text-white placeholder-gray-500 outline-none transition"
                />
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setMode('LOGIN')}
                  className="w-1/3 bg-gray-800 hover:bg-gray-700 text-gray-300 font-semibold py-2.5 rounded-xl text-xs transition"
                >
                  Geri Dön
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-2/3 bg-discord-blurple hover:bg-discord-blurpleHover text-white font-semibold py-2.5 rounded-xl text-xs transition"
                >
                  {loading ? 'Gönderiliyor...' : 'Sıfırlama Bağlantısı Gönder'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* Subtle UxonIs Footer Credit */}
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
