const User = require('../models/User');
const Company = require('../models/Company');
const Employee = require('../models/Employee');
const AttendanceLog = require('../models/AttendanceLog');
const Vacation = require('../models/Vacation');
const ShiftAssignment = require('../models/ShiftAssignment');
const { sendLateReminderEmail, sendDailyOwnerReportEmail } = require('./emailService');

// Tracks how many 10-minute late reminders have been sent per employee on a given dateKey (`${dateKey}:${empId}` -> count)
const lateReminderTracker = new Map();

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
 * 1. Every 10 minutes: Check employees who are currently late for their shift today (between 10 and 70 mins late)
 *    and have not checked in yet. Sends up to 6 reminders (every 10 minutes for 1 hour).
 */
async function processLateArrivalReminders(now = new Date()) {
  try {
    const todayKey = toDateKey(now);
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    const endOfToday = new Date(now);
    endOfToday.setHours(23, 59, 59, 999);
    const todayDow = now.getDay();

    const companies = await Company.find({});
    for (const company of companies) {
      const [employees, todayLogs, todayVacations, todayShifts] = await Promise.all([
        Employee.find({ companyId: company._id, isActive: true, accountStatus: 'ACTIVE' }).select(
          'firstName lastName email workDays shiftStartTime shiftEndTime'
        ),
        AttendanceLog.find({
          companyId: company._id,
          type: 'CHECK_IN',
          timestamp: { $gte: startOfToday, $lte: endOfToday }
        }).select('employeeId'),
        Vacation.find({
          companyId: company._id,
          status: 'APPROVED',
          startDate: { $lte: endOfToday },
          endDate: { $gte: startOfToday }
        }).select('employeeId'),
        ShiftAssignment.find({
          companyId: company._id,
          dateKey: todayKey
        })
      ]);

      const checkedInSet = new Set(todayLogs.map((l) => l.employeeId.toString()));
      const onVacationSet = new Set(todayVacations.map((v) => v.employeeId.toString()));
      const shiftMap = new Map(todayShifts.map((s) => [s.employeeId.toString(), s]));

      for (const emp of employees) {
        const empId = emp._id.toString();
        if (checkedInSet.has(empId) || onVacationSet.has(empId)) continue;

        const dynShift = shiftMap.get(empId);
        const isOffDay = dynShift
          ? Boolean(dynShift.isOffDay)
          : !(Array.isArray(emp.workDays) && emp.workDays.length
              ? emp.workDays
              : company.settings?.workDays || [1, 2, 3, 4, 5]
            ).includes(todayDow);

        if (isOffDay) continue;

        const shiftStartTime =
          dynShift?.startTime || emp.shiftStartTime || company.settings?.shiftStartTime || '09:00';
        const shiftStart = parseTimeOnDate(now, shiftStartTime);
        const lateMins = Math.round((now.getTime() - shiftStart.getTime()) / 60000);

        // Send 10-min reminders when employee is between 10 and 70 minutes late (capped at 6 reminders)
        if (lateMins >= 10 && lateMins <= 70) {
          const trackerKey = `${todayKey}:${empId}`;
          const sentCount = lateReminderTracker.get(trackerKey) || 0;
          if (sentCount < 6 && emp.email) {
            lateReminderTracker.set(trackerKey, sentCount + 1);
            sendLateReminderEmail({
              toEmail: emp.email,
              employeeName: `${emp.firstName} ${emp.lastName}`,
              companyName: company.name,
              shiftStartTime,
              lateMinutes: lateMins
            }).catch(() => {});
          }
        }
      }
    }
  } catch (err) {
    console.error('[Scheduler:LateReminders]', err.message);
  }
}

/**
 * 2. Check Owner accounts (`dailyReportSettings.enabled === true`) and send the Daily All-Branches Attendance Summary
 *    when current time reaches `dailyReportSettings.sendTime` (once per day).
 */
async function processDailyOwnerReports(now = new Date()) {
  try {
    const todayKey = toDateKey(now);
    const currentHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    const owners = await User.find({
      'dailyReportSettings.enabled': true,
      'dailyReportSettings.lastSentDateKey': { $ne: todayKey }
    });

    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    const endOfToday = new Date(now);
    endOfToday.setHours(23, 59, 59, 999);
    const todayDow = now.getDay();

    for (const owner of owners) {
      const targetTime = owner.dailyReportSettings?.sendTime || '20:00';
      if (currentHHMM < targetTime) continue;

      const companies = await Company.find({ moderatorId: owner._id }).sort({ createdAt: 1 });
      if (!companies.length) continue;

      const branchesSummary = [];
      for (const comp of companies) {
        const [employees, todayLogs, todayVacations, todayShifts] = await Promise.all([
          Employee.find({ companyId: comp._id, isActive: true }),
          AttendanceLog.find({
            companyId: comp._id,
            timestamp: { $gte: startOfToday, $lte: endOfToday }
          }).sort({ timestamp: 1 }),
          Vacation.find({
            companyId: comp._id,
            status: 'APPROVED',
            startDate: { $lte: endOfToday },
            endDate: { $gte: startOfToday }
          }),
          ShiftAssignment.find({ companyId: comp._id, dateKey: todayKey })
        ]);

        const checkInSet = new Set();
        const checkOutSet = new Set();
        const lateSet = new Set();
        for (const l of todayLogs) {
          const eid = l.employeeId.toString();
          if (l.type === 'CHECK_IN') {
            checkInSet.add(eid);
            if (l.status === 'LATE' || (l.lateMinutes || 0) > 0) lateSet.add(eid);
          } else if (l.type === 'CHECK_OUT') {
            checkOutSet.add(eid);
          }
        }

        const vacSet = new Set(todayVacations.map((v) => v.employeeId.toString()));
        const shiftMap = new Map(todayShifts.map((s) => [s.employeeId.toString(), s]));

        let onLeaveCount = 0;
        let absentCount = 0;
        for (const emp of employees) {
          const eid = emp._id.toString();
          if (checkInSet.has(eid)) continue;
          const dynShift = shiftMap.get(eid);
          const isOffDay = dynShift
            ? Boolean(dynShift.isOffDay)
            : !(Array.isArray(emp.workDays) ? emp.workDays : [1, 2, 3, 4, 5]).includes(todayDow);
          if (vacSet.has(eid) || isOffDay) onLeaveCount++;
          else absentCount++;
        }

        let missingCheckOutCount = 0;
        for (const eid of checkInSet) {
          if (!checkOutSet.has(eid)) missingCheckOutCount++;
        }

        branchesSummary.push({
          companyName: comp.name,
          totalStaff: employees.length,
          presentCount: checkInSet.size,
          lateCount: lateSet.size,
          onLeaveCount,
          absentCount,
          missingCheckOutCount
        });
      }

      owner.dailyReportSettings.lastSentDateKey = todayKey;
      await owner.save();

      await sendDailyOwnerReportEmail({
        toEmail: owner.email,
        ownerName: owner.name,
        dateLabel: now.toLocaleDateString('tr-TR', { day: '2-digit', month: 'long', year: 'numeric' }),
        branchesSummary
      });
    }
  } catch (err) {
    console.error('[Scheduler:DailyOwnerReports]', err.message);
  }
}

function startBackgroundScheduler() {
  console.log('⏱️ Bildirim ve Günlük Devam Raporu zamanlayıcısı aktif (10 dk periyot)');
  setInterval(() => {
    const now = new Date();
    processLateArrivalReminders(now);
    processDailyOwnerReports(now);
  }, 10 * 60 * 1000);
}

module.exports = {
  startBackgroundScheduler,
  processLateArrivalReminders,
  processDailyOwnerReports
};
