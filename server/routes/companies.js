const express = require('express');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const Company = require('../models/Company');
const AttendanceLog = require('../models/AttendanceLog');
const { requireAuth, requireModerator, verifyCompanyOwnership } = require('../middleware/auth');

const router = express.Router();
const QR_SECRET = process.env.QR_SECRET || 'qr_kiosk_dynamic_rotation_secret_2026';

/**
 * Generates a short-lived signed JWT token to embed inside the rotating QR code.
 */
function generateRotatingQrToken(company) {
  const rotationSeconds = company.settings?.qrRotationSeconds || 30;
  // Allow a slight 10s grace window on verification for network/camera latency
  const ttlSeconds = rotationSeconds + 10;
  const nonce = crypto.randomBytes(6).toString('hex');

  const qrJwt = jwt.sign(
    {
      companyId: company._id.toString(),
      kioskToken: company.kioskToken,
      nonce,
      purpose: 'KIOSK_QR_SCAN'
    },
    QR_SECRET,
    { expiresIn: `${ttlSeconds}s` }
  );

  return {
    qrToken: qrJwt,
    rotationSeconds,
    expiresAt: new Date(Date.now() + rotationSeconds * 1000).toISOString()
  };
}

// GET /api/companies — List all companies belonging to the logged-in Moderator
router.get('/', requireAuth, requireModerator, async (req, res) => {
  try {
    const companies = await Company.find({ moderatorId: req.auth.id }).sort({ createdAt: 1 });
    return res.json({ companies });
  } catch (err) {
    console.error('[Companies:List]', err);
    return res.status(500).json({ message: 'Şirketler listelenirken hata oluştu.' });
  }
});

// POST /api/companies — Create a new company under the logged-in Moderator
router.post('/', requireAuth, requireModerator, async (req, res) => {
  try {
    const { name, logoUrl, settings } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ message: 'Şirket adı zorunludur.' });
    }

    const kioskToken = crypto.randomBytes(12).toString('hex');
    const company = await Company.create({
      moderatorId: req.auth.id,
      name: name.trim(),
      logoUrl: logoUrl || '',
      kioskToken,
      settings: {
        shiftStartTime: settings?.shiftStartTime || '09:00',
        shiftEndTime: settings?.shiftEndTime || '18:00',
        lateThresholdMinutes: Number(settings?.lateThresholdMinutes ?? 15),
        qrRotationSeconds: Number(settings?.qrRotationSeconds ?? 30),
        scanCooldownSeconds: Number(settings?.scanCooldownSeconds ?? 60),
        allowOnlineRemoteCheckIn: settings?.allowOnlineRemoteCheckIn !== false
      }
    });

    return res.status(201).json({
      message: 'Yeni şirket başarıyla oluşturuldu.',
      company
    });
  } catch (err) {
    console.error('[Companies:Create]', err);
    return res.status(500).json({ message: 'Şirket oluşturulurken hata oluştu.' });
  }
});

// PUT /api/companies/:id — Update company details and settings
router.put('/:id', requireAuth, requireModerator, async (req, res) => {
  try {
    const company = await verifyCompanyOwnership(req.auth.id, req.params.id);
    if (!company) {
      return res.status(404).json({ message: 'Şirket bulunamadı veya yetkiniz yok.' });
    }

    const { name, logoUrl, settings, regenerateKioskToken } = req.body;

    if (name !== undefined && name.trim()) {
      company.name = name.trim();
    }
    if (logoUrl !== undefined) {
      company.logoUrl = logoUrl;
    }
    if (settings) {
      company.settings = {
        shiftStartTime: settings.shiftStartTime ?? company.settings.shiftStartTime ?? '09:00',
        shiftEndTime: settings.shiftEndTime ?? company.settings.shiftEndTime ?? '18:00',
        lateThresholdMinutes: Number(settings.lateThresholdMinutes ?? company.settings.lateThresholdMinutes ?? 15),
        qrRotationSeconds: Math.max(10, Number(settings.qrRotationSeconds ?? company.settings.qrRotationSeconds ?? 30)),
        scanCooldownSeconds: Math.max(10, Number(settings.scanCooldownSeconds ?? company.settings.scanCooldownSeconds ?? 60)),
        allowOnlineRemoteCheckIn:
          settings.allowOnlineRemoteCheckIn !== undefined
            ? Boolean(settings.allowOnlineRemoteCheckIn)
            : company.settings.allowOnlineRemoteCheckIn,
        workDays: Array.isArray(settings.workDays) ? settings.workDays.map(Number) : (company.settings.workDays || [1, 2, 3, 4, 5])
      };
    }

    if (regenerateKioskToken) {
      company.kioskToken = crypto.randomBytes(12).toString('hex');
    }

    await company.save();
    return res.json({
      message: 'Şirket ayarları güncellendi.',
      company
    });
  } catch (err) {
    console.error('[Companies:Update]', err);
    return res.status(500).json({ message: 'Şirket güncellenirken hata oluştu.' });
  }
});

// GET /api/companies/:id/kiosk-qr — Moderator preview endpoint for Kiosk QR
router.get('/:id/kiosk-qr', requireAuth, requireModerator, async (req, res) => {
  try {
    const company = await verifyCompanyOwnership(req.auth.id, req.params.id);
    if (!company) {
      return res.status(404).json({ message: 'Şirket bulunamadı.' });
    }

    const rotation = generateRotatingQrToken(company);
    return res.json({
      company: {
        _id: company._id,
        name: company.name,
        logoUrl: company.logoUrl,
        kioskToken: company.kioskToken,
        settings: company.settings
      },
      ...rotation
    });
  } catch (err) {
    console.error('[Companies:KioskQr]', err);
    return res.status(500).json({ message: 'Kiosk QR kodu üretilirken hata oluştu.' });
  }
});

// GET /api/companies/public/kiosk/:kioskToken — Public endpoint for cash-desk / front-desk PCs
router.get('/public/kiosk/:kioskToken', async (req, res) => {
  try {
    const { kioskToken } = req.params;
    const company = await Company.findOne({ kioskToken });
    if (!company) {
      return res.status(404).json({ message: 'Geçersiz Kiosk bağlantısı. Lütfen yöneticinizden güncel bağlantıyı isteyin.' });
    }

    const rotation = generateRotatingQrToken(company);

    // Also return the last 5 recent scan events today so the kiosk screen can show live scan confirmations
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const recentLogs = await AttendanceLog.find({
      companyId: company._id,
      timestamp: { $gte: startOfToday }
    })
      .sort({ timestamp: -1 })
      .limit(5)
      .populate('employeeId', 'firstName lastName role');

    return res.json({
      company: {
        _id: company._id,
        name: company.name,
        logoUrl: company.logoUrl,
        shiftStartTime: company.settings?.shiftStartTime || '09:00',
        shiftEndTime: company.settings?.shiftEndTime || '18:00'
      },
      ...rotation,
      recentScans: recentLogs.map((log) => ({
        _id: log._id,
        employeeName: log.employeeId
          ? `${log.employeeId.firstName} ${log.employeeId.lastName}`
          : 'Personel',
        role: log.employeeId?.role || '',
        type: log.type,
        status: log.status,
        timestamp: log.timestamp
      }))
    });
  } catch (err) {
    console.error('[Companies:PublicKiosk]', err);
    return res.status(500).json({ message: 'Kiosk verisi alınırken hata oluştu.' });
  }
});

module.exports = { router, QR_SECRET };

