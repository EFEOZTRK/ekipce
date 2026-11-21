import React, { useEffect, useState } from 'react';
import { useSearchParams, useNavigate, Link } from 'react-router-dom';
import { CheckCircle2, AlertTriangle, Lock, ArrowRight, ShieldAlert } from 'lucide-react';
import api, { saveAuthToken } from '../api';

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

  const handleSetPasswordSubmit = async (e) => {
    e.preventDefault();
    if (password !== confirmPassword) {
      setMessage('Girdiğiniz şifreler birbiriyle eşleşmiyor.');
      return;
    }
    setSubmitting(true);
    setMessage('');

    try {
      if (mode === 'SET_EMPLOYEE_PASSWORD') {
        const { data } = await api.post('/auth/set-password', { token, password });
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

