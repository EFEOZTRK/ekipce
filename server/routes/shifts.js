const express = require('express');
const ShiftAssignment = require('../models/ShiftAssignment');
const Employee = require('../models/Employee');
const Vacation = require('../models/Vacation');
const { requireAuth, requireModerator, requireOwnerOnly, verifyCompanyOwnership } = require('../middleware/auth');
const { sendShiftUpdateEmail } = require('../utils/emailService');
const { recordAuditLog } = require('../utils/auditLogger');

const router = express.Router();

function isDateWithinVacation(dateKey, vac) {
  const dayStart = new Date(`${dateKey}T00:00:00`);
  const dayEnd = new Date(`${dateKey}T23:59:59.999`);
  return new Date(vac.startDate) <= dayEnd && new Date(vac.endDate) >= dayStart;
}

// GET /api/shifts?companyId=...&employeeId=...&startDate=YYYY-MM-DD&endDate=YYYY-MM-DD
router.get('/', requireAuth, requireModerator, async (req, res) => {
  try {
    const { companyId, employeeId, startDate, endDate } = req.query;
    const company = await verifyCompanyOwnership(req.auth, companyId);
    if (!company) {
      return res.status(404).json({ message: 'Şirket bulunamadı.' });
    }

    const filter = { companyId: company._id };
    if (employeeId) filter.employeeId = employeeId;
    if (startDate && endDate) {
      filter.dateKey = { $gte: String(startDate), $lte: String(endDate) };
    }

    const vacFilter = {
      companyId: company._id,
      status: 'APPROVED'
    };
    if (employeeId) vacFilter.employeeId = employeeId;
    if (startDate && endDate) {
      vacFilter.startDate = { $lte: new Date(`${endDate}T23:59:59.999`) };
      vacFilter.endDate = { $gte: new Date(`${startDate}T00:00:00`) };
    }

    const [shifts, approvedVacations, totalPendingInCompany] = await Promise.all([
      ShiftAssignment.find(filter).sort({ dateKey: 1 }),
      Vacation.find(vacFilter),
      ShiftAssignment.countDocuments({ companyId: company._id, approvalStatus: 'PENDING_APPROVAL' })
    ]);

    const pendingInViewCount = shifts.filter((s) => s.approvalStatus === 'PENDING_APPROVAL').length;

    return res.json({
      shifts,
      approvedVacations,
      pendingApprovalCount: pendingInViewCount,
      totalPendingInCompany
    });
  } catch (err) {
    console.error('[Shifts:List]', err);
    return res.status(500).json({ message: 'Vardiya planı alınırken hata oluştu.' });
  }
});

// POST /api/shifts/bulk — Assign or update shift cells (Owner = APPROVED; Branch Manager = PENDING_APPROVAL)
router.post('/bulk', requireAuth, requireModerator, async (req, res) => {
  try {
    const { companyId, employeeId, entries } = req.body;
    const company = await verifyCompanyOwnership(req.auth, companyId);
    if (!company) {
      return res.status(404).json({ message: 'Şirket bulunamadı.' });
    }

    if (!Array.isArray(entries) || !entries.length) {
      return res.status(400).json({ message: 'Güncellenecek vardiya günleri bulunamadı.' });
    }

    const normalizedEntries = entries
      .map((item) => ({
        ...item,
        empId: item.employeeId || employeeId
      }))
      .filter((item) => item.empId && item.dateKey);

    if (!normalizedEntries.length) {
      return res.status(400).json({ message: 'Geçerli personel veya tarih bilgisi bulunamadı.' });
    }

    const empIds = [...new Set(normalizedEntries.map((e) => String(e.empId)))];
    const dateKeys = [...new Set(normalizedEntries.map((e) => String(e.dateKey)))].sort();

    const minDate = new Date(`${dateKeys[0]}T00:00:00`);
    const maxDate = new Date(`${dateKeys[dateKeys.length - 1]}T23:59:59.999`);

    const approvedVacations = await Vacation.find({
      companyId: company._id,
      employeeId: { $in: empIds },
      status: 'APPROVED',
      startDate: { $lte: maxDate },
      endDate: { $gte: minDate }
    });

    const isOwner = req.auth.role === 'MODERATOR';
    const approvalStatus = isOwner ? 'APPROVED' : 'PENDING_APPROVAL';
    const submittedByRole = isOwner ? 'MODERATOR' : 'BRANCH_MANAGER';
    const submittedByName = req.auth.actorName || (isOwner ? 'İşletme Sahibi' : 'Şube Müdürü');

    const ops = [];
    const touchedEmpIds = new Set();
    let skippedBecauseOnVacation = 0;

    for (const item of normalizedEntries) {
      const empIdStr = String(item.empId);
      const hasApprovedLeave = approvedVacations.some(
        (v) => v.employeeId.toString() === empIdStr && isDateWithinVacation(item.dateKey, v)
      );

      if (hasApprovedLeave && !item.isOffDay) {
        skippedBecauseOnVacation++;
        continue;
      }

      touchedEmpIds.add(empIdStr);
      ops.push({
        updateOne: {
          filter: { employeeId: empIdStr, dateKey: item.dateKey },
          update: {
            $set: {
              companyId: company._id,
              employeeId: empIdStr,
              dateKey: item.dateKey,
              isOffDay: Boolean(item.isOffDay),
              startTime: item.startTime || '09:00',
              endTime: item.endTime || '18:00',
              label: item.label || (item.isOffDay ? 'İzin / OFF' : 'Vardiya'),
              approvalStatus,
              submittedByName,
              submittedByRole,
              updatedAt: new Date()
            }
          },
          upsert: true
        }
      });
    }

    if (ops.length) {
      await ShiftAssignment.bulkWrite(ops);
    }

    if (touchedEmpIds.size) {
      await Employee.updateMany(
        { _id: { $in: [...touchedEmpIds] }, companyId: company._id },
        { $set: { scheduleType: 'DYNAMIC' } }
      );
    }

    await recordAuditLog({
      company,
      reqAuth: req.auth,
      actionType: isOwner ? 'SHIFTS_UPDATED' : 'SHIFTS_SUBMITTED_FOR_APPROVAL',
      targetName: `${dateKeys[0]} – ${dateKeys[dateKeys.length - 1]}`,
      summary: isOwner
        ? `Haftalık mesai tablosu (${dateKeys[0]} – ${dateKeys[dateKeys.length - 1]}) güncellendi ve onaylandı.`
        : `Şube Müdürü haftalık mesai tablosunu (${dateKeys[0]} – ${dateKeys[dateKeys.length - 1]}) İşletme Sahibi onayına gönderdi.`
    });

    const updatedShifts = await ShiftAssignment.find({
      companyId: company._id,
      employeeId: { $in: empIds },
      dateKey: { $in: dateKeys }
    });

    return res.json({
      message: !isOwner
        ? 'Haftalık vardiya planı kaydedildi ve İşletme Sahibinin onayına gönderildi.'
        : skippedBecauseOnVacation > 0
        ? `Vardiya tablosu kaydedildi (${skippedBecauseOnVacation} izinli gün korundu).`
        : 'Haftalık vardiya tablosu başarıyla kaydedildi ve onaylandı.',
      shifts: updatedShifts,
      approvalStatus,
      skippedBecauseOnVacation
    });
  } catch (err) {
    console.error('[Shifts:Bulk]', err);
    return res.status(500).json({ message: 'Vardiya kaydedilirken hata oluştu.' });
  }
});

// POST /api/shifts/approve-week — Owner approves or rejects pending weekly shift changes from Branch Manager
router.post('/approve-week', requireAuth, requireOwnerOnly, async (req, res) => {
  try {
    const { companyId, startDate, endDate, decision } = req.body; // decision: 'APPROVED' | 'REJECTED'
    const company = await verifyCompanyOwnership(req.auth, companyId);
    if (!company) {
      return res.status(404).json({ message: 'Şirket bulunamadı.' });
    }

    const filter = {
      companyId: company._id,
      approvalStatus: 'PENDING_APPROVAL'
    };
    if (startDate && endDate) {
      filter.dateKey = { $gte: String(startDate), $lte: String(endDate) };
    }

    const pendingShifts = await ShiftAssignment.find(filter);
    if (!pendingShifts.length) {
      return res.json({ message: 'Onay bekleyen vardiya değişikliği bulunmuyor.' });
    }

    const empIds = [...new Set(pendingShifts.map((s) => s.employeeId.toString()))];

    if (decision === 'REJECTED') {
      await ShiftAssignment.deleteMany({ _id: { $in: pendingShifts.map((s) => s._id) } });
      await recordAuditLog({
        company,
        reqAuth: req.auth,
        actionType: 'SHIFTS_REJECTED',
        targetName: `${startDate || ''} – ${endDate || ''}`,
        summary: `Şube Müdürünün gönderdiği ${pendingShifts.length} vardiya değişikliği reddedildi.`
      });
      return res.json({ message: 'Onay bekleyen vardiya değişiklikleri reddedildi ve geri alındı.' });
    }

    await ShiftAssignment.updateMany(
      { _id: { $in: pendingShifts.map((s) => s._id) } },
      { $set: { approvalStatus: 'APPROVED', updatedAt: new Date() } }
    );

    // Notify affected employees via email
    const affectedEmployees = await Employee.find({ _id: { $in: empIds }, isActive: true }).select(
      'firstName lastName email'
    );
    const weekLabel = startDate && endDate ? `${startDate} / ${endDate}` : 'Güncel Hafta';
    Promise.allSettled(
      affectedEmployees.map((emp) =>
        sendShiftUpdateEmail({
          toEmail: emp.email,
          employeeName: `${emp.firstName} ${emp.lastName}`,
          companyName: company.name,
          weekLabel
        })
      )
    ).catch(() => {});

    await recordAuditLog({
      company,
      reqAuth: req.auth,
      actionType: 'SHIFTS_APPROVED',
      targetName: weekLabel,
      summary: `Şube Müdürünün hazırladığı haftalık vardiya planı (${weekLabel}) İşletme Sahibi tarafından onaylandı.`
    });

    return res.json({
      message: 'Haftalık vardiya planı onaylandı ve personellere bildirim gönderildi.'
    });
  } catch (err) {
    console.error('[Shifts:ApproveWeek]', err);
    return res.status(500).json({ message: 'Vardiya onaylanırken hata oluştu.' });
  }
});

// POST /api/shifts/copy-week — Copy previous 7 days of shifts into target week
router.post('/copy-week', requireAuth, requireModerator, async (req, res) => {
  try {
    const { companyId, employeeId, targetMondayKey } = req.body;
    const company = await verifyCompanyOwnership(req.auth, companyId);
    if (!company) {
      return res.status(404).json({ message: 'Şirket bulunamadı.' });
    }

    const targetStart = new Date(`${targetMondayKey}T00:00:00`);
    const prevWeekKeys = [];
    const targetWeekKeys = [];

    for (let i = 0; i < 7; i++) {
      const prevD = new Date(targetStart);
      prevD.setDate(prevD.getDate() - 7 + i);
      const py = prevD.getFullYear();
      const pm = String(prevD.getMonth() + 1).padStart(2, '0');
      const pd = String(prevD.getDate()).padStart(2, '0');
      prevWeekKeys.push(`${py}-${pm}-${pd}`);

      const targD = new Date(targetStart);
      targD.setDate(targD.getDate() + i);
      const ty = targD.getFullYear();
      const tm = String(targD.getMonth() + 1).padStart(2, '0');
      const td = String(targD.getDate()).padStart(2, '0');
      targetWeekKeys.push(`${ty}-${tm}-${td}`);
    }

    const queryFilter = {
      companyId: company._id,
      dateKey: { $in: prevWeekKeys }
    };
    if (employeeId) {
      queryFilter.employeeId = employeeId;
    }

    const [prevShifts, approvedVacations] = await Promise.all([
      ShiftAssignment.find(queryFilter),
      Vacation.find({
        companyId: company._id,
        status: 'APPROVED',
        startDate: { $lte: new Date(`${targetWeekKeys[6]}T23:59:59.999`) },
        endDate: { $gte: new Date(`${targetWeekKeys[0]}T00:00:00`) }
      })
    ]);

    if (!prevShifts.length) {
      return res.status(400).json({
        message: 'Geçen haftaya ait kopyalanacak vardiya kaydı bulunamadı.'
      });
    }

    const isOwner = req.auth.role === 'MODERATOR';
    const approvalStatus = isOwner ? 'APPROVED' : 'PENDING_APPROVAL';
    const submittedByRole = isOwner ? 'MODERATOR' : 'BRANCH_MANAGER';
    const submittedByName = req.auth.actorName || (isOwner ? 'İşletme Sahibi' : 'Şube Müdürü');

    const dayIndexByPrevKey = new Map(prevWeekKeys.map((k, idx) => [k, idx]));
    const ops = [];
    const touchedEmpIds = new Set();

    for (const source of prevShifts) {
      const idx = dayIndexByPrevKey.get(source.dateKey);
      if (idx === undefined) continue;
      const targetDateKey = targetWeekKeys[idx];
      const empIdStr = source.employeeId.toString();

      const hasApprovedLeave = approvedVacations.some(
        (v) => v.employeeId.toString() === empIdStr && isDateWithinVacation(targetDateKey, v)
      );
      if (hasApprovedLeave && !source.isOffDay) {
        continue;
      }

      touchedEmpIds.add(empIdStr);
      ops.push({
        updateOne: {
          filter: { employeeId: source.employeeId, dateKey: targetDateKey },
          update: {
            $set: {
              companyId: company._id,
              employeeId: source.employeeId,
              dateKey: targetDateKey,
              isOffDay: source.isOffDay,
              startTime: source.startTime,
              endTime: source.endTime,
              label: source.label,
              approvalStatus,
              submittedByName,
              submittedByRole,
              updatedAt: new Date()
            }
          },
          upsert: true
        }
      });
    }

    if (ops.length) {
      await ShiftAssignment.bulkWrite(ops);
    }

    if (touchedEmpIds.size) {
      await Employee.updateMany(
        { _id: { $in: [...touchedEmpIds] }, companyId: company._id },
        { $set: { scheduleType: 'DYNAMIC' } }
      );
    }

    await recordAuditLog({
      company,
      reqAuth: req.auth,
      actionType: 'SHIFTS_COPIED_WEEK',
      targetName: `${targetWeekKeys[0]} – ${targetWeekKeys[6]}`,
      summary: `Geçen haftanın vardiya tablosu ${targetWeekKeys[0]} haftasına kopyalandı.`
    });

    const newWeekShifts = await ShiftAssignment.find({
      companyId: company._id,
      ...(employeeId ? { employeeId } : {}),
      dateKey: { $in: targetWeekKeys }
    });

    return res.json({
      message: !isOwner
        ? 'Geçen hafta vardiyası bu haftaya kopyalandı ve İşletme Sahibi onayına gönderildi.'
        : employeeId
        ? 'Personelin geçen hafta vardiyası bu haftaya kopyalandı.'
        : 'Tüm ekibin geçen hafta vardiya tablosu bu haftaya kopyalandı.',
      shifts: newWeekShifts
    });
  } catch (err) {
    console.error('[Shifts:CopyWeek]', err);
    return res.status(500).json({ message: 'Geçen hafta kopyalanırken hata oluştu.' });
  }
});

module.exports = router;
