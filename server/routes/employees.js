const express = require('express');
const crypto = require('crypto');
const Employee = require('../models/Employee');
const Vacation = require('../models/Vacation');
const AttendanceLog = require('../models/AttendanceLog');
const ShiftAssignment = require('../models/ShiftAssignment');
const { requireAuth, requireModerator, verifyCompanyOwnership } = require('../middleware/auth');
const { sendEmployeeInviteEmail } = require('../utils/emailService');

const router = express.Router();

/**
 * Computes human-readable invite/account state so the frontend can distinguish
 * ACTIVE vs PENDING_INVITE (valid) vs INVITE_EXPIRED (24h expired) vs ARCHIVED,
 * and attaches pendingVacationCount for the Moderator's notification indicator.
 */
function serializeEmployee(empDoc, pendingMap = new Map()) {
  const emp = empDoc.toObject ? empDoc.toObject() : { ...empDoc };
  delete emp.passwordHash;
  delete emp.inviteTokenHash;

  const now = new Date();
  let computedStatus = 'ACTIVE';

  if (!emp.isActive || emp.accountStatus === 'ARCHIVED') {
    computedStatus = 'ARCHIVED';
  } else if (emp.accountStatus === 'PENDING_INVITE') {
    if (!emp.inviteTokenExpires || new Date(emp.inviteTokenExpires) <= now) {
      computedStatus = 'INVITE_EXPIRED';
    } else {
      computedStatus = 'PENDING_INVITE';
    }
  } else {
    computedStatus = 'ACTIVE';
  }

  const empIdStr = emp._id?.toString();

  return {
    ...emp,
    computedStatus,
    pendingVacationCount: pendingMap.get(empIdStr) || 0,
    annualLeaveRemaining: Math.max(0, (emp.annualLeaveTotal ?? 14) - (emp.annualLeaveUsed ?? 0))
  };
}

function generateInviteTokenPair() {
  const rawToken = crypto.randomBytes(24).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours
  return { rawToken, tokenHash, expiresAt };
}

// GET /api/employees?companyId=...&archived=false|true&search=...
router.get('/', requireAuth, requireModerator, async (req, res) => {
  try {
    const { companyId, archived, search, workMode, employmentType } = req.query;
    const company = await verifyCompanyOwnership(req.auth.id, companyId);
    if (!company) {
      return res.status(404).json({ message: 'Şirket bulunamadı veya erişim yetkiniz yok.' });
    }

    const showArchived = archived === 'true';
    const filter = {
      companyId: company._id,
      isActive: !showArchived
    };

    if (workMode) filter.workMode = workMode;
    if (employmentType) filter.employmentType = employmentType;

    if (search && search.trim()) {
      const regex = new RegExp(search.trim(), 'i');
      filter.$or = [
        { firstName: regex },
        { lastName: regex },
        { username: regex },
        { email: regex },
        { role: regex },
        { tcNo: regex }
      ];
    }

    const [employees, activeCount, archivedCount, allActiveDocs, pendingVacations, dynamicShiftEmpIds] = await Promise.all([
      Employee.find(filter)
        .select('-passwordHash -inviteTokenHash')
        .sort(showArchived ? { archivedAt: -1 } : { createdAt: -1 }),
      Employee.countDocuments({ companyId: company._id, isActive: true }),
      Employee.countDocuments({ companyId: company._id, isActive: false }),
      Employee.find({ companyId: company._id, isActive: true }).select('accountStatus inviteTokenExpires'),
      Vacation.find({ companyId: company._id, status: 'PENDING' }).select('employeeId'),
      ShiftAssignment.distinct('employeeId', { companyId: company._id })
    ]);

    const dynamicSet = new Set(dynamicShiftEmpIds.map((id) => id.toString()));

    const pendingMap = new Map();
    for (const v of pendingVacations) {
      const k = v.employeeId.toString();
      pendingMap.set(k, (pendingMap.get(k) || 0) + 1);
    }

    const now = new Date();
    const expiredInviteCount = allActiveDocs.filter(
      (e) => e.accountStatus === 'PENDING_INVITE' && (!e.inviteTokenExpires || new Date(e.inviteTokenExpires) <= now)
    ).length;

    return res.json({
      employees: employees.map((e) => {
        const serialized = serializeEmployee(e, pendingMap);
        if (dynamicSet.has(e._id.toString())) {
          serialized.scheduleType = 'DYNAMIC';
        }
        return serialized;
      }),
      counts: {
        active: activeCount,
        archived: archivedCount,
        expiredInvites: expiredInviteCount,
        pendingVacations: pendingVacations.length
      }
    });
  } catch (err) {
    console.error('[Employees:List]', err);
    return res.status(500).json({ message: 'Personel listesi alınırken hata oluştu.' });
  }
});

// POST /api/employees — Create employee with Option B 24h Invite Link via Resend (Zero plaintext password)
router.post('/', requireAuth, requireModerator, async (req, res) => {
  try {
    const {
      companyId,
      username,
      email,
      firstName,
      lastName,
      tcNo,
      phone,
      bloodGroup,
      birthDate,
      gender,
      iban,
      startDate,
      role,
      employmentType,
      workMode,
      scheduleType,
      shiftStartTime,
      shiftEndTime,
      workDays,
      customShiftStart,
      annualLeaveTotal
    } = req.body;

    if (!companyId || !username || !email || !firstName || !lastName) {
      return res.status(400).json({
        message: 'Şirket, kullanıcı adı, e-posta, ad ve soyad alanları zorunludur.'
      });
    }

    const company = await verifyCompanyOwnership(req.auth.id, companyId);
    if (!company) {
      return res.status(404).json({ message: 'Şirket bulunamadı.' });
    }

    const cleanEmail = email.toLowerCase().trim();
    const cleanUsername = username.trim();

    // Check duplicate ONLY within this company (so employees archived at another company have zero conflict!)
    const existingInCompany = await Employee.findOne({
      companyId: company._id,
      $or: [{ email: cleanEmail }, { username: cleanUsername }]
    });

    if (existingInCompany) {
      if (!existingInCompany.isActive) {
        return res.status(409).json({
          message: 'Bu personel bu şirketin arşivinde (Eski Personeller) zaten kayıtlı. Arşiv sekmesinden personeli geri yükleyebilirsiniz.'
        });
      }
      return res.status(409).json({
        message: 'Bu şirkette aynı kullanıcı adı veya e-posta ile kayıtlı bir personel zaten mevcut.'
      });
    }

    const { rawToken, tokenHash, expiresAt } = generateInviteTokenPair();

    const defaultStart = company.settings?.shiftStartTime || '09:00';
    const defaultEnd = company.settings?.shiftEndTime || '18:00';
    const defaultDays = company.settings?.workDays || [1, 2, 3, 4, 5];

    const employee = await Employee.create({
      companyId: company._id,
      username: cleanUsername,
      email: cleanEmail,
      passwordHash: null,
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      tcNo: tcNo || '',
      phone: phone || '',
      bloodGroup: bloodGroup || '',
      birthDate: birthDate || null,
      gender: gender || 'Diğer',
      iban: iban || '',
      startDate: startDate || new Date(),
      role: role || 'Personel',
      employmentType: employmentType || 'Tam Zamanlı',
      workMode: workMode || 'Ofis (Onsite)',
      scheduleType: scheduleType === 'DYNAMIC' ? 'DYNAMIC' : 'FIXED',
      shiftStartTime: shiftStartTime || defaultStart,
      shiftEndTime: shiftEndTime || defaultEnd,
      workDays: Array.isArray(workDays) ? workDays.map(Number) : defaultDays,
      customShiftStart: customShiftStart || '',
      annualLeaveTotal: Number(annualLeaveTotal ?? 14),
      annualLeaveUsed: 0,
      accountStatus: 'PENDING_INVITE',
      inviteTokenHash: tokenHash,
      inviteTokenExpires: expiresAt,
      lastCredentialEmailSentAt: new Date(),
      isActive: true
    });

    let emailResult = { delivered: false, provider: 'none' };
    let emailError = null;
    try {
      emailResult = await sendEmployeeInviteEmail({
        toEmail: employee.email,
        firstName: employee.firstName,
        lastName: employee.lastName,
        username: employee.username,
        companyName: company.name,
        inviteToken: rawToken,
        isReset: false
      });
    } catch (mailErr) {
      emailError = mailErr.message;
    }

    return res.status(201).json({
      message: emailError
        ? `Personel kaydedildi ancak e-posta gönderilirken sorun oluştu: ${emailError}`
        : 'Personel başarıyla oluşturuldu ve şifre belirleme bağlantısı e-posta adresine gönderildi.',
      emailStatus: emailResult,
      employee: serializeEmployee(employee)
    });
  } catch (err) {
    console.error('[Employees:Create]', err);
    return res.status(500).json({ message: 'Personel oluşturulurken bir hata oluştu.' });
  }
});

// PUT /api/employees/:id — Update Genel Bilgiler, Özlük & Vardiya, or İzin Yönetimi
router.put('/:id', requireAuth, requireModerator, async (req, res) => {
  try {
    const employee = await Employee.findById(req.params.id);
    if (!employee) {
      return res.status(404).json({ message: 'Personel bulunamadı.' });
    }

    const company = await verifyCompanyOwnership(req.auth.id, employee.companyId);
    if (!company) {
      return res.status(403).json({ message: 'Bu personel üzerinde işlem yetkiniz yok.' });
    }

    const allowedFields = [
      'firstName',
      'lastName',
      'username',
      'email',
      'tcNo',
      'phone',
      'bloodGroup',
      'birthDate',
      'gender',
      'iban',
      'startDate',
      'role',
      'employmentType',
      'workMode',
      'scheduleType',
      'shiftStartTime',
      'shiftEndTime',
      'workDays',
      'customShiftStart',
      'annualLeaveTotal',
      'annualLeaveUsed'
    ];

    for (const field of allowedFields) {
      if (req.body[field] !== undefined) {
        employee[field] = req.body[field];
      }
    }

    await employee.save();

    // If moderator explicitly switches the employee back to FIXED schedule, remove dynamic overrides
    if (req.body.scheduleType === 'FIXED') {
      await ShiftAssignment.deleteMany({ employeeId: employee._id });
    }

    const pendingCount = await Vacation.countDocuments({
      employeeId: employee._id,
      status: 'PENDING'
    });
    const pendingMap = new Map([[employee._id.toString(), pendingCount]]);

    return res.json({
      message: 'Personel bilgileri ve çalışma düzeni güncellendi.',
      employee: serializeEmployee(employee, pendingMap)
    });
  } catch (err) {
    console.error('[Employees:Update]', err);
    if (err.code === 11000) {
      return res.status(409).json({
        message: 'Bu şirkette aynı kullanıcı adı veya e-posta başka bir personelde kullanılıyor.'
      });
    }
    return res.status(500).json({ message: 'Personel güncellenirken hata oluştu.' });
  }
});

// POST /api/employees/:id/send-invite — Resend expired 24h invite OR send password reset link via Resend
router.post('/:id/send-invite', requireAuth, requireModerator, async (req, res) => {
  try {
    const employee = await Employee.findById(req.params.id);
    if (!employee) {
      return res.status(404).json({ message: 'Personel bulunamadı.' });
    }

    const company = await verifyCompanyOwnership(req.auth.id, employee.companyId);
    if (!company) {
      return res.status(403).json({ message: 'Yetkisiz işlem.' });
    }

    if (!employee.isActive) {
      return res.status(400).json({
        message: 'Arşivlenmiş (işten ayrılmış) personele davet gönderilemez. Önce personeli arşivden geri yükleyin.'
      });
    }

    const isReset = employee.accountStatus === 'ACTIVE';
    const { rawToken, tokenHash, expiresAt } = generateInviteTokenPair();

    employee.inviteTokenHash = tokenHash;
    employee.inviteTokenExpires = expiresAt;
    employee.lastCredentialEmailSentAt = new Date();
    if (!isReset) {
      employee.accountStatus = 'PENDING_INVITE';
    }
    await employee.save();

    // If moderator explicitly switches the employee back to FIXED schedule, remove dynamic overrides
    if (req.body.scheduleType === 'FIXED') {
      await ShiftAssignment.deleteMany({ employeeId: employee._id });
    }

    const emailResult = await sendEmployeeInviteEmail({
      toEmail: employee.email,
      firstName: employee.firstName,
      lastName: employee.lastName,
      username: employee.username,
      companyName: company.name,
      inviteToken: rawToken,
      isReset
    });

    return res.json({
      message: isReset
        ? 'Şifre sıfırlama bağlantısı personelin e-posta adresine gönderildi.'
        : 'Yeni 24 saatlik aktivasyon bağlantısı personelin e-posta adresine gönderildi.',
      emailStatus: emailResult,
      employee: serializeEmployee(employee)
    });
  } catch (err) {
    console.error('[Employees:SendInvite]', err);
    return res.status(500).json({
      message: err.message || 'Bağlantı e-postası gönderilirken hata oluştu.'
    });
  }
});

// PATCH /api/employees/:id/archive — Offboard / deactivate employee & move to Company Archive
router.patch('/:id/archive', requireAuth, requireModerator, async (req, res) => {
  try {
    const employee = await Employee.findById(req.params.id);
    if (!employee) {
      return res.status(404).json({ message: 'Personel bulunamadı.' });
    }

    const company = await verifyCompanyOwnership(req.auth.id, employee.companyId);
    if (!company) {
      return res.status(403).json({ message: 'Yetkisiz işlem.' });
    }

    employee.isActive = false;
    employee.accountStatus = 'ARCHIVED';
    employee.archivedAt = new Date();
    employee.archiveReason = req.body.reason || 'İşten ayrıldı / Arşivlendi';
    employee.inviteTokenHash = null;
    employee.inviteTokenExpires = null;
    await employee.save();

    // If moderator explicitly switches the employee back to FIXED schedule, remove dynamic overrides
    if (req.body.scheduleType === 'FIXED') {
      await ShiftAssignment.deleteMany({ employeeId: employee._id });
    }

    return res.json({
      message: 'Personel aktif ekipten çıkarıldı, giriş yetkisi iptal edildi ve şirket arşivine taşındı.',
      employee: serializeEmployee(employee)
    });
  } catch (err) {
    console.error('[Employees:Archive]', err);
    return res.status(500).json({ message: 'Personel arşivlenirken hata oluştu.' });
  }
});

// PATCH /api/employees/:id/restore — Restore an archived employee back to active team
router.patch('/:id/restore', requireAuth, requireModerator, async (req, res) => {
  try {
    const employee = await Employee.findById(req.params.id);
    if (!employee) {
      return res.status(404).json({ message: 'Personel bulunamadı.' });
    }

    const company = await verifyCompanyOwnership(req.auth.id, employee.companyId);
    if (!company) {
      return res.status(403).json({ message: 'Yetkisiz işlem.' });
    }

    const { rawToken, tokenHash, expiresAt } = generateInviteTokenPair();

    employee.isActive = true;
    employee.archivedAt = null;
    employee.archiveReason = '';
    if (employee.passwordHash) {
      employee.accountStatus = 'ACTIVE';
    } else {
      employee.accountStatus = 'PENDING_INVITE';
      employee.inviteTokenHash = tokenHash;
      employee.inviteTokenExpires = expiresAt;
      try {
        await sendEmployeeInviteEmail({
          toEmail: employee.email,
          firstName: employee.firstName,
          lastName: employee.lastName,
          username: employee.username,
          companyName: company.name,
          inviteToken: rawToken,
          isReset: false
        });
      } catch (_) {}
    }

    await employee.save();

    // If moderator explicitly switches the employee back to FIXED schedule, remove dynamic overrides
    if (req.body.scheduleType === 'FIXED') {
      await ShiftAssignment.deleteMany({ employeeId: employee._id });
    }

    return res.json({
      message: 'Personel arşivden aktif ekibe geri yüklendi.',
      employee: serializeEmployee(employee)
    });
  } catch (err) {
    console.error('[Employees:Restore]', err);
    return res.status(500).json({ message: 'Personel geri yüklenirken hata oluştu.' });
  }
});

module.exports = router;
