require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const cookieParser = require('cookie-parser');

const authRoutes = require('./routes/auth');
const { router: companyRoutes } = require('./routes/companies');
const employeeRoutes = require('./routes/employees');
const vacationRoutes = require('./routes/vacations');
const attendanceRoutes = require('./routes/attendance');
const billingRoutes = require('./routes/billing');
const shiftRoutes = require('./routes/shifts');
const announcementRoutes = require('./routes/announcements');

const app = express();
const PORT = process.env.PORT || 3000;
const CLIENT_URL = process.env.CLIENT_URL || 'http://localhost:5173';

app.use(
  cors({
    origin: [CLIENT_URL, 'http://localhost:5173', 'http://127.0.0.1:5173'],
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

app.use((err, req, res, next) => {
  console.error('[ServerError]', err);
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
    });
  } catch (err) {
    console.error('❌ MongoDB bağlantı hatası:', err.message);
    process.exit(1);
  }
}

startServer();

