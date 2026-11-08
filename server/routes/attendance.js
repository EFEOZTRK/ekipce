const express = require('express');
const jwt = require('jsonwebtoken');
const AttendanceLog = require('../models/AttendanceLog');
const Employee = require('../models/Employee');
const Company = require('../models/Company');
const Vacation = require('../models/Vacation');
const ShiftAssignment = require('../models/ShiftAssignment');
const { requireAuth, requireModerator, requireEmployee, verifyCompanyOwnership } = require('../middleware/auth');
const { QR_SECRET } = require('./companies');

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
      label: shiftDoc.label || (shiftDoc.isOffDay ? 'İzin / OFF' : 'Vardiya')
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
    label: isOffDay ? 'Hafta Tatili' : 'Sabit Mesai'
  };
}

function evaluateCheckInStatus(now, company, effectiveSchedule) {
  const lateThreshold = Number(company?.settings?.lateThresholdMinutes ?? 15);
  const shiftStart = parseTimeOnDate(now, effectiveSchedule.startTime);
  const deadline = new Date(shiftStart.getTime() + lateThreshold * 60 * 1000);
  return now > deadline ? 'LATE' : 'ON_TIME';
}

function evaluateCheckOutStatus(now, effectiveSchedule) {
  const shiftEnd = parseTimeOnDate(now, effectiveSchedule.endTime);
  const earlyCutoff = new Date(shiftEnd.getTime() - 15 * 60 * 1000);
  return now < earlyCutoff ? 'EARLY_LEAVE' : 'ON_TIME';
}

// POST /api/attendance/scan — Triggered when employee scans the Kiosk QR code on their mobile browser
router.post('/scan', requireAuth, requireEmployee, async (req, res) => {
  try {
    const { qrToken } = req.body;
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

    const employee = req.auth.employee;
    const empCompanyId = req.auth.companyId;

    if (decodedQr.companyId !== empCompanyId) {
      return res.status(403).json({
        message: 'Bu QR kod çalıştığınız şirkete ait değil.'
      });
    }

    const company = await Company.findById(empCompanyId);
    if (!company) {
      return res.status(404).json({ message: 'Şirket bulunamadı.' });
    }

    const now = new Date();
    const { start, end } = getDayBounds(now);
    const todayKey = toDateKey(now);

    const [lastLogToday, todayShift] = await Promise.all([
      AttendanceLog.findOne({
        employeeId: employee._id,
        companyId: company._id,
        timestamp: { $gte: start, $lte: end }
      }).sort({ timestamp: -1 }),
      ShiftAssignment.findOne({ employeeId: employee._id, dateKey: todayKey })
    ]);

    const cooldownSeconds = Number(company.settings?.scanCooldownSeconds ?? 60);
    if (lastLogToday) {
      const elapsedSeconds = Math.floor((now.getTime() - new Date(lastLogToday.timestamp).getTime()) / 1000);
      if (elapsedSeconds < cooldownSeconds) {
        return res.status(429).json({
          cooldown: true,
          remainingSeconds: cooldownSeconds - elapsedSeconds,
          message: `Az önce işlem yaptınız (${lastLogToday.type === 'CHECK_IN' ? 'Giriş' : 'Çıkış'}). Çift okumayı önlemek için lütfen ${cooldownSeconds - elapsedSeconds} saniye bekleyin.`
        });
      }
    }

    const effectiveSchedule = resolveScheduleForDate(employee, company, todayShift, now);
    const nextType = !lastLogToday || lastLogToday.type === 'CHECK_OUT' ? 'CHECK_IN' : 'CHECK_OUT';
    const status =
      nextType === 'CHECK_IN'
        ? evaluateCheckInStatus(now, company, effectiveSchedule)
        : evaluateCheckOutStatus(now, effectiveSchedule);

    const log = await AttendanceLog.create({
      employeeId: employee._id,
      companyId: company._id,
      type: nextType,
      timestamp: now,
      status,
      method: 'QR_KIOSK'
    });

    const timeFormatted = now.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });

    return res.status(201).json({
      message:
        nextType === 'CHECK_IN'
          ? `Hoş geldiniz ${employee.firstName}! Giriş saatiniz: ${timeFormatted} (Vardiya: ${effectiveSchedule.startTime}–${effectiveSchedule.endTime})`
          : `İyi akşamlar ${employee.firstName}! Çıkış saatiniz: ${timeFormatted}`,
      log,
      effectiveSchedule,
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
    const employee = req.auth.employee;
    const company = await Company.findById(req.auth.companyId);
    if (!company) {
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

    const [lastLogToday, todayShift] = await Promise.all([
      AttendanceLog.findOne({
        employeeId: employee._id,
        companyId: company._id,
        timestamp: { $gte: start, $lte: end }
      }).sort({ timestamp: -1 }),
      ShiftAssignment.findOne({ employeeId: employee._id, dateKey: todayKey })
    ]);

    const effectiveSchedule = resolveScheduleForDate(employee, company, todayShift, now);
    const nextType = !lastLogToday || lastLogToday.type === 'CHECK_OUT' ? 'CHECK_IN' : 'CHECK_OUT';
    const status =
      nextType === 'CHECK_IN'
        ? evaluateCheckInStatus(now, company, effectiveSchedule)
        : evaluateCheckOutStatus(now, effectiveSchedule);

    const log = await AttendanceLog.create({
      employeeId: employee._id,
      companyId: company._id,
      type: nextType,
      timestamp: now,
      status,
      method: 'ONLINE_PORTAL'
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
    const company = await verifyCompanyOwnership(req.auth.id, companyId);
    if (!company) {
      return res.status(404).json({ message: 'Şirket bulunamadı.' });
    }

    const employee = await Employee.findOne({ _id: employeeId, companyId: company._id });
    if (!employee) {
      return res.status(404).json({ message: 'Personel bulunamadı.' });
    }

    const logTime = timestamp ? new Date(timestamp) : new Date();
    const shiftDoc = await ShiftAssignment.findOne({
      employeeId: employee._id,
      dateKey: toDateKey(logTime)
    });
    const effectiveSchedule = resolveScheduleForDate(employee, company, shiftDoc, logTime);

    const status =
      type === 'CHECK_IN'
        ? evaluateCheckInStatus(logTime, company, effectiveSchedule)
        : evaluateCheckOutStatus(logTime, effectiveSchedule);

    const log = await AttendanceLog.create({
      employeeId: employee._id,
      companyId: company._id,
      type,
      timestamp: logTime,
      status,
      method: 'MANUAL_MODERATOR',
      note: note || 'Yönetici tarafından manuel eklendi'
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

// GET /api/attendance/my-status — Employee mobile portal personal status, leave balance, vacations & 7-day shift plan
router.get('/my-status', requireAuth, requireEmployee, async (req, res) => {
  try {
    // Re-fetch fresh employee document so annualLeaveTotal & annualLeaveUsed are always up to date
    const employee = await Employee.findById(req.auth.id).populate('companyId', 'name settings');
    const company = employee.companyId;
    const now = new Date();
    const { start, end } = getDayBounds(now);

    // Build 7-day window starting from Monday of current week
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
        timestamp: { $gte: start, $lte: end }
      }).sort({ timestamp: 1 }),
      AttendanceLog.find({ employeeId: employee._id }).sort({ timestamp: -1 }).limit(20),
      Vacation.find({ employeeId: employee._id }).sort({ createdAt: -1 }).limit(20),
      ShiftAssignment.find({ employeeId: employee._id, dateKey: { $in: weekKeys } })
    ]);

    const shiftMap = new Map(weekShifts.map((s) => [s.dateKey, s]));
    const weeklySchedule = weekDates.map((d) => {
      const key = toDateKey(d);
      const resolved = resolveScheduleForDate(employee, company, shiftMap.get(key), d);
      return {
        dateKey: key,
        dayName: d.toLocaleDateString('tr-TR', { weekday: 'short' }),
        dayNum: d.toLocaleDateString('tr-TR', { day: '2-digit', month: 'short' }),
        isToday: key === toDateKey(now),
        ...resolved
      };
    });

    const lastLogToday = todayLogs.length ? todayLogs[todayLogs.length - 1] : null;
    const currentlyIn = lastLogToday?.type === 'CHECK_IN';
    const annualLeaveTotal = employee.annualLeaveTotal ?? 14;
    const annualLeaveUsed = employee.annualLeaveUsed ?? 0;

    return res.json({
      currentlyIn,
      lastLogToday,
      todayLogs,
      recentLogs,
      vacations,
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

// GET /api/attendance/live-report?companyId=... — Real-time dashboard report for Moderator
router.get('/live-report', requireAuth, requireModerator, async (req, res) => {
  try {
    const { companyId, date } = req.query;
    const company = await verifyCompanyOwnership(req.auth.id, companyId);
    if (!company) {
      return res.status(404).json({ message: 'Şirket bulunamadı.' });
    }

    const targetDate = date ? new Date(date) : new Date();
    const { start, end } = getDayBounds(targetDate);
    const todayKey = toDateKey(targetDate);

    const yesterdayDate = new Date(start.getTime() - 24 * 60 * 60 * 1000);
    const yesterdayBounds = getDayBounds(yesterdayDate);

    const [activeEmployees, todayLogs, yesterdayLogs, approvedVacations, todayShifts] = await Promise.all([
      Employee.find({ companyId: company._id, isActive: true })
        .select('-passwordHash -inviteTokenHash')
        .sort({ firstName: 1 }),
      AttendanceLog.find({
        companyId: company._id,
        timestamp: { $gte: start, $lte: end }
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

    const roster = activeEmployees.map((emp) => {
      const empId = emp._id.toString();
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

      let liveState = 'ABSENT'; // 'IN' | 'OUT' | 'ON_LEAVE' | 'OFF_DAY' | 'ABSENT'
      if (lastLog?.type === 'CHECK_IN') {
        liveState = 'IN';
      } else if (lastLog?.type === 'CHECK_OUT') {
        liveState = 'OUT';
      } else if (isOnVacation) {
        liveState = 'ON_LEAVE';
      } else if (effectiveSchedule.isOffDay) {
        liveState = 'OFF_DAY';
      }

      const isLate = firstCheckIn?.status === 'LATE';
      const isEarlyLeave = lastCheckOut?.status === 'EARLY_LEAVE';

      const item = {
        _id: emp._id,
        firstName: emp.firstName,
        lastName: emp.lastName,
        role: emp.role,
        workMode: emp.workMode,
        employmentType: emp.employmentType,
        scheduleType:
          emp.scheduleType === 'DYNAMIC' || effectiveSchedule.source === 'DYNAMIC'
            ? 'DYNAMIC'
            : 'FIXED',
        effectiveSchedule,
        liveState,
        isLate,
        isEarlyLeave,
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
    const company = await verifyCompanyOwnership(req.auth.id, companyId);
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

    const [employees, logs, approvedVacations, monthShifts] = await Promise.all([
      Employee.find({ companyId: company._id, isActive: true })
        .select('-passwordHash -inviteTokenHash')
        .sort({ firstName: 1 }),
      AttendanceLog.find({
        companyId: company._id,
        timestamp: { $gte: monthStart, $lte: monthEnd }
      }).sort({ timestamp: 1 }),
      Vacation.find({
        companyId: company._id,
        status: 'APPROVED',
        startDate: { $lte: monthEnd },
        endDate: { $gte: monthStart }
      }),
      ShiftAssignment.find({
        companyId: company._id,
        dateKey: { $gte: startKey, $lte: endKey }
      })
    ]);

    const summaryRows = employees.map((emp) => {
      const empId = emp._id.toString();
      const empLogs = logs.filter((l) => l.employeeId.toString() === empId);
      const empVacations = approvedVacations.filter((v) => v.employeeId.toString() === empId);
      const empShifts = monthShifts.filter((s) => s.employeeId.toString() === empId);
      const shiftMap = new Map(empShifts.map((s) => [s.dateKey, s]));

      const dailyMap = {};
      let workedDays = 0;
      let lateDays = 0;
      let earlyLeaveDays = 0;
      let totalWorkedMinutes = 0;
      let missingCheckoutDays = 0;

      for (let d = 1; d <= daysInMonth; d++) {
        const dayStart = new Date(year, monthIndex, d, 0, 0, 0, 0);
        const dayEnd = new Date(year, monthIndex, d, 23, 59, 59, 999);
        const dayKey = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

        const dayLogs = empLogs.filter((l) => l.timestamp >= dayStart && l.timestamp <= dayEnd);
        const onVac = empVacations.find((v) => v.startDate <= dayEnd && v.endDate >= dayStart);
        const effectiveSchedule = resolveScheduleForDate(emp, company, shiftMap.get(dayKey), dayStart);

        if (dayLogs.length > 0) {
          workedDays++;
          const firstIn = dayLogs.find((l) => l.type === 'CHECK_IN');
          const lastOut = [...dayLogs].reverse().find((l) => l.type === 'CHECK_OUT');

          if (firstIn?.status === 'LATE') lateDays++;
          if (lastOut?.status === 'EARLY_LEAVE') earlyLeaveDays++;

          // Exact clock-to-clock duration (so employer has exact time + timestamps for payroll)
          if (firstIn && lastOut && lastOut.timestamp > firstIn.timestamp) {
            const mins = Math.round((lastOut.timestamp - firstIn.timestamp) / (1000 * 60));
            totalWorkedMinutes += mins;
          } else if (firstIn && !lastOut && dayEnd < now) {
            missingCheckoutDays++;
          }

          dailyMap[dayKey] = {
            status: firstIn?.status === 'LATE' ? 'LATE' : 'PRESENT',
            checkIn: firstIn?.timestamp || null,
            checkOut: lastOut?.timestamp || null,
            shift: `${effectiveSchedule.startTime}–${effectiveSchedule.endTime}`,
            missingCheckOut: Boolean(firstIn && !lastOut && dayEnd < now)
          };
        } else if (onVac) {
          dailyMap[dayKey] = {
            status: 'VACATION',
            vacationType: onVac.type
          };
        } else {
          dailyMap[dayKey] = {
            status: effectiveSchedule.isOffDay ? 'OFF_DAY' : 'NONE',
            shift: effectiveSchedule.isOffDay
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

      const annualLeaveTotal = emp.annualLeaveTotal ?? 14;
      const annualLeaveUsed = emp.annualLeaveUsed ?? 0;

      return {
        employee: {
          _id: emp._id,
          firstName: emp.firstName,
          lastName: emp.lastName,
          role: emp.role,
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
          totalWorkedHours: Math.round((totalWorkedMinutes / 60) * 10) / 10,
          lateDays,
          earlyLeaveDays,
          missingCheckoutDays,
          paidLeaveDays,
          unpaidLeaveDays
        },
        dailyMap
      };
    });

    return res.json({
      month: `${year}-${String(monthIndex + 1).padStart(2, '0')}`,
      daysInMonth,
      workDays: company.settings?.workDays || [1, 2, 3, 4, 5],
      rows: summaryRows
    });
  } catch (err) {
    console.error('[Attendance:MonthlySummary]', err);
    return res.status(500).json({ message: 'Aylık özet hesaplanırken hata oluştu.' });
  }
});

module.exports = router;
