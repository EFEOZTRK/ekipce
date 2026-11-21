import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import * as Sentry from '@sentry/react';
import App from './App';
import './index.css';

const SENTRY_DSN =
  import.meta.env.VITE_SENTRY_DSN ||
  'https://bb454aefce40b7e2d901520cc68bd59f@o4512470583410688.ingest.de.sentry.io/4512470597566544';

if (SENTRY_DSN) {
  Sentry.init({
    dsn: SENTRY_DSN,
    sendDefaultPii: true,
    environment: import.meta.env.MODE || 'production',
    integrations: [
      Sentry.browserTracingIntegration(),
      Sentry.replayIntegration({
        maskAllText: false,
        blockAllMedia: false
      })
    ],
    tracesSampleRate: 1.0,
    replaysSessionSampleRate: 0.1,
    replaysOnErrorSampleRate: 1.0
  });
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Sentry.ErrorBoundary
      fallback={({ resetError }) => (
        <div className="min-h-screen bg-discord-darkest text-white flex items-center justify-center p-6 text-center">
          <div className="max-w-md bg-discord-sidebar border border-gray-800 rounded-2xl p-6 space-y-4 shadow-2xl">
            <h1 className="text-lg font-bold text-white">Beklenmeyen Bir Hata Oluştu</h1>
            <p className="text-xs text-gray-400 leading-relaxed">
              Hata raporu teknik ekibimize (Sentry) otomatik olarak iletildi. Sayfayı yenileyerek kaldığınız yerden devam edebilirsiniz.
            </p>
            <button
              type="button"
              onClick={() => {
                if (resetError) resetError();
                window.location.href = '/';
              }}
              className="px-5 py-2.5 rounded-xl bg-discord-blurple hover:bg-discord-blurpleHover text-xs font-semibold text-white transition"
            >
              Ana Sayfaya Dön ve Yenile
            </button>
          </div>
        </div>
      )}
    >
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </Sentry.ErrorBoundary>
  </React.StrictMode>
);
