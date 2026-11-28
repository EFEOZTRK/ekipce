const express = require('express');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const Company = require('../models/Company');
const Employee = require('../models/Employee');
const Vacation = require('../models/Vacation');
const ShiftAssignment = require('../models/ShiftAssignment');
const AttendanceLog = require('../models/AttendanceLog');
const { requireAuth, requireModerator, requireOwnerOnly, verifyCompanyOwnership } = require('../middleware/auth');
const { recordAuditLog } = require('../utils/auditLogger');

const router = express.Router();
const QR_SECRET = process.env.QR_SECRET || 'qr_kiosk_dynamic_rotation_secret_2026';

/**
 * Generates a short-lived signed JWT token to embed inside the rotating QR code.
 */
function generateRotatingQrToken(company) {
  const rotationSeconds = company.settings?.qrRotationSeconds || 30;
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

/**
 * Computes red notification badge counts per company (`expiredInvites`, `pendingVacations`, `pendingShifts`, `total`).
 */
async function attachPendingCountsToCompanies(companies, reqAuth) {
  const now = new Date();
  const isOwner = reqAuth.role === 'MODERATOR';

  return Promise.all(
    companies.map(async (compDoc) => {
      const comp = compDoc.toObject ? compDoc.toObject() : { ...compDoc };
      const vacStatuses = isOwner ? ['PENDING', 'PRE_APPROVED'] : ['PENDING'];

      const [activeEmployees, pendingVacations, pendingShifts] = await Promise.all([
        Employee.find({ companyId: comp._id, isActive: true }).select('accountStatus inviteTokenExpires'),
        Vacation.countDocuments({ companyId: comp._id, status: { $in: vacStatuses } }),
        isOwner
          ? ShiftAssignment.countDocuments({ companyId: comp._id, approvalStatus: 'PENDING_APPROVAL' })
          : Promise.resolve(0)
      ]);

      const expiredInvites = activeEmployees.filter(
        (e) =>
          e.accountStatus === 'PENDING_INVITE' &&
          (!e.inviteTokenExpires || new Date(e.inviteTokenExpires) <= now)
      ).length;

      comp.pendingCounts = {
        expiredInvites,
        pendingVacations,
        pendingShifts,
        total: expiredInvites + pendingVacations + (pendingShifts > 0 ? 1 : 0)
      };

      return comp;
    })
  );
}

// GET /api/companies — List companies (Owner gets all their companies; Branch Manager gets only their branch)
router.get('/', requireAuth, requireModerator, async (req, res) => {
  try {
    let companies = [];
    if (req.auth.role === 'MODERATOR') {
      companies = await Company.find({ moderatorId: req.auth.id }).sort({ createdAt: 1 });
    } else if (req.auth.isBranchManager && req.auth.companyId) {
      const branch = await Company.findById(req.auth.companyId);
      if (branch) companies = [branch];
    }

    const enriched = await attachPendingCountsToCompanies(companies, req.auth);
    return res.json({ companies: enriched });
  } catch (err) {
    console.error('[Companies:List]', err);
    return res.status(500).json({ message: 'Şirketler listelenirken hata oluştu.' });
  }
});

// GET /api/companies/all-branches-overview — Owner-only All-Branches Executive Dashboard & Comparison
router.get('/all-branches-overview', requireAuth, requireOwnerOnly, async (req, res) => {
  try {
    const companies = await Company.find({ moderatorId: req.auth.id }).sort({ createdAt: 1 });
    const now = new Date();
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    const endOfToday = new Date(now);
    endOfToday.setHours(23, 59, 59, 999);

    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    const todayKey = `${y}-${m}-${d}`;
    const todayDow = now.getDay();

    const branches = [];
    const totals = {
      totalBranches: companies.length,
      totalEmployees: 0,
      presentToday: 0,
      currentlyInside: 0,
      lateToday: 0,
      onLeaveToday: 0,
      absentToday: 0,
      gpsFlaggedToday: 0,
      pendingVacations: 0,
      pendingShifts: 0
    };

    for (const comp of companies) {
      const [employees, todayLogs, todayVacations, todayShifts, pendingVacs, pendingShiftsCount] =
        await Promise.all([
          Employee.find({
            isActive: true,
            $or: [
              { companyId: comp._id },
              {
                branchTransfers: {
                  $elemMatch: {
                    toCompanyId: comp._id,
                    startDate: { $lte: endOfToday },
                    endDate: { $gte: startOfToday }
                  }
                }
              }
            ]
          }).select('firstName lastName companyId workDays scheduleType branchTransfers'),
          AttendanceLog.find({
            companyId: comp._id,
            $or: [{ shiftDateKey: todayKey }, { timestamp: { $gte: startOfToday, $lte: endOfToday } }]
          }).sort({ timestamp: 1 }),
          Vacation.find({
            companyId: comp._id,
            status: 'APPROVED',
            startDate: { $lte: endOfToday },
            endDate: { $gte: startOfToday }
          }),
          ShiftAssignment.find({
            companyId: comp._id,
            dateKey: todayKey
          }),
          Vacation.countDocuments({ companyId: comp._id, status: { $in: ['PENDING', 'PRE_APPROVED'] } }),
          ShiftAssignment.countDocuments({ companyId: comp._id, approvalStatus: 'PENDING_APPROVAL' })
        ]);

      const vacEmpSet = new Set(todayVacations.map((v) => v.employeeId.toString()));
      const shiftMap = new Map(todayShifts.map((s) => [s.employeeId.toString(), s]));

      const checkInSet = new Set();
      const checkOutSet = new Set();
      const lateSet = new Set();
      let gpsFlaggedCount = 0;

      for (const log of todayLogs) {
        const eid = log.employeeId.toString();
        if (log.type === 'CHECK_IN') {
          checkInSet.add(eid);
          if (log.status === 'LATE' || (log.lateMinutes || 0) > 0) lateSet.add(eid);
        } else if (log.type === 'CHECK_OUT') {
          checkOutSet.add(eid);
        }
        if (log.gps?.flagged) gpsFlaggedCount++;
      }

      let presentCount = checkInSet.size;
      let currentlyInside = 0;
      for (const eid of checkInSet) {
        if (!checkOutSet.has(eid)) currentlyInside++;
      }

      let onLeaveCount = 0;
      let absentCount = 0;
      let transferredInCount = 0;

      for (const emp of employees) {
        const eid = emp._id.toString();
        if (String(emp.companyId) !== String(comp._id)) {
          transferredInCount++;
        }
        if (checkInSet.has(eid)) continue;

        const dynShift = shiftMap.get(eid);
        const isOffDay = dynShift
          ? Boolean(dynShift.isOffDay)
          : !(Array.isArray(emp.workDays) ? emp.workDays : [1, 2, 3, 4, 5]).includes(todayDow);

        if (vacEmpSet.has(eid) || isOffDay) {
          onLeaveCount++;
        } else {
          absentCount++;
        }
      }

      const branchStat = {
        _id: comp._id,
        name: comp.name,
        logoUrl: comp.logoUrl,
        locationEnabled: Boolean(comp.location?.enabled),
        radiusMeters: comp.location?.radiusMeters || 50,
        totalEmployees: employees.length,
        transferredInCount,
        presentToday: presentCount,
        currentlyInside,
        lateToday: lateSet.size,
        onLeaveToday: onLeaveCount,
        absentToday: absentCount,
        gpsFlaggedToday: gpsFlaggedCount,
        pendingVacations: pendingVacs,
        pendingShifts: pendingShiftsCount,
        attendanceRate:
          employees.length - onLeaveCount > 0
            ? Math.round((presentCount / Math.max(1, employees.length - onLeaveCount)) * 100)
            : 100
      };

      branches.push(branchStat);

      totals.totalEmployees += branchStat.totalEmployees;
      totals.presentToday += branchStat.presentToday;
      totals.currentlyInside += branchStat.currentlyInside;
      totals.lateToday += branchStat.lateToday;
      totals.onLeaveToday += branchStat.onLeaveToday;
      totals.absentToday += branchStat.absentToday;
      totals.gpsFlaggedToday += branchStat.gpsFlaggedToday;
      totals.pendingVacations += branchStat.pendingVacations;
      totals.pendingShifts += branchStat.pendingShifts;
    }

    return res.json({
      dateKey: todayKey,
      totals,
      branches,
      dailyReportSettings: req.auth.user?.dailyReportSettings || {
        enabled: true,
        sendTime: '20:00'
      }
    });
  } catch (err) {
    console.error('[Companies:AllBranchesOverview]', err);
    return res.status(500).json({ message: 'Tüm şubeler özeti alınırken hata oluştu.' });
  }
});

// POST /api/companies — Create a new company under the logged-in Moderator (Owner only)
router.post('/', requireAuth, requireOwnerOnly, async (req, res) => {
  try {
    const { name, logoUrl, settings, location } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ message: 'Şirket adı zorunludur.' });
    }

    const kioskToken = crypto.randomBytes(12).toString('hex');
    const company = await Company.create({
      moderatorId: req.auth.id,
      name: name.trim(),
      logoUrl: logoUrl || '',
      kioskToken,
      location: {
        enabled: Boolean(location?.enabled),
        latitude: location?.latitude !== undefined && location?.latitude !== null ? Number(location.latitude) : null,
        longitude: location?.longitude !== undefined && location?.longitude !== null ? Number(location.longitude) : null,
        radiusMeters: Math.max(15, Number(location?.radiusMeters ?? 50)),
        addressLabel: location?.addressLabel || ''
      },
      settings: {
        shiftStartTime: settings?.shiftStartTime || '09:00',
        shiftEndTime: settings?.shiftEndTime || '18:00',
        lateThresholdMinutes: Number(settings?.lateThresholdMinutes ?? 15),
        qrRotationSeconds: Number(settings?.qrRotationSeconds ?? 30),
        scanCooldownSeconds: Number(settings?.scanCooldownSeconds ?? 60),
        allowOnlineRemoteCheckIn: settings?.allowOnlineRemoteCheckIn !== false,
        breakMinutes: Number(settings?.breakMinutes ?? 60),
        clampEarlyCheckIn: settings?.clampEarlyCheckIn !== false,
        overtimeThresholdMinutes: Number(settings?.overtimeThresholdMinutes ?? 60),
        enforceLateMakeup: settings?.enforceLateMakeup !== false,
        officialHolidays: Array.isArray(settings?.officialHolidays) ? settings.officialHolidays : []
      }
    });

    await recordAuditLog({
      company,
      reqAuth: req.auth,
      actionType: 'COMPANY_CREATED',
      targetName: company.name,
      summary: `Yeni şube oluşturuldu: ${company.name}`
    });

    return res.status(201).json({
      message: 'Yeni şirket / şube başarıyla oluşturuldu.',
      company
    });
  } catch (err) {
    console.error('[Companies:Create]', err);
    return res.status(500).json({ message: 'Şirket oluşturulurken hata oluştu.' });
  }
});

// PUT /api/companies/:id — Update company details, GPS location, and overtime/shift settings
router.put('/:id', requireAuth, requireModerator, async (req, res) => {
  try {
    const company = await verifyCompanyOwnership(req.auth, req.params.id);
    if (!company) {
      return res.status(404).json({ message: 'Şirket bulunamadı veya yetkiniz yok.' });
    }

    const { name, logoUrl, settings, location, regenerateKioskToken } = req.body;

    if (name !== undefined && name.trim()) {
      company.name = name.trim();
    }
    if (logoUrl !== undefined) {
      company.logoUrl = logoUrl;
    }
    if (location !== undefined) {
      company.location = {
        enabled:
          location.enabled !== undefined ? Boolean(location.enabled) : Boolean(company.location?.enabled),
        latitude:
          location.latitude !== undefined && location.latitude !== '' && location.latitude !== null
            ? Number(location.latitude)
            : company.location?.latitude ?? null,
        longitude:
          location.longitude !== undefined && location.longitude !== '' && location.longitude !== null
            ? Number(location.longitude)
            : company.location?.longitude ?? null,
        radiusMeters: Math.max(15, Number(location.radiusMeters ?? company.location?.radiusMeters ?? 50)),
        addressLabel:
          location.addressLabel !== undefined ? String(location.addressLabel) : company.location?.addressLabel || ''
      };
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
        workDays: Array.isArray(settings.workDays) ? settings.workDays.map(Number) : (company.settings.workDays || [1, 2, 3, 4, 5]),
        breakMinutes: Number(settings.breakMinutes ?? company.settings.breakMinutes ?? 60),
        clampEarlyCheckIn:
          settings.clampEarlyCheckIn !== undefined
            ? Boolean(settings.clampEarlyCheckIn)
            : (company.settings.clampEarlyCheckIn ?? true),
        overtimeThresholdMinutes: Number(
          settings.overtimeThresholdMinutes ?? company.settings.overtimeThresholdMinutes ?? 60
        ),
        enforceLateMakeup:
          settings.enforceLateMakeup !== undefined
            ? Boolean(settings.enforceLateMakeup)
            : (company.settings.enforceLateMakeup ?? true),
        officialHolidays: Array.isArray(settings.officialHolidays)
          ? settings.officialHolidays
          : (company.settings.officialHolidays || [])
      };
    }

    if (regenerateKioskToken) {
      company.kioskToken = crypto.randomBytes(12).toString('hex');
    }

    await company.save();

    await recordAuditLog({
      company,
      reqAuth: req.auth,
      actionType: 'COMPANY_SETTINGS_UPDATED',
      targetName: company.name,
      summary: `${company.name} şube ayarları ve GPS/mesai kuralları güncellendi.`
    });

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
    const company = await verifyCompanyOwnership(req.auth, req.params.id);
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
        location: company.location,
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
