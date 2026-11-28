require('dotenv').config();
const Sentry = require('@sentry/node');
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const path = require('path');
const fs = require('fs');

const SENTRY_DSN =
  process.env.SENTRY_DSN ||
  'https://bb454aefce40b7e2d901520cc68bd59f@o4512470583410688.ingest.de.sentry.io/4512470597566544';

if (SENTRY_DSN) {
  Sentry.init({
    dsn: SENTRY_DSN,
    sendDefaultPii: true,
    environment: process.env.NODE_ENV || 'production',
    tracesSampleRate: 1.0
  });
  console.log('🛡️ Sentry hata izleme sistemi aktif');
}

const authRoutes = require('./routes/auth');
const { router: companyRoutes } = require('./routes/companies');
const employeeRoutes = require('./routes/employees');
const vacationRoutes = require('./routes/vacations');
const attendanceRoutes = require('./routes/attendance');
const billingRoutes = require('./routes/billing');
const shiftRoutes = require('./routes/shifts');
const announcementRoutes = require('./routes/announcements');
const auditLogRoutes = require('./routes/auditLogs');
const { startBackgroundScheduler } = require('./utils/scheduler');

const app = express();
const PORT = process.env.PORT || 3000;
const CLIENT_URL = process.env.CLIENT_URL || 'http://localhost:5173';

const allowedOrigins = [
  ...String(CLIENT_URL)
    .split(',')
    .map((u) => u.trim().replace(/\/$/, ''))
    .filter(Boolean),
  'https://xn--ekipe-1ra.com',
  'https://www.xn--ekipe-1ra.com',
  'http://localhost:5173',
  'http://127.0.0.1:5173'
];

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin.replace(/\/$/, ''))) {
        return callback(null, true);
      }
      return callback(null, true);
    },
    credentials: true
  })
);
app.use(express.json());
app.use(cookieParser());

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'QR Personel Takip API',
    billingEnabled: process.env.BILLING_ENABLED === 'true',
    timestamp: new Date().toISOString()
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/companies', companyRoutes);
app.use('/api/employees', employeeRoutes);
app.use('/api/vacations', vacationRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/billing', billingRoutes);
app.use('/api/shifts', shiftRoutes);
app.use('/api/announcements', announcementRoutes);
app.use('/api/audit-logs', auditLogRoutes);

// Optional Full-Stack Single-Server Static Hosting:
// If SERVE_STATIC=true (or in production when client/dist exists alongside server),
// serve the React build and rewrite all non-API routes to index.html.
const clientDistPath = path.join(__dirname, '../client/dist');
if (process.env.SERVE_STATIC === 'true' && fs.existsSync(clientDistPath)) {
  app.use(express.static(clientDistPath));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    return res.sendFile(path.join(clientDistPath, 'index.html'));
  });
}

if (SENTRY_DSN && typeof Sentry.setupExpressErrorHandler === 'function') {
  Sentry.setupExpressErrorHandler(app);
}

app.use((err, req, res, next) => {
  console.error('[ServerError]', err);
  if (SENTRY_DSN) {
    Sentry.captureException(err);
  }
  res.status(err.status || 500).json({
    message: err.message || 'Sunucu tarafında beklenmeyen bir hata oluştu.'
  });
});

async function startServer() {
  try {
    const mongoUri = process.env.MONGO_URI;
    await mongoose.connect(mongoUri, {
      dbName: 'qr_personel_takip'
    });
    console.log('✅ MongoDB bağlantısı başarılı (qr_personel_takip)');

    app.listen(PORT, () => {
      console.log(`🚀 QR Personel Takip API çalışıyor: http://localhost:${PORT}`);
      startBackgroundScheduler();
    });
  } catch (err) {
    console.error('❌ MongoDB bağlantı hatası:', err.message);
    process.exit(1);
  }
}

startServer();

