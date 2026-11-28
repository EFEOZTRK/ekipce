const express = require('express');
const crypto = require('crypto');
const Employee = require('../models/Employee');
const Company = require('../models/Company');
const Vacation = require('../models/Vacation');
const AttendanceLog = require('../models/AttendanceLog');
const ShiftAssignment = require('../models/ShiftAssignment');
const { requireAuth, requireModerator, requireOwnerOnly, verifyCompanyOwnership } = require('../middleware/auth');
const { sendEmployeeInviteEmail } = require('../utils/emailService');
const { recordAuditLog } = require('../utils/auditLogger');

const router = express.Router();

/**
 * Computes human-readable invite/account state and temporary transfer metadata.
 */
function serializeEmployee(empDoc, pendingMap = new Map(), activeCompanyId = null) {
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
  const homeCompanyIdStr = emp.companyId?._id?.toString() || emp.companyId?.toString();
  const isTransferredHere =
    Boolean(activeCompanyId) && Boolean(homeCompanyIdStr) && String(homeCompanyIdStr) !== String(activeCompanyId);

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayEnd = new Date();
  todayEnd.setHours(23, 59, 59, 999);

  const activeTransfer = (emp.branchTransfers || []).find(
    (tr) => new Date(tr.startDate) <= todayEnd && new Date(tr.endDate) >= todayStart
  );

  return {
    ...emp,
    computedStatus,
    isTransferredHere,
    homeCompanyName: emp.companyId?.name || '',
    activeTransfer: activeTransfer || null,
    hasPasskey: Boolean(emp.passkey?.credentialId),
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
    const company = await verifyCompanyOwnership(req.auth, companyId);
    if (!company) {
      return res.status(404).json({ message: 'Şirket bulunamadı veya erişim yetkiniz yok.' });
    }

    const showArchived = archived === 'true';

    // Include both home employees of this branch AND employees temporarily transferred into this branch
    const baseBranchCondition = showArchived
      ? { companyId: company._id, isActive: false }
      : {
          isActive: true,
          $or: [
            { companyId: company._id },
            {
              'branchTransfers.toCompanyId': company._id
            }
          ]
        };

    const andConditions = [baseBranchCondition];
    if (workMode) andConditions.push({ workMode });
    if (employmentType) andConditions.push({ employmentType });

    if (search && search.trim()) {
      const regex = new RegExp(search.trim(), 'i');
      andConditions.push({
        $or: [
          { firstName: regex },
          { lastName: regex },
          { username: regex },
          { email: regex },
          { role: regex },
          { tcNo: regex }
        ]
      });
    }

    const filter = andConditions.length === 1 ? andConditions[0] : { $and: andConditions };
    const vacStatuses = req.auth.role === 'MODERATOR' ? ['PENDING', 'PRE_APPROVED'] : ['PENDING'];

    const [employees, activeCount, archivedCount, allActiveDocs, pendingVacations, dynamicShiftEmpIds] = await Promise.all([
      Employee.find(filter)
        .select('-passwordHash -inviteTokenHash')
        .populate('companyId', 'name')
        .sort(showArchived ? { archivedAt: -1 } : { createdAt: -1 }),
      Employee.countDocuments({ companyId: company._id, isActive: true }),
      Employee.countDocuments({ companyId: company._id, isActive: false }),
      Employee.find({ companyId: company._id, isActive: true }).select('accountStatus inviteTokenExpires'),
      Vacation.find({ companyId: company._id, status: { $in: vacStatuses } }).select('employeeId'),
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
        const serialized = serializeEmployee(e, pendingMap, company._id);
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

// POST /api/employees — Create employee with Option B 24h Invite Link via Resend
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
      annualLeaveTotal,
      isBranchManager
    } = req.body;

    if (!companyId || !username || !email || !firstName || !lastName) {
      return res.status(400).json({
        message: 'Şirket, kullanıcı adı, e-posta, ad ve soyad alanları zorunludur.'
      });
    }

    const company = await verifyCompanyOwnership(req.auth, companyId);
    if (!company) {
      return res.status(404).json({ message: 'Şirket bulunamadı.' });
    }

    const cleanEmail = email.toLowerCase().trim();
    const cleanUsername = username.trim();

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
      isBranchManager: req.auth.role === 'MODERATOR' ? Boolean(isBranchManager) : false,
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

    await recordAuditLog({
      company,
      reqAuth: req.auth,
      actionType: 'EMPLOYEE_CREATED',
      targetName: `${employee.firstName} ${employee.lastName}`,
      summary: `Yeni personel eklendi: ${employee.firstName} ${employee.lastName} (${employee.role})`
    });

    return res.status(201).json({
      message: emailError
        ? `Personel kaydedildi ancak e-posta gönderilirken sorun oluştu: ${emailError}`
        : 'Personel başarıyla oluşturuldu ve şifre belirleme bağlantısı e-posta adresine gönderildi.',
      emailStatus: emailResult,
      employee: serializeEmployee(employee, new Map(), company._id)
    });
  } catch (err) {
    console.error('[Employees:Create]', err);
    return res.status(500).json({ message: 'Personel oluşturulurken bir hata oluştu.' });
  }
});

// PUT /api/employees/:id — Update Genel Bilgiler, Özlük & Vardiya, İzin Yönetimi, or Şube Müdürü Yetkisi
router.put('/:id', requireAuth, requireModerator, async (req, res) => {
  try {
    const employee = await Employee.findById(req.params.id);
    if (!employee) {
      return res.status(404).json({ message: 'Personel bulunamadı.' });
    }

    const company = await verifyCompanyOwnership(req.auth, employee.companyId);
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

    let rolePromotedSummary = null;
    if (req.body.isBranchManager !== undefined && req.auth.role === 'MODERATOR') {
      const nextVal = Boolean(req.body.isBranchManager);
      if (employee.isBranchManager !== nextVal) {
        employee.isBranchManager = nextVal;
        rolePromotedSummary = nextVal
          ? `${employee.firstName} ${employee.lastName} personeline Şube Müdürü yetkisi verildi.`
          : `${employee.firstName} ${employee.lastName} personelinin Şube Müdürü yetkisi kaldırıldı.`;
      }
    }

    await employee.save();

    if (req.body.scheduleType === 'FIXED') {
      await ShiftAssignment.deleteMany({ employeeId: employee._id });
    }

    await recordAuditLog({
      company,
      reqAuth: req.auth,
      actionType: rolePromotedSummary ? 'BRANCH_MANAGER_TOGGLED' : 'EMPLOYEE_UPDATED',
      targetName: `${employee.firstName} ${employee.lastName}`,
      summary:
        rolePromotedSummary ||
        `${employee.firstName} ${employee.lastName} personelinin özlük / çalışma bilgileri güncellendi.`
    });

    const pendingCount = await Vacation.countDocuments({
      employeeId: employee._id,
      status: { $in: ['PENDING', 'PRE_APPROVED'] }
    });
    const pendingMap = new Map([[employee._id.toString(), pendingCount]]);

    return res.json({
      message: rolePromotedSummary || 'Personel bilgileri ve çalışma düzeni güncellendi.',
      employee: serializeEmployee(employee, pendingMap, company._id)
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

// POST /api/employees/:id/reset-passkey — Reset employee's bound Passkey (FaceID / Fingerprint) when changing phones
router.post('/:id/reset-passkey', requireAuth, requireModerator, async (req, res) => {
  try {
    const employee = await Employee.findById(req.params.id);
    if (!employee) {
      return res.status(404).json({ message: 'Personel bulunamadı.' });
    }

    const company = await verifyCompanyOwnership(req.auth, employee.companyId);
    if (!company) {
      return res.status(403).json({ message: 'Yetkisiz işlem.' });
    }

    employee.passkey = {
      credentialId: null,
      publicKey: null,
      deviceName: '',
      registeredAt: null
    };
    await employee.save();

    await recordAuditLog({
      company,
      reqAuth: req.auth,
      actionType: 'PASSKEY_RESET',
      targetName: `${employee.firstName} ${employee.lastName}`,
      summary: `${employee.firstName} ${employee.lastName} personelinin Parmak İzi / FaceID cihaz kilidi sıfırlandı.`
    });

    return res.json({
      message: 'Personelin Parmak İzi / FaceID cihaz kilidi sıfırlandı. Personel yeni telefonundan giriş yaparak cihazını eşleştirebilir.',
      employee: serializeEmployee(employee, new Map(), company._id)
    });
  } catch (err) {
    console.error('[Employees:ResetPasskey]', err);
    return res.status(500).json({ message: 'Cihaz kilidi sıfırlanırken hata oluştu.' });
  }
});

// POST /api/employees/:id/branch-transfer — Temporarily assign an employee to another branch (Owner only)
router.post('/:id/branch-transfer', requireAuth, requireOwnerOnly, async (req, res) => {
  try {
    const { toCompanyId, startDate, endDate, note } = req.body;
    if (!toCompanyId || !startDate || !endDate) {
      return res.status(400).json({ message: 'Hedef şube, başlangıç ve bitiş tarihleri zorunludur.' });
    }

    const employee = await Employee.findById(req.params.id);
    if (!employee) {
      return res.status(404).json({ message: 'Personel bulunamadı.' });
    }

    const [homeCompany, targetCompany] = await Promise.all([
      verifyCompanyOwnership(req.auth, employee.companyId),
      verifyCompanyOwnership(req.auth, toCompanyId)
    ]);

    if (!homeCompany || !targetCompany) {
      return res.status(404).json({ message: 'Ana şube veya hedef şube bulunamadı.' });
    }

    if (String(homeCompany._id) === String(targetCompany._id)) {
      return res.status(400).json({ message: 'Personel zaten bu şubede kayıtlı. Farklı bir hedef şube seçin.' });
    }

    const sDate = new Date(`${startDate}T00:00:00`);
    const eDate = new Date(`${endDate}T23:59:59.999`);
    if (eDate < sDate) {
      return res.status(400).json({ message: 'Bitiş tarihi başlangıç tarihinden önce olamaz.' });
    }

    employee.branchTransfers = employee.branchTransfers || [];
    employee.branchTransfers.push({
      toCompanyId: targetCompany._id,
      toCompanyName: targetCompany.name,
      startDate: sDate,
      endDate: eDate,
      note: note || '',
      createdBy: req.auth.actorName || 'İşletme Sahibi'
    });

    await employee.save();

    await recordAuditLog({
      company: homeCompany,
      reqAuth: req.auth,
      actionType: 'BRANCH_TRANSFER_CREATED',
      targetName: `${employee.firstName} ${employee.lastName}`,
      summary: `${employee.firstName} ${employee.lastName} personeli ${startDate} – ${endDate} tarihleri arasında "${targetCompany.name}" şubesine geçici görevlendirildi.`
    });

    return res.status(201).json({
      message: `${employee.firstName} ${employee.lastName}, ${targetCompany.name} şubesine geçici olarak görevlendirildi.`,
      employee: serializeEmployee(employee, new Map(), homeCompany._id)
    });
  } catch (err) {
    console.error('[Employees:BranchTransfer]', err);
    return res.status(500).json({ message: 'Geçici görevlendirme kaydedilirken hata oluştu.' });
  }
});

// DELETE /api/employees/:id/branch-transfer/:transferId — Cancel temporary branch assignment
router.delete('/:id/branch-transfer/:transferId', requireAuth, requireOwnerOnly, async (req, res) => {
  try {
    const employee = await Employee.findById(req.params.id);
    if (!employee) {
      return res.status(404).json({ message: 'Personel bulunamadı.' });
    }

    const homeCompany = await verifyCompanyOwnership(req.auth, employee.companyId);
    if (!homeCompany) {
      return res.status(403).json({ message: 'Yetkisiz işlem.' });
    }

    employee.branchTransfers = (employee.branchTransfers || []).filter(
      (t) => String(t._id) !== String(req.params.transferId)
    );
    await employee.save();

    await recordAuditLog({
      company: homeCompany,
      reqAuth: req.auth,
      actionType: 'BRANCH_TRANSFER_DELETED',
      targetName: `${employee.firstName} ${employee.lastName}`,
      summary: `${employee.firstName} ${employee.lastName} personelinin geçici şube görevlendirmesi kaldırıldı.`
    });

    return res.json({
      message: 'Geçici şube görevlendirmesi iptal edildi.',
      employee: serializeEmployee(employee, new Map(), homeCompany._id)
    });
  } catch (err) {
    console.error('[Employees:DeleteBranchTransfer]', err);
    return res.status(500).json({ message: 'Geçici görevlendirme silinirken hata oluştu.' });
  }
});

// POST /api/employees/:id/send-invite — Resend expired 24h invite OR send password reset link
router.post('/:id/send-invite', requireAuth, requireModerator, async (req, res) => {
  try {
    const employee = await Employee.findById(req.params.id);
    if (!employee) {
      return res.status(404).json({ message: 'Personel bulunamadı.' });
    }

    const company = await verifyCompanyOwnership(req.auth, employee.companyId);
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

    const emailResult = await sendEmployeeInviteEmail({
      toEmail: employee.email,
      firstName: employee.firstName,
      lastName: employee.lastName,
      username: employee.username,
      companyName: company.name,
      inviteToken: rawToken,
      isReset
    });

    await recordAuditLog({
      company,
      reqAuth: req.auth,
      actionType: isReset ? 'PASSWORD_RESET_SENT' : 'INVITE_RESENT',
      targetName: `${employee.firstName} ${employee.lastName}`,
      summary: `${employee.firstName} ${employee.lastName} personeline ${isReset ? 'şifre sıfırlama' : '24 saatlik aktivasyon'} bağlantısı gönderildi.`
    });

    return res.json({
      message: isReset
        ? 'Şifre sıfırlama bağlantısı personelin e-posta adresine gönderildi.'
        : 'Yeni 24 saatlik aktivasyon bağlantısı personelin e-posta adresine gönderildi.',
      emailStatus: emailResult,
      employee: serializeEmployee(employee, new Map(), company._id)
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

    const company = await verifyCompanyOwnership(req.auth, employee.companyId);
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

    await recordAuditLog({
      company,
      reqAuth: req.auth,
      actionType: 'EMPLOYEE_ARCHIVED',
      targetName: `${employee.firstName} ${employee.lastName}`,
      summary: `${employee.firstName} ${employee.lastName} personeli işten ayrıldı olarak arşivlendi (${employee.archiveReason}).`
    });

    return res.json({
      message: 'Personel aktif ekipten çıkarıldı, giriş yetkisi iptal edildi ve şirket arşivine taşındı.',
      employee: serializeEmployee(employee, new Map(), company._id)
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

    const company = await verifyCompanyOwnership(req.auth, employee.companyId);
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

    await recordAuditLog({
      company,
      reqAuth: req.auth,
      actionType: 'EMPLOYEE_RESTORED',
      targetName: `${employee.firstName} ${employee.lastName}`,
      summary: `${employee.firstName} ${employee.lastName} personeli arşivden aktif ekibe geri yüklendi.`
    });

    return res.json({
      message: 'Personel arşivden aktif ekibe geri yüklendi.',
      employee: serializeEmployee(employee, new Map(), company._id)
    });
  } catch (err) {
    console.error('[Employees:Restore]', err);
    return res.status(500).json({ message: 'Personel geri yüklenirken hata oluştu.' });
  }
});

module.exports = router;
