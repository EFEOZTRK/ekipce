const express = require('express');
const jwt = require('jsonwebtoken');
const AttendanceLog = require('../models/AttendanceLog');
const Employee = require('../models/Employee');
const Company = require('../models/Company');
const Vacation = require('../models/Vacation');
const ShiftAssignment = require('../models/ShiftAssignment');
const { requireAuth, requireModerator, requireEmployee, verifyCompanyOwnership } = require('../middleware/auth');
const { QR_SECRET } = require('./companies');
const { recordAuditLog } = require('../utils/auditLogger');

const router = express.Router();

function getDayBounds(dateObj = new Date()) {
  const start = new Date(dateObj);
  start.setHours(0, 0, 0, 0);
  const end = new Date(dateObj);
  end.setHours(23, 59, 59, 999);
  return { start, end };
}

function toDateKey(dateObj = new Date()) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseTimeOnDate(dateObj, timeStr = '09:00') {
  const [hh, mm] = String(timeStr || '09:00').split(':').map(Number);
  const d = new Date(dateObj);
  d.setHours(Number.isFinite(hh) ? hh : 9, Number.isFinite(mm) ? mm : 0, 0, 0);
  return d;
}

function formatTimeHHMM(dateObj) {
  return `${String(dateObj.getHours()).padStart(2, '0')}:${String(dateObj.getMinutes()).padStart(2, '0')}`;
}

/**
 * Haversine distance in meters between two GPS coordinates.
 */
function calculateDistanceMeters(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371000; // Earth radius in meters
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

/**
 * Option B GPS evaluation: never blocks check-in, flags if GPS is off/denied or out of radius.
 */
function evaluateGpsProximity(company, latitude, longitude) {
  const loc = company?.location;
  if (!loc || !loc.enabled || loc.latitude === null || loc.longitude === null) {
    return {
      verified: false,
      flagged: false,
      flagReason: '',
      distanceMeters: null,
      latitude: latitude ?? null,
      longitude: longitude ?? null
    };
  }

  const hasCoords =
    latitude !== undefined &&
    latitude !== null &&
    longitude !== undefined &&
    longitude !== null &&
    Number.isFinite(Number(latitude)) &&
    Number.isFinite(Number(longitude));

  if (!hasCoords) {
    return {
      verified: false,
      flagged: true,
      flagReason: 'Konum Kapalı / Doğrulanamadı',
      distanceMeters: null,
      latitude: null,
      longitude: null
    };
  }

  const dist = calculateDistanceMeters(
    Number(loc.latitude),
    Number(loc.longitude),
    Number(latitude),
    Number(longitude)
  );
  const radius = Math.max(15, Number(loc.radiusMeters ?? 50));

  if (dist > radius) {
    return {
      verified: false,
      flagged: true,
      flagReason: `Mesafe Dışı (${dist}m / Limit: ${radius}m)`,
      distanceMeters: dist,
      latitude: Number(latitude),
      longitude: Number(longitude)
    };
  }

  return {
    verified: true,
    flagged: false,
    flagReason: '',
    distanceMeters: dist,
    latitude: Number(latitude),
    longitude: Number(longitude)
  };
}

/**
 * Resolves the employee's effective shift on a specific date:
 * 1. Dynamic ShiftAssignment override for YYYY-MM-DD (if present)
 * 2. Employee's own fixed schedule (shiftStartTime, shiftEndTime, workDays)
 * 3. Company default settings
 */
function resolveScheduleForDate(employee, company, shiftDoc, dateObj) {
  if (shiftDoc) {
    return {
      source: 'DYNAMIC',
      isOffDay: Boolean(shiftDoc.isOffDay),
      startTime: shiftDoc.startTime || '09:00',
      endTime: shiftDoc.endTime || '18:00',
      label: shiftDoc.label || (shiftDoc.isOffDay ? 'İzin / OFF' : 'Vardiya'),
      approvalStatus: shiftDoc.approvalStatus || 'APPROVED'
    };
  }

  const empWorkDays =
    Array.isArray(employee?.workDays) && employee.workDays.length
      ? employee.workDays
      : company?.settings?.workDays || [1, 2, 3, 4, 5];

  const dayOfWeek = dateObj.getDay();
  const isOffDay = !empWorkDays.includes(dayOfWeek);
  const startTime =
    employee?.shiftStartTime ||
    employee?.customShiftStart ||
    company?.settings?.shiftStartTime ||
    '09:00';
  const endTime = employee?.shiftEndTime || company?.settings?.shiftEndTime || '18:00';

  return {
    source: 'FIXED',
    isOffDay,
    startTime,
    endTime,
    label: isOffDay ? 'Hafta Tatili' : 'Sabit Mesai',
    approvalStatus: 'APPROVED'
  };
}

/**
 * Computes CHECK_IN status, lateMinutes, and requiredCheckOutTime (Geç Kalma Telafisi).
 */
function evaluateCheckInDetails(now, shiftDateObj, company, effectiveSchedule) {
  if (effectiveSchedule.isOffDay) {
    return {
      status: 'ON_TIME',
      lateMinutes: 0,
      requiredCheckOutTime: effectiveSchedule.endTime || '18:00'
    };
  }

  const lateThreshold = Number(company?.settings?.lateThresholdMinutes ?? 15);
  const enforceLateMakeup = company?.settings?.enforceLateMakeup !== false;

  const shiftStart = parseTimeOnDate(shiftDateObj, effectiveSchedule.startTime);
  const shiftEnd = parseTimeOnDate(shiftDateObj, effectiveSchedule.endTime);
  if (shiftEnd <= shiftStart) {
    // Overnight shift end is on the next calendar day
    shiftEnd.setDate(shiftEnd.getDate() + 1);
  }

  const diffMins = Math.max(0, Math.round((now.getTime() - shiftStart.getTime()) / 60000));
  const isLate = diffMins > lateThreshold;
  const lateMinutes = isLate ? diffMins : 0;

  let requiredCheckOutTime = effectiveSchedule.endTime || '18:00';
  if (isLate && enforceLateMakeup) {
    const reqOutDate = new Date(shiftEnd.getTime() + lateMinutes * 60000);
    requiredCheckOutTime = formatTimeHHMM(reqOutDate);
  }

  return {
    status: isLate ? 'LATE' : 'ON_TIME',
    lateMinutes,
    requiredCheckOutTime
  };
}

/**
 * Computes CHECK_OUT status, earlyLeaveMinutes (against requiredCheckOutTime if late make-up applies),
 * and overtimeMinutes (using company's 1-hour / 60m overtimeThresholdMinutes bar).
 */
function evaluateCheckOutDetails(now, shiftDateObj, company, effectiveSchedule, matchingCheckInLog) {
  if (effectiveSchedule.isOffDay) {
    return {
      status: 'ON_TIME',
      earlyLeaveMinutes: 0,
      overtimeMinutes: 0
    };
  }

  const overtimeThreshold = Number(company?.settings?.overtimeThresholdMinutes ?? 60);
  const enforceLateMakeup = company?.settings?.enforceLateMakeup !== false;

  const shiftStart = parseTimeOnDate(shiftDateObj, effectiveSchedule.startTime);
  const shiftEnd = parseTimeOnDate(shiftDateObj, effectiveSchedule.endTime);
  if (shiftEnd <= shiftStart) {
    shiftEnd.setDate(shiftEnd.getDate() + 1);
  }

  const checkInLateMins = Number(matchingCheckInLog?.lateMinutes || 0);
  const targetEnd =
    enforceLateMakeup && checkInLateMins > 0
      ? new Date(shiftEnd.getTime() + checkInLateMins * 60000)
      : shiftEnd;

  const diffFromTargetMins = Math.round((now.getTime() - targetEnd.getTime()) / 60000);

  let earlyLeaveMinutes = 0;
  let status = 'ON_TIME';
  if (diffFromTargetMins < -10) {
    earlyLeaveMinutes = Math.abs(diffFromTargetMins);
    status = 'EARLY_LEAVE';
  }

  const rawAfterShiftEndMins = Math.max(0, Math.round((now.getTime() - shiftEnd.getTime()) / 60000));
  const overtimeMinutes = rawAfterShiftEndMins >= overtimeThreshold ? rawAfterShiftEndMins : 0;

  return {
    status,
    earlyLeaveMinutes,
    overtimeMinutes
  };
}

// POST /api/attendance/scan — Triggered when employee scans the Kiosk QR code on their mobile browser
router.post('/scan', requireAuth, requireEmployee, async (req, res) => {
  try {
    const { qrToken, latitude, longitude } = req.body;
    if (!qrToken) {
      return res.status(400).json({ message: 'QR kod anahtarı bulunamadı.' });
    }

    let decodedQr;
    try {
      decodedQr = jwt.verify(qrToken, QR_SECRET);
    } catch (err) {
      return res.status(400).json({
        expired: true,
        message: 'QR kodun süresi doldu veya geçersiz. Lütfen Kiosk ekranındaki güncel QR kodu tekrar okutun.'
      });
    }

    // Fetch fresh employee document including branchTransfers
    const employee = await Employee.findById(req.auth.id);
    if (!employee || !employee.isActive) {
      return res.status(404).json({ message: 'Personel kaydı bulunamadı.' });
    }

    const now = new Date();
    const { start, end } = getDayBounds(now);
    const todayKey = toDateKey(now);

    const homeCompanyIdStr = employee.companyId.toString();
    const scannedCompanyIdStr = String(decodedQr.companyId);

    // Check if employee is scanning their home branch QR OR an active temporary assignment branch QR!
    const activeTransfer = (employee.branchTransfers || []).find(
      (tr) =>
        String(tr.toCompanyId) === scannedCompanyIdStr &&
        new Date(tr.startDate) <= end &&
        new Date(tr.endDate) >= start
    );

    if (scannedCompanyIdStr !== homeCompanyIdStr && !activeTransfer) {
      return res.status(403).json({
        message: 'Bu QR kod çalıştığınız veya geçici görevlendirildiğiniz şubeye ait değil.'
      });
    }

    // Fetch the scanned branch (host branch or home branch) so we use ITS GPS coordinates & settings!
    const company = await Company.findById(scannedCompanyIdStr);
    if (!company) {
      return res.status(404).json({ message: 'Şirket / Şube bulunamadı.' });
    }

    // Overnight shift support (00:00 - 05:00): check if there is an unclosed CHECK_IN from yesterday
    const yesterdayDate = new Date(start.getTime() - 24 * 60 * 60 * 1000);
    const yesterdayKey = toDateKey(yesterdayDate);
    const yesterdayBounds = getDayBounds(yesterdayDate);

    const [todayLogs, yesterdayLogs] = await Promise.all([
      AttendanceLog.find({
        employeeId: employee._id,
        companyId: company._id,
        timestamp: { $gte: start, $lte: end }
      }).sort({ timestamp: 1 }),
      now.getHours() < 6
        ? AttendanceLog.find({
            employeeId: employee._id,
            companyId: company._id,
            timestamp: { $gte: yesterdayBounds.start, $lte: yesterdayBounds.end }
          }).sort({ timestamp: 1 })
        : Promise.resolve([])
    ]);

    const lastLogToday = todayLogs.length ? todayLogs[todayLogs.length - 1] : null;
    const lastLogYesterday = yesterdayLogs.length ? yesterdayLogs[yesterdayLogs.length - 1] : null;

    // Cooldown check against most recent scan
    const mostRecentLog = lastLogToday || lastLogYesterday;
    const cooldownSeconds = Number(company.settings?.scanCooldownSeconds ?? 60);
    if (mostRecentLog) {
      const elapsedSeconds = Math.floor((now.getTime() - new Date(mostRecentLog.timestamp).getTime()) / 1000);
      if (elapsedSeconds < cooldownSeconds) {
        return res.status(429).json({
          cooldown: true,
          remainingSeconds: cooldownSeconds - elapsedSeconds,
          message: `Az önce işlem yaptınız (${mostRecentLog.type === 'CHECK_IN' ? 'Giriş' : 'Çıkış'}). Çift okumayı önlemek için lütfen ${cooldownSeconds - elapsedSeconds} saniye bekleyin.`
        });
      }
    }

    // Determine if this scan closes an overnight shift from yesterday
    const isClosingYesterdayOvernight =
      !lastLogToday && now.getHours() < 6 && lastLogYesterday && lastLogYesterday.type === 'CHECK_IN';

    const effectiveShiftDateObj = isClosingYesterdayOvernight ? yesterdayDate : now;
    const effectiveShiftDateKey = isClosingYesterdayOvernight ? yesterdayKey : todayKey;

    const shiftDoc = await ShiftAssignment.findOne({
      employeeId: employee._id,
      companyId: company._id,
      dateKey: effectiveShiftDateKey
    });

    const effectiveSchedule = resolveScheduleForDate(employee, company, shiftDoc, effectiveShiftDateObj);
    const nextType = isClosingYesterdayOvernight
      ? 'CHECK_OUT'
      : !lastLogToday || lastLogToday.type === 'CHECK_OUT'
      ? 'CHECK_IN'
      : 'CHECK_OUT';

    const gpsResult = evaluateGpsProximity(company, latitude, longitude);

    let status = 'ON_TIME';
    let lateMinutes = 0;
    let earlyLeaveMinutes = 0;
    let overtimeMinutes = 0;
    let requiredCheckOutTime = '';

    if (nextType === 'CHECK_IN') {
      const inDetails = evaluateCheckInDetails(now, effectiveShiftDateObj, company, effectiveSchedule);
      status = inDetails.status;
      lateMinutes = inDetails.lateMinutes;
      requiredCheckOutTime = inDetails.requiredCheckOutTime;
    } else {
      const matchingIn = isClosingYesterdayOvernight
        ? lastLogYesterday
        : [...todayLogs].reverse().find((l) => l.type === 'CHECK_IN');
      const outDetails = evaluateCheckOutDetails(
        now,
        effectiveShiftDateObj,
        company,
        effectiveSchedule,
        matchingIn
      );
      status = outDetails.status;
      earlyLeaveMinutes = outDetails.earlyLeaveMinutes;
      overtimeMinutes = outDetails.overtimeMinutes;
      requiredCheckOutTime = matchingIn?.requiredCheckOutTime || effectiveSchedule.endTime;
    }

    const log = await AttendanceLog.create({
      employeeId: employee._id,
      companyId: company._id,
      type: nextType,
      timestamp: now,
      shiftDateKey: effectiveShiftDateKey,
      status,
      method: 'QR_KIOSK',
      lateMinutes,
      earlyLeaveMinutes,
      overtimeMinutes,
      requiredCheckOutTime,
      gps: gpsResult
    });

    const timeFormatted = now.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
    let message = '';
    if (nextType === 'CHECK_IN') {
      if (lateMinutes > 0 && company.settings?.enforceLateMakeup !== false) {
        message = `Hoş geldiniz ${employee.firstName}! Giriş: ${timeFormatted} (${lateMinutes} dk gecikme). Geç kalma telafisi nedeniyle bugünkü çıkış saatiniz: ${requiredCheckOutTime}`;
      } else {
        message = `Hoş geldiniz ${employee.firstName}! Giriş saatiniz: ${timeFormatted} (${company.name} — Vardiya: ${effectiveSchedule.startTime}–${effectiveSchedule.endTime})`;
      }
    } else {
      if (earlyLeaveMinutes > 0) {
        message = `Çıkış kaydedildi (${timeFormatted}) ancak zorunlu çıkış saatinizden (${requiredCheckOutTime}) ${earlyLeaveMinutes} dk erken çıktınız.`;
      } else if (overtimeMinutes > 0) {
        message = `İyi akşamlar ${employee.firstName}! Çıkış: ${timeFormatted} (+${overtimeMinutes} dk Fazla Mesai kaydedildi).`;
      } else {
        message = `İyi akşamlar ${employee.firstName}! Çıkış saatiniz: ${timeFormatted}`;
      }
    }

    return res.status(201).json({
      message,
      log,
      effectiveSchedule,
      gps: gpsResult,
      employee: {
        firstName: employee.firstName,
        lastName: employee.lastName,
        role: employee.role,
        companyName: company.name
      }
    });
  } catch (err) {
    console.error('[Attendance:Scan]', err);
    return res.status(500).json({ message: 'QR okuma işlemi sırasında hata oluştu.' });
  }
});

// POST /api/attendance/online-check — Remote check-in/out for 'Online' workMode employees
router.post('/online-check', requireAuth, requireEmployee, async (req, res) => {
  try {
    const employee = await Employee.findById(req.auth.id);
    const company = await Company.findById(req.auth.companyId);
    if (!company || !employee) {
      return res.status(404).json({ message: 'Şirket bulunamadı.' });
    }

    if (employee.workMode !== 'Online' || company.settings?.allowOnlineRemoteCheckIn === false) {
      return res.status(403).json({
        message: 'Uzaktan (Online) giriş yetkiniz bulunmuyor. Lütfen ofisteki Kiosk QR kodunu okutun.'
      });
    }

    const now = new Date();
    const { start, end } = getDayBounds(now);
    const todayKey = toDateKey(now);

    const [todayLogs, todayShift] = await Promise.all([
      AttendanceLog.find({
        employeeId: employee._id,
        companyId: company._id,
        timestamp: { $gte: start, $lte: end }
      }).sort({ timestamp: 1 }),
      ShiftAssignment.findOne({ employeeId: employee._id, dateKey: todayKey })
    ]);

    const lastLogToday = todayLogs.length ? todayLogs[todayLogs.length - 1] : null;
    const effectiveSchedule = resolveScheduleForDate(employee, company, todayShift, now);
    const nextType = !lastLogToday || lastLogToday.type === 'CHECK_OUT' ? 'CHECK_IN' : 'CHECK_OUT';

    let status = 'ON_TIME';
    let lateMinutes = 0;
    let earlyLeaveMinutes = 0;
    let overtimeMinutes = 0;
    let requiredCheckOutTime = '';

    if (nextType === 'CHECK_IN') {
      const inDetails = evaluateCheckInDetails(now, now, company, effectiveSchedule);
      status = inDetails.status;
      lateMinutes = inDetails.lateMinutes;
      requiredCheckOutTime = inDetails.requiredCheckOutTime;
    } else {
      const matchingIn = [...todayLogs].reverse().find((l) => l.type === 'CHECK_IN');
      const outDetails = evaluateCheckOutDetails(now, now, company, effectiveSchedule, matchingIn);
      status = outDetails.status;
      earlyLeaveMinutes = outDetails.earlyLeaveMinutes;
      overtimeMinutes = outDetails.overtimeMinutes;
      requiredCheckOutTime = matchingIn?.requiredCheckOutTime || effectiveSchedule.endTime;
    }

    const log = await AttendanceLog.create({
      employeeId: employee._id,
      companyId: company._id,
      type: nextType,
      timestamp: now,
      shiftDateKey: todayKey,
      status,
      method: 'ONLINE_PORTAL',
      lateMinutes,
      earlyLeaveMinutes,
      overtimeMinutes,
      requiredCheckOutTime
    });

    const timeFormatted = now.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
    return res.status(201).json({
      message:
        nextType === 'CHECK_IN'
          ? `Online mesai girişiniz kaydedildi (${timeFormatted}).`
          : `Online mesai çıkışınız kaydedildi (${timeFormatted}).`,
      log
    });
  } catch (err) {
    console.error('[Attendance:OnlineCheck]', err);
    return res.status(500).json({ message: 'Online giriş/çıkış kaydedilirken hata oluştu.' });
  }
});

// POST /api/attendance/manual — Moderator manual log addition / forgotten check-out fix
router.post('/manual', requireAuth, requireModerator, async (req, res) => {
  try {
    const { companyId, employeeId, type, timestamp, note } = req.body;
    const company = await verifyCompanyOwnership(req.auth, companyId);
    if (!company) {
      return res.status(404).json({ message: 'Şirket bulunamadı.' });
    }

    const employee = await Employee.findById(employeeId);
    if (!employee) {
      return res.status(404).json({ message: 'Personel bulunamadı.' });
    }

    const logTime = timestamp ? new Date(timestamp) : new Date();
    const dateKey = toDateKey(logTime);
    const shiftDoc = await ShiftAssignment.findOne({
      employeeId: employee._id,
      dateKey
    });
    const effectiveSchedule = resolveScheduleForDate(employee, company, shiftDoc, logTime);

    let status = 'ON_TIME';
    let lateMinutes = 0;
    let earlyLeaveMinutes = 0;
    let overtimeMinutes = 0;
    let requiredCheckOutTime = '';

    if (type === 'CHECK_IN') {
      const inDetails = evaluateCheckInDetails(logTime, logTime, company, effectiveSchedule);
      status = inDetails.status;
      lateMinutes = inDetails.lateMinutes;
      requiredCheckOutTime = inDetails.requiredCheckOutTime;
    } else {
      const outDetails = evaluateCheckOutDetails(logTime, logTime, company, effectiveSchedule, null);
      status = outDetails.status;
      earlyLeaveMinutes = outDetails.earlyLeaveMinutes;
      overtimeMinutes = outDetails.overtimeMinutes;
    }

    const log = await AttendanceLog.create({
      employeeId: employee._id,
      companyId: company._id,
      type,
      timestamp: logTime,
      shiftDateKey: dateKey,
      status,
      method: 'MANUAL_MODERATOR',
      lateMinutes,
      earlyLeaveMinutes,
      overtimeMinutes,
      requiredCheckOutTime,
      note: note || 'Yönetici tarafından manuel eklendi'
    });

    await recordAuditLog({
      company,
      reqAuth: req.auth,
      actionType: 'MANUAL_ATTENDANCE_ADDED',
      targetName: `${employee.firstName} ${employee.lastName}`,
      summary: `${employee.firstName} ${employee.lastName} için manuel ${type === 'CHECK_IN' ? 'GİRİŞ' : 'ÇIKIŞ'} kaydı eklendi (${logTime.toLocaleString('tr-TR')}).`
    });

    return res.status(201).json({
      message: 'Manuel giriş/çıkış kaydı eklendi.',
      log
    });
  } catch (err) {
    console.error('[Attendance:Manual]', err);
    return res.status(500).json({ message: 'Manuel kayıt eklenirken hata oluştu.' });
  }
});

// GET /api/attendance/my-status — Employee mobile portal personal status, leave balance, vacations, transfers & 7-day shift plan
router.get('/my-status', requireAuth, requireEmployee, async (req, res) => {
  try {
    const employee = await Employee.findById(req.auth.id).populate('companyId', 'name settings location');
    const homeCompany = employee.companyId;
    const now = new Date();
    const { start, end } = getDayBounds(now);
    const todayKey = toDateKey(now);

    const activeTransfer = (employee.branchTransfers || []).find(
      (tr) => new Date(tr.startDate) <= end && new Date(tr.endDate) >= start
    );

    const dayOfW = now.getDay();
    const diffToMon = dayOfW === 0 ? -6 : 1 - dayOfW;
    const monday = new Date(now);
    monday.setDate(now.getDate() + diffToMon);
    monday.setHours(0, 0, 0, 0);

    const weekDates = [];
    const weekKeys = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      weekDates.push(d);
      weekKeys.push(toDateKey(d));
    }

    const [todayLogs, recentLogs, vacations, weekShifts] = await Promise.all([
      AttendanceLog.find({
        employeeId: employee._id,
        $or: [{ shiftDateKey: todayKey }, { timestamp: { $gte: start, $lte: end } }]
      })
        .populate('companyId', 'name')
        .sort({ timestamp: 1 }),
      AttendanceLog.find({ employeeId: employee._id })
        .populate('companyId', 'name')
        .sort({ timestamp: -1 })
        .limit(20),
      Vacation.find({ employeeId: employee._id }).sort({ createdAt: -1 }).limit(20),
      ShiftAssignment.find({ employeeId: employee._id, dateKey: { $in: weekKeys } }).populate(
        'companyId',
        'name'
      )
    ]);

    const shiftMap = new Map(weekShifts.map((s) => [s.dateKey, s]));
    const weeklySchedule = weekDates.map((d) => {
      const key = toDateKey(d);
      const dayStart = new Date(`${key}T00:00:00`);
      const dayEnd = new Date(`${key}T23:59:59.999`);
      const transferForDay = (employee.branchTransfers || []).find(
        (tr) => new Date(tr.startDate) <= dayEnd && new Date(tr.endDate) >= dayStart
      );

      const shiftDoc = shiftMap.get(key);
      const resolved = resolveScheduleForDate(employee, homeCompany, shiftDoc, d);
      const branchName =
        shiftDoc?.companyId?.name ||
        transferForDay?.toCompanyName ||
        homeCompany?.name ||
        'Ana Şube';

      return {
        dateKey: key,
        dayName: d.toLocaleDateString('tr-TR', { weekday: 'short' }),
        dayNum: d.toLocaleDateString('tr-TR', { day: '2-digit', month: 'short' }),
        isToday: key === todayKey,
        branchName,
        isTransferredDay: Boolean(transferForDay),
        ...resolved
      };
    });

    const lastLogToday = todayLogs.length ? todayLogs[todayLogs.length - 1] : null;
    const firstInToday = todayLogs.find((l) => l.type === 'CHECK_IN') || null;
    const currentlyIn = lastLogToday?.type === 'CHECK_IN';
    const annualLeaveTotal = employee.annualLeaveTotal ?? 14;
    const annualLeaveUsed = employee.annualLeaveUsed ?? 0;

    return res.json({
      currentlyIn,
      lastLogToday,
      firstInToday,
      todayLogs,
      recentLogs,
      vacations,
      activeTransfer: activeTransfer || null,
      branchTransfers: employee.branchTransfers || [],
      isBranchManager: Boolean(employee.isBranchManager),
      hasPasskey: Boolean(employee.passkey?.credentialId),
      passkeyDeviceName: employee.passkey?.deviceName || '',
      kvkkApprovedAt: employee.kvkkApprovedAt || null,
      scheduleType: employee.scheduleType || 'FIXED',
      weeklySchedule,
      annualLeaveTotal,
      annualLeaveUsed,
      annualLeaveRemaining: Math.max(0, annualLeaveTotal - annualLeaveUsed)
    });
  } catch (err) {
    console.error('[Attendance:MyStatus]', err);
    return res.status(500).json({ message: 'Durum bilgisi alınırken hata oluştu.' });
  }
});

// GET /api/attendance/live-report?companyId=... — Real-time dashboard report for Moderator / Branch Manager
router.get('/live-report', requireAuth, requireModerator, async (req, res) => {
  try {
    const { companyId, date } = req.query;
    const company = await verifyCompanyOwnership(req.auth, companyId);
    if (!company) {
      return res.status(404).json({ message: 'Şirket bulunamadı.' });
    }

    const targetDate = date ? new Date(date) : new Date();
    const { start, end } = getDayBounds(targetDate);
    const todayKey = toDateKey(targetDate);

    const yesterdayDate = new Date(start.getTime() - 24 * 60 * 60 * 1000);
    const yesterdayBounds = getDayBounds(yesterdayDate);

    // Include home employees of this branch AND employees temporarily transferred into this branch today
    const [activeEmployees, todayLogs, yesterdayLogs, approvedVacations, todayShifts] = await Promise.all([
      Employee.find({
        isActive: true,
        $or: [
          { companyId: company._id },
          {
            branchTransfers: {
              $elemMatch: {
                toCompanyId: company._id,
                startDate: { $lte: end },
                endDate: { $gte: start }
              }
            }
          }
        ]
      })
        .select('-passwordHash -inviteTokenHash')
        .populate('companyId', 'name')
        .sort({ firstName: 1 }),
      AttendanceLog.find({
        companyId: company._id,
        $or: [{ shiftDateKey: todayKey }, { timestamp: { $gte: start, $lte: end } }]
      })
        .populate('employeeId', 'firstName lastName role workMode')
        .sort({ timestamp: 1 }),
      AttendanceLog.find({
        companyId: company._id,
        timestamp: { $gte: yesterdayBounds.start, $lte: yesterdayBounds.end }
      }).sort({ timestamp: 1 }),
      Vacation.find({
        companyId: company._id,
        status: 'APPROVED',
        startDate: { $lte: end },
        endDate: { $gte: start }
      }),
      ShiftAssignment.find({
        companyId: company._id,
        dateKey: todayKey
      })
    ]);

    const onVacationSet = new Set(approvedVacations.map((v) => v.employeeId.toString()));
    const shiftByEmp = new Map(todayShifts.map((s) => [s.employeeId.toString(), s]));

    const yesterdayByEmp = new Map();
    for (const yLog of yesterdayLogs) {
      yesterdayByEmp.set(yLog.employeeId.toString(), yLog);
    }

    const logsByEmp = new Map();
    for (const log of todayLogs) {
      const empId = log.employeeId?._id?.toString() || log.employeeId?.toString();
      if (!logsByEmp.has(empId)) logsByEmp.set(empId, []);
      logsByEmp.get(empId).push(log);
    }

    const currentlyIn = [];
    const checkedOut = [];
    const lateArrivals = [];
    const absentees = [];
    const onLeave = [];
    const missingYesterdayCheckOut = [];
    let gpsFlaggedCount = 0;

    const roster = activeEmployees.map((emp) => {
      const empId = emp._id.toString();
      const homeCompanyIdStr = emp.companyId?._id?.toString() || emp.companyId?.toString();
      const isTransferredHere = String(homeCompanyIdStr) !== String(company._id);

      const empLogs = logsByEmp.get(empId) || [];
      const firstCheckIn = empLogs.find((l) => l.type === 'CHECK_IN') || null;
      const lastLog = empLogs.length ? empLogs[empLogs.length - 1] : null;
      const lastCheckOut = [...empLogs].reverse().find((l) => l.type === 'CHECK_OUT') || null;
      const isOnVacation = onVacationSet.has(empId);

      const effectiveSchedule = resolveScheduleForDate(
        emp,
        company,
        shiftByEmp.get(empId),
        targetDate
      );

      const yLast = yesterdayByEmp.get(empId);
      const forgotYesterdayOut = yLast && yLast.type === 'CHECK_IN';
      if (forgotYesterdayOut) {
        missingYesterdayCheckOut.push({
          employeeId: emp._id,
          name: `${emp.firstName} ${emp.lastName}`,
          lastCheckInTime: yLast.timestamp
        });
      }

      let liveState = 'ABSENT';
      if (lastLog?.type === 'CHECK_IN') {
        liveState = 'IN';
      } else if (lastLog?.type === 'CHECK_OUT') {
        liveState = 'OUT';
      } else if (isOnVacation) {
        liveState = 'ON_LEAVE';
      } else if (effectiveSchedule.isOffDay) {
        liveState = 'OFF_DAY';
      }

      const isLate = firstCheckIn?.status === 'LATE' || (firstCheckIn?.lateMinutes || 0) > 0;
      const isEarlyLeave = lastCheckOut?.status === 'EARLY_LEAVE' || (lastCheckOut?.earlyLeaveMinutes || 0) > 0;
      const gpsInfo = firstCheckIn?.gps || lastLog?.gps || null;
      if (gpsInfo?.flagged) {
        gpsFlaggedCount++;
      }

      const item = {
        _id: emp._id,
        firstName: emp.firstName,
        lastName: emp.lastName,
        role: emp.role,
        isBranchManager: Boolean(emp.isBranchManager),
        isTransferredHere,
        homeCompanyName: emp.companyId?.name || '',
        workMode: emp.workMode,
        employmentType: emp.employmentType,
        scheduleType:
          emp.scheduleType === 'DYNAMIC' || effectiveSchedule.source === 'DYNAMIC'
            ? 'DYNAMIC'
            : 'FIXED',
        effectiveSchedule,
        liveState,
        isLate,
        lateMinutes: firstCheckIn?.lateMinutes || 0,
        requiredCheckOutTime: firstCheckIn?.requiredCheckOutTime || effectiveSchedule.endTime,
        isEarlyLeave,
        earlyLeaveMinutes: lastCheckOut?.earlyLeaveMinutes || 0,
        overtimeMinutes: lastCheckOut?.overtimeMinutes || 0,
        gps: gpsInfo,
        forgotYesterdayOut: Boolean(forgotYesterdayOut),
        firstCheckInTime: firstCheckIn?.timestamp || null,
        lastCheckOutTime: lastCheckOut?.timestamp || null,
        lastActionTime: lastLog?.timestamp || null,
        logsCount: empLogs.length
      };

      if (liveState === 'IN') currentlyIn.push(item);
      else if (liveState === 'OUT') checkedOut.push(item);
      else if (liveState === 'ON_LEAVE' || liveState === 'OFF_DAY') onLeave.push(item);
      else absentees.push(item);

      if (isLate) lateArrivals.push(item);

      return item;
    });

    return res.json({
      date: targetDate.toISOString(),
      summary: {
        totalActiveStaff: activeEmployees.length,
        currentlyInCount: currentlyIn.length,
        checkedOutCount: checkedOut.length,
        lateCount: lateArrivals.length,
        onLeaveCount: onLeave.length,
        absentCount: absentees.length,
        gpsFlaggedCount,
        missingYesterdayCheckOutCount: missingYesterdayCheckOut.length
      },
      roster,
      missingYesterdayCheckOut,
      recentFeed: [...todayLogs].reverse().slice(0, 25)
    });
  } catch (err) {
    console.error('[Attendance:LiveReport]', err);
    return res.status(500).json({ message: 'Canlı rapor hesaplanırken hata oluştu.' });
  }
});

// GET /api/attendance/monthly-summary?companyId=...&month=2026-11
router.get('/monthly-summary', requireAuth, requireModerator, async (req, res) => {
  try {
    const { companyId, month } = req.query;
    const company = await verifyCompanyOwnership(req.auth, companyId);
    if (!company) {
      return res.status(404).json({ message: 'Şirket bulunamadı.' });
    }

    const now = new Date();
    const [yearStr, monthStr] = (month || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`).split('-');
    const year = Number(yearStr);
    const monthIndex = Number(monthStr) - 1;

    const monthStart = new Date(year, monthIndex, 1, 0, 0, 0, 0);
    const monthEnd = new Date(year, monthIndex + 1, 0, 23, 59, 59, 999);
    const daysInMonth = monthEnd.getDate();

    const startKey = `${year}-${String(monthIndex + 1).padStart(2, '0')}-01`;
    const endKey = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(daysInMonth).padStart(2, '0')}`;

    // Include home employees of this branch AND employees temporarily transferred here during this month
    const employees = await Employee.find({
      isActive: true,
      $or: [
        { companyId: company._id },
        {
          branchTransfers: {
            $elemMatch: {
              toCompanyId: company._id,
              startDate: { $lte: monthEnd },
              endDate: { $gte: monthStart }
            }
          }
        }
      ]
    })
      .select('-passwordHash -inviteTokenHash')
      .populate('companyId', 'name')
      .sort({ firstName: 1 });

    const empIds = employees.map((e) => e._id);

    // Fetch ALL attendance logs & shifts across ALL branches for these employees so cross-branch work combines into 1 unified puantaj row!
    const [logs, approvedVacations, monthShifts] = await Promise.all([
      AttendanceLog.find({
        employeeId: { $in: empIds },
        timestamp: { $gte: monthStart, $lte: new Date(monthEnd.getTime() + 6 * 3600 * 1000) }
      })
        .populate('companyId', 'name')
        .sort({ timestamp: 1 }),
      Vacation.find({
        employeeId: { $in: empIds },
        status: 'APPROVED',
        startDate: { $lte: monthEnd },
        endDate: { $gte: monthStart }
      }),
      ShiftAssignment.find({
        employeeId: { $in: empIds },
        dateKey: { $gte: startKey, $lte: endKey }
      })
    ]);

    const clampEarlyCheckIn = company.settings?.clampEarlyCheckIn !== false;
    const overtimeThresholdMinutes = Number(company.settings?.overtimeThresholdMinutes ?? 60);
    const breakMinutes = Number(company.settings?.breakMinutes ?? 60);
    const officialHolidays = new Set(company.settings?.officialHolidays || []);

    const summaryRows = employees.map((emp) => {
      const empId = emp._id.toString();
      const homeCompanyIdStr = emp.companyId?._id?.toString() || emp.companyId?.toString();
      const isTransferredHere = String(homeCompanyIdStr) !== String(company._id);

      const empLogs = logs.filter((l) => l.employeeId.toString() === empId);
      const empVacations = approvedVacations.filter((v) => v.employeeId.toString() === empId);
      const empShifts = monthShifts.filter((s) => s.employeeId.toString() === empId);
      const shiftMap = new Map(empShifts.map((s) => [s.dateKey, s]));

      const dailyMap = {};
      let workedDays = 0;
      let holidayWorkedDays = 0;
      let lateDays = 0;
      let totalLateMinutes = 0;
      let earlyLeaveDays = 0;
      let totalEarlyLeaveMinutes = 0;
      let totalNormalMinutes = 0;
      let totalOvertimeMinutes = 0;
      let totalMissingMinutes = 0;
      let missingCheckoutDays = 0;
      let gpsFlaggedDays = 0;

      for (let d = 1; d <= daysInMonth; d++) {
        const dayStart = new Date(year, monthIndex, d, 0, 0, 0, 0);
        const dayEnd = new Date(year, monthIndex, d, 23, 59, 59, 999);
        const dayKey = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

        // Match logs either by shiftDateKey (for overnight shifts) or timestamp within day
        const dayLogs = empLogs.filter(
          (l) => l.shiftDateKey === dayKey || (!l.shiftDateKey && l.timestamp >= dayStart && l.timestamp <= dayEnd)
        );
        const onVac = empVacations.find((v) => v.startDate <= dayEnd && v.endDate >= dayStart);
        const effectiveSchedule = resolveScheduleForDate(emp, company, shiftMap.get(dayKey), dayStart);
        const isOfficialHoliday = officialHolidays.has(dayKey);

        const shiftStart = parseTimeOnDate(dayStart, effectiveSchedule.startTime);
        const shiftEnd = parseTimeOnDate(dayStart, effectiveSchedule.endTime);
        if (shiftEnd <= shiftStart) {
          shiftEnd.setDate(shiftEnd.getDate() + 1);
        }
        const scheduledGrossMins = Math.max(0, Math.round((shiftEnd - shiftStart) / 60000));
        const scheduledNetMins =
          scheduledGrossMins > 240 ? Math.max(0, scheduledGrossMins - breakMinutes) : scheduledGrossMins;

        if (dayLogs.length > 0) {
          workedDays++;
          if (effectiveSchedule.isOffDay || isOfficialHoliday) {
            holidayWorkedDays++;
          }

          const firstIn = dayLogs.find((l) => l.type === 'CHECK_IN');
          const lastOut = [...dayLogs].reverse().find((l) => l.type === 'CHECK_OUT');
          const workedBranchName =
            firstIn?.companyId?.name || lastOut?.companyId?.name || company.name;

          const dayLateMins =
            firstIn?.lateMinutes ||
            (firstIn && !effectiveSchedule.isOffDay && firstIn.timestamp > shiftStart
              ? Math.max(0, Math.round((firstIn.timestamp - shiftStart) / 60000))
              : 0);

          if (firstIn?.status === 'LATE' || dayLateMins > (company.settings?.lateThresholdMinutes ?? 15)) {
            lateDays++;
            totalLateMinutes += dayLateMins;
          }

          const dayEarlyMins =
            lastOut?.earlyLeaveMinutes ||
            (lastOut && !effectiveSchedule.isOffDay && lastOut.timestamp < shiftEnd
              ? Math.max(0, Math.round((shiftEnd - lastOut.timestamp) / 60000))
              : 0);

          if (lastOut?.status === 'EARLY_LEAVE' || dayEarlyMins > 10) {
            earlyLeaveDays++;
            totalEarlyLeaveMinutes += dayEarlyMins;
          }

          if (dayLogs.some((l) => l.gps?.flagged)) {
            gpsFlaggedDays++;
          }

          let dayNetWorkedMins = 0;
          let dayOvertimeMins = 0;

          if (firstIn && lastOut && lastOut.timestamp > firstIn.timestamp) {
            // 1. Apply early check-in clamping (Vardiya 1 & 2 rule: checking in before shiftStart clamps to shiftStart)
            const effectiveIn =
              clampEarlyCheckIn && !effectiveSchedule.isOffDay && firstIn.timestamp < shiftStart
                ? shiftStart
                : firstIn.timestamp;

            // 2. Apply 1-hour overtime threshold (working < 60 mins past shiftEnd counts as 0 overtime and clamps to shiftEnd)
            const rawAfterShiftEnd =
              !effectiveSchedule.isOffDay && lastOut.timestamp > shiftEnd
                ? Math.round((lastOut.timestamp - shiftEnd) / 60000)
                : 0;

            let effectiveOut = lastOut.timestamp;
            if (!effectiveSchedule.isOffDay && lastOut.timestamp > shiftEnd) {
              if (rawAfterShiftEnd >= overtimeThresholdMinutes) {
                dayOvertimeMins = rawAfterShiftEnd;
                effectiveOut = shiftEnd; // Normal shift ends at shiftEnd; excess is counted in dayOvertimeMins
              } else {
                effectiveOut = shiftEnd; // Under 1h threshold -> clamp to shiftEnd
              }
            }

            const grossNormalMins = Math.max(0, Math.round((effectiveOut - effectiveIn) / 60000));
            dayNetWorkedMins =
              grossNormalMins > 240 ? Math.max(0, grossNormalMins - breakMinutes) : grossNormalMins;

            totalNormalMinutes += dayNetWorkedMins;
            totalOvertimeMinutes += dayOvertimeMins;

            if (!effectiveSchedule.isOffDay && dayNetWorkedMins < scheduledNetMins) {
              totalMissingMinutes += scheduledNetMins - dayNetWorkedMins;
            }
          } else if (firstIn && !lastOut && dayEnd < now) {
            missingCheckoutDays++;
          }

          dailyMap[dayKey] = {
            status: firstIn?.status === 'LATE' ? 'LATE' : 'PRESENT',
            checkIn: firstIn?.timestamp || null,
            checkOut: lastOut?.timestamp || null,
            requiredCheckOutTime: firstIn?.requiredCheckOutTime || effectiveSchedule.endTime,
            lateMinutes: dayLateMins,
            earlyLeaveMinutes: dayEarlyMins,
            overtimeMinutes: dayOvertimeMins,
            netWorkedMinutes: dayNetWorkedMins,
            branchName: workedBranchName,
            gpsFlagged: dayLogs.some((l) => l.gps?.flagged),
            isHolidayWork: effectiveSchedule.isOffDay || isOfficialHoliday,
            shift: `${effectiveSchedule.startTime}–${effectiveSchedule.endTime}`,
            missingCheckOut: Boolean(firstIn && !lastOut && dayEnd < now)
          };
        } else if (onVac) {
          dailyMap[dayKey] = {
            status: 'VACATION',
            vacationType: onVac.type
          };
        } else {
          if (!effectiveSchedule.isOffDay && !isOfficialHoliday && dayEnd < now) {
            totalMissingMinutes += scheduledNetMins;
          }
          dailyMap[dayKey] = {
            status: effectiveSchedule.isOffDay || isOfficialHoliday ? 'OFF_DAY' : 'NONE',
            shift:
              effectiveSchedule.isOffDay || isOfficialHoliday
                ? 'OFF'
                : `${effectiveSchedule.startTime}–${effectiveSchedule.endTime}`
          };
        }
      }

      const paidLeaveDays = empVacations
        .filter((v) => v.type === 'Ücretli')
        .reduce((acc, v) => acc + (v.daysCount || 1), 0);
      const unpaidLeaveDays = empVacations
        .filter((v) => v.type === 'Ücretsiz')
        .reduce((acc, v) => acc + (v.daysCount || 1), 0);
      const mazeretLeaveDays = empVacations
        .filter((v) => v.type === 'Mazeret')
        .reduce((acc, v) => acc + (v.daysCount || 1), 0);
      const raporluDays = empVacations
        .filter((v) => v.type === 'Raporlu')
        .reduce((acc, v) => acc + (v.daysCount || 1), 0);

      const annualLeaveTotal = emp.annualLeaveTotal ?? 14;
      const annualLeaveUsed = emp.annualLeaveUsed ?? 0;

      return {
        employee: {
          _id: emp._id,
          firstName: emp.firstName,
          lastName: emp.lastName,
          role: emp.role,
          isBranchManager: Boolean(emp.isBranchManager),
          isTransferredHere,
          homeCompanyName: emp.companyId?.name || '',
          workMode: emp.workMode,
          employmentType: emp.employmentType,
          scheduleType: emp.scheduleType || 'FIXED',
          shiftStartTime: emp.shiftStartTime || '09:00',
          shiftEndTime: emp.shiftEndTime || '18:00',
          annualLeaveTotal,
          annualLeaveUsed,
          annualLeaveRemaining: Math.max(0, annualLeaveTotal - annualLeaveUsed)
        },
        stats: {
          workedDays,
          holidayWorkedDays,
          normalWorkedHours: Math.round((totalNormalMinutes / 60) * 10) / 10,
          overtimeHours: Math.round((totalOvertimeMinutes / 60) * 10) / 10,
          totalWorkedHours: Math.round(((totalNormalMinutes + totalOvertimeMinutes) / 60) * 10) / 10,
          missingHours: Math.round((totalMissingMinutes / 60) * 10) / 10,
          lateDays,
          totalLateMinutes,
          earlyLeaveDays,
          totalEarlyLeaveMinutes,
          missingCheckoutDays,
          gpsFlaggedDays,
          paidLeaveDays,
          unpaidLeaveDays,
          mazeretLeaveDays,
          raporluDays
        },
        dailyMap
      };
    });

    return res.json({
      month: `${year}-${String(monthIndex + 1).padStart(2, '0')}`,
      daysInMonth,
      workDays: company.settings?.workDays || [1, 2, 3, 4, 5],
      settings: {
        breakMinutes,
        clampEarlyCheckIn,
        overtimeThresholdMinutes,
        enforceLateMakeup: company.settings?.enforceLateMakeup !== false
      },
      rows: summaryRows
    });
  } catch (err) {
    console.error('[Attendance:MonthlySummary]', err);
    return res.status(500).json({ message: 'Aylık özet hesaplanırken hata oluştu.' });
  }
});

module.exports = router;
