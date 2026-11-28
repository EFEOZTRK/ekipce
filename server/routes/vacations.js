const express = require('express');
const Vacation = require('../models/Vacation');
const Employee = require('../models/Employee');
const ShiftAssignment = require('../models/ShiftAssignment');
const { requireAuth, requireModerator, requireEmployee, verifyCompanyOwnership } = require('../middleware/auth');
const { sendVacationDecisionEmail } = require('../utils/emailService');
const { recordAuditLog } = require('../utils/auditLogger');

const router = express.Router();

/**
 * When a vacation is finally APPROVED, automatically mark any existing ShiftAssignment rows
 * in that date range as isOffDay: true so a previously assigned shift doesn't conflict.
 */
async function markShiftsAsOffForApprovedVacation(vacation) {
  const start = new Date(vacation.startDate);
  start.setHours(0, 0, 0, 0);
  const end = new Date(vacation.endDate);
  end.setHours(0, 0, 0, 0);

  const dateKeys = [];
  const cur = new Date(start);
  while (cur <= end && dateKeys.length <= 60) {
    const y = cur.getFullYear();
    const m = String(cur.getMonth() + 1).padStart(2, '0');
    const d = String(cur.getDate()).padStart(2, '0');
    dateKeys.push(`${y}-${m}-${d}`);
    cur.setDate(cur.getDate() + 1);
  }

  if (dateKeys.length) {
    await ShiftAssignment.updateMany(
      { employeeId: vacation.employeeId, dateKey: { $in: dateKeys } },
      { $set: { isOffDay: true, label: `İzinli (${vacation.type})`, updatedAt: new Date() } }
    );
  }
}

function computeLeaveDays({ durationType, startDate, endDate, daysCount, hoursCount }) {
  let calculatedDays = Number(daysCount);
  if (!calculatedDays || calculatedDays <= 0) {
    if (durationType === 'Saatlik') {
      const hrs = Number(hoursCount || 1);
      calculatedDays = Math.round((hrs / 8) * 100) / 100;
    } else {
      const s = new Date(startDate);
      const e = new Date(endDate);
      const diffMs = e.setHours(0, 0, 0, 0) - s.setHours(0, 0, 0, 0);
      calculatedDays = Math.max(1, Math.round(diffMs / (1000 * 60 * 60 * 24)) + 1);
    }
  }
  return calculatedDays;
}

// GET /api/vacations?companyId=...&employeeId=...
router.get('/', requireAuth, requireModerator, async (req, res) => {
  try {
    const { companyId, employeeId, status } = req.query;
    const company = await verifyCompanyOwnership(req.auth, companyId);
    if (!company) {
      return res.status(404).json({ message: 'Şirket bulunamadı.' });
    }

    const filter = { companyId: company._id };
    if (employeeId) filter.employeeId = employeeId;
    if (status) filter.status = status;

    const vacations = await Vacation.find(filter)
      .sort({ createdAt: -1 })
      .populate('employeeId', 'firstName lastName role annualLeaveTotal annualLeaveUsed');

    return res.json({ vacations });
  } catch (err) {
    console.error('[Vacations:List]', err);
    return res.status(500).json({ message: 'İzin kayıtları alınırken hata oluştu.' });
  }
});

// POST /api/vacations/request — Employee self-service leave request from mobile portal (/m)
router.post('/request', requireAuth, requireEmployee, async (req, res) => {
  try {
    const employee = await Employee.findById(req.auth.id);
    if (!employee || !employee.isActive) {
      return res.status(404).json({ message: 'Personel hesabı bulunamadı.' });
    }

    const { type, durationType, startDate, endDate, hoursCount, description } = req.body;
    if (!type || !durationType || !startDate || !endDate) {
      return res.status(400).json({
        message: 'İzin türü, süre tipi, başlangıç ve bitiş tarihleri zorunludur.'
      });
    }

    if (!['Ücretli', 'Ücretsiz', 'Mazeret', 'Raporlu'].includes(type)) {
      return res.status(400).json({ message: 'Geçersiz izin türü.' });
    }

    const start = new Date(startDate);
    const end = new Date(endDate);
    if (end < start) {
      return res.status(400).json({ message: 'Bitiş tarihi başlangıç tarihinden önce olamaz.' });
    }

    const calculatedDays = computeLeaveDays({
      durationType,
      startDate,
      endDate,
      hoursCount
    });

    const remaining = Math.max(0, (employee.annualLeaveTotal ?? 14) - (employee.annualLeaveUsed ?? 0));
    if (type === 'Ücretli' && calculatedDays > remaining) {
      return res.status(400).json({
        message: `Yeterli yıllık izin bakiyeniz bulunmuyor (Kalan: ${remaining} gün, Talep edilen: ${calculatedDays} gün). Dilerseniz Ücretsiz veya Mazeret İzni talep edebilirsiniz.`
      });
    }

    const vacation = await Vacation.create({
      employeeId: employee._id,
      companyId: employee.companyId,
      type,
      durationType,
      startDate: new Date(startDate),
      endDate: new Date(endDate),
      daysCount: calculatedDays,
      hoursCount: durationType === 'Saatlik' ? Number(hoursCount || 1) : 0,
      description: description || '',
      status: 'PENDING',
      createdBy: 'EMPLOYEE'
    });

    return res.status(201).json({
      message: 'İzin talebiniz oluşturuldu ve yöneticinizin onayına iletildi.',
      vacation
    });
  } catch (err) {
    console.error('[Vacations:EmployeeRequest]', err);
    return res.status(500).json({ message: 'İzin talebi gönderilirken hata oluştu.' });
  }
});

// POST /api/vacations — Direct assignment by Owner (auto-APPROVED) or Branch Manager (PRE_APPROVED awaiting Owner)
router.post('/', requireAuth, requireModerator, async (req, res) => {
  try {
    const { employeeId, type, durationType, startDate, endDate, daysCount, hoursCount, description } = req.body;
    if (!employeeId || !type || !durationType || !startDate || !endDate) {
      return res.status(400).json({
        message: 'Personel, izin türü, süre tipi, başlangıç ve bitiş tarihleri zorunludur.'
      });
    }

    const employee = await Employee.findById(employeeId);
    if (!employee) {
      return res.status(404).json({ message: 'Personel bulunamadı.' });
    }

    const company = await verifyCompanyOwnership(req.auth, employee.companyId);
    if (!company) {
      return res.status(403).json({ message: 'Yetkisiz işlem.' });
    }

    const start = new Date(startDate);
    const end = new Date(endDate);
    if (end < start) {
      return res.status(400).json({ message: 'Bitiş tarihi başlangıç tarihinden önce olamaz.' });
    }

    const calculatedDays = computeLeaveDays({
      durationType,
      startDate,
      endDate,
      daysCount,
      hoursCount
    });

    const isOwner = req.auth.role === 'MODERATOR';
    const initialStatus = isOwner ? 'APPROVED' : 'PRE_APPROVED';

    const vacation = await Vacation.create({
      employeeId: employee._id,
      companyId: company._id,
      type,
      durationType,
      startDate: new Date(startDate),
      endDate: new Date(endDate),
      daysCount: calculatedDays,
      hoursCount: durationType === 'Saatlik' ? Number(hoursCount || 1) : 0,
      description: description || '',
      status: initialStatus,
      createdBy: isOwner ? 'MODERATOR' : 'BRANCH_MANAGER',
      preApprovedBy: isOwner ? '' : req.auth.actorName,
      preApprovedAt: isOwner ? null : new Date(),
      decidedAt: isOwner ? new Date() : null
    });

    if (isOwner) {
      if (type === 'Ücretli') {
        employee.annualLeaveUsed = Math.round(((employee.annualLeaveUsed || 0) + calculatedDays) * 100) / 100;
        await employee.save();
      }
      await markShiftsAsOffForApprovedVacation(vacation);
    }

    await recordAuditLog({
      company,
      reqAuth: req.auth,
      actionType: 'VACATION_CREATED',
      targetName: `${employee.firstName} ${employee.lastName}`,
      summary: `${employee.firstName} ${employee.lastName} için ${calculatedDays} günlük ${type} İzin tanımlandı (${isOwner ? 'Onaylandı' : 'İşletme Sahibi Nihai Onayında'}).`
    });

    return res.status(201).json({
      message: isOwner
        ? 'İzin kaydı başarıyla tanımlandı ve onaylandı.'
        : 'İzin kaydı Şube Müdürü ön onayıyla oluşturuldu ve İşletme Sahibinin nihai onayına iletildi.',
      vacation,
      annualLeaveUsed: employee.annualLeaveUsed,
      annualLeaveRemaining: Math.max(0, (employee.annualLeaveTotal ?? 14) - employee.annualLeaveUsed)
    });
  } catch (err) {
    console.error('[Vacations:Create]', err);
    return res.status(500).json({ message: 'İzin tanımlanırken hata oluştu.' });
  }
});

// PATCH /api/vacations/:id/status — Two-Step Approval: Branch Manager sets PRE_APPROVED; Owner sets final APPROVED/REJECTED
router.patch('/:id/status', requireAuth, requireModerator, async (req, res) => {
  try {
    const { status, moderatorNote } = req.body;
    if (!['APPROVED', 'PRE_APPROVED', 'REJECTED'].includes(status)) {
      return res.status(400).json({ message: 'Geçersiz onay durumu.' });
    }

    const vacation = await Vacation.findById(req.params.id);
    if (!vacation) {
      return res.status(404).json({ message: 'İzin talebi bulunamadı.' });
    }

    const company = await verifyCompanyOwnership(req.auth, vacation.companyId);
    if (!company) {
      return res.status(403).json({ message: 'Yetkisiz işlem.' });
    }

    const isOwner = req.auth.role === 'MODERATOR';
    // If Branch Manager clicks Approve, convert to PRE_APPROVED so Owner still gives the final lock-in approval!
    const targetStatus = !isOwner && status === 'APPROVED' ? 'PRE_APPROVED' : status;

    const prevStatus = vacation.status;
    const employee = await Employee.findById(vacation.employeeId);

    if (prevStatus !== 'APPROVED' && targetStatus === 'APPROVED' && vacation.type === 'Ücretli' && employee) {
      employee.annualLeaveUsed = Math.round(((employee.annualLeaveUsed || 0) + (vacation.daysCount || 1)) * 100) / 100;
      await employee.save();
    } else if (prevStatus === 'APPROVED' && targetStatus === 'REJECTED' && vacation.type === 'Ücretli' && employee) {
      employee.annualLeaveUsed = Math.max(
        0,
        Math.round(((employee.annualLeaveUsed || 0) - (vacation.daysCount || 1)) * 100) / 100
      );
      await employee.save();
    }

    vacation.status = targetStatus;
    vacation.moderatorNote = moderatorNote || vacation.moderatorNote || '';
    if (targetStatus === 'PRE_APPROVED') {
      vacation.preApprovedBy = req.auth.actorName || 'Şube Müdürü';
      vacation.preApprovedAt = new Date();
    } else {
      vacation.decidedAt = new Date();
    }
    await vacation.save();

    if (targetStatus === 'APPROVED') {
      await markShiftsAsOffForApprovedVacation(vacation);
    }

    // Send email notification to the employee
    if (employee?.email) {
      try {
        await sendVacationDecisionEmail({
          toEmail: employee.email,
          employeeName: `${employee.firstName} ${employee.lastName}`,
          companyName: company.name,
          vacationType: vacation.type,
          startDate: vacation.startDate,
          endDate: vacation.endDate,
          status: targetStatus,
          moderatorNote: vacation.moderatorNote
        });
      } catch (_) {}
    }

    await recordAuditLog({
      company,
      reqAuth: req.auth,
      actionType:
        targetStatus === 'APPROVED'
          ? 'VACATION_APPROVED'
          : targetStatus === 'PRE_APPROVED'
          ? 'VACATION_PRE_APPROVED'
          : 'VACATION_REJECTED',
      targetName: employee ? `${employee.firstName} ${employee.lastName}` : 'Personel',
      summary: `${employee ? `${employee.firstName} ${employee.lastName}` : 'Personel'} izin talebi (${vacation.type}) ${
        targetStatus === 'APPROVED'
          ? 'nihai olarak onaylandı'
          : targetStatus === 'PRE_APPROVED'
          ? 'Şube Müdürü tarafından ön onaylandı'
          : 'reddedildi'
      }.`
    });

    return res.json({
      message:
        targetStatus === 'APPROVED'
          ? 'İzin talebi nihai olarak onaylandı ve personele e-posta gönderildi.'
          : targetStatus === 'PRE_APPROVED'
          ? 'Şube Müdürü ön onayı verildi. İşletme Sahibinin nihai onayı bekleniyor.'
          : 'İzin talebi reddedildi.',
      vacation,
      annualLeaveUsed: employee?.annualLeaveUsed ?? 0
    });
  } catch (err) {
    console.error('[Vacations:Status]', err);
    return res.status(500).json({ message: 'İzin durumu güncellenirken hata oluştu.' });
  }
});

// DELETE /api/vacations/:id — Cancel vacation and restore annual leave balance if it was APPROVED & Paid
router.delete('/:id', requireAuth, requireModerator, async (req, res) => {
  try {
    const vacation = await Vacation.findById(req.params.id);
    if (!vacation) {
      return res.status(404).json({ message: 'İzin kaydı bulunamadı.' });
    }

    const company = await verifyCompanyOwnership(req.auth, vacation.companyId);
    if (!company) {
      return res.status(403).json({ message: 'Yetkisiz işlem.' });
    }

    const employee = await Employee.findById(vacation.employeeId);
    if (employee && vacation.type === 'Ücretli' && vacation.status === 'APPROVED') {
      employee.annualLeaveUsed = Math.max(
        0,
        Math.round(((employee.annualLeaveUsed || 0) - (vacation.daysCount || 1)) * 100) / 100
      );
      await employee.save();
    }

    await vacation.deleteOne();

    await recordAuditLog({
      company,
      reqAuth: req.auth,
      actionType: 'VACATION_DELETED',
      targetName: employee ? `${employee.firstName} ${employee.lastName}` : 'Personel',
      summary: `${employee ? `${employee.firstName} ${employee.lastName}` : 'Personel'} için ${vacation.type} izin kaydı silindi.`
    });

    return res.json({
      message: 'İzin kaydı silindi ve yıllık izin bakiyesi güncellendi.',
      annualLeaveUsed: employee?.annualLeaveUsed ?? 0
    });
  } catch (err) {
    console.error('[Vacations:Delete]', err);
    return res.status(500).json({ message: 'İzin silinirken hata oluştu.' });
  }
});

module.exports = router;
