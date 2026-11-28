const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Company = require('../models/Company');
const Employee = require('../models/Employee');
const { JWT_SECRET, requireAuth, requireOwnerOnly, requireEmployee } = require('../middleware/auth');
const {
  sendModeratorVerificationEmail,
  sendPasswordResetEmail
} = require('../utils/emailService');

const router = express.Router();

const GENERIC_AUTH_ERROR = 'Kullanıcı adı veya şifre hatalı.';

function signAuthToken(payload) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '7d' });
}

function setAuthCookie(res, token) {
  res.cookie('qr_token', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 7 * 24 * 60 * 60 * 1000
  });
}

function hashToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

// POST /api/auth/register — Moderator-only registration with 7-day Email Verification
router.post('/register', async (req, res) => {
  try {
    const { name, email, password, companyName } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ message: 'Ad, e-posta ve şifre alanları zorunludur.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ message: 'Şifre en az 6 karakter olmalıdır.' });
    }

    const cleanEmail = email.toLowerCase().trim();
    const existing = await User.findOne({ email: cleanEmail });
    if (existing) {
      return res.status(409).json({
        message: 'Bu e-posta adresi ile kayıtlı bir yönetici zaten mevcut.'
      });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const rawVerifyToken = crypto.randomBytes(24).toString('hex');
    const sevenDaysFromNow = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const user = await User.create({
      name: name.trim(),
      email: cleanEmail,
      passwordHash,
      isEmailVerified: false,
      emailVerificationTokenHash: hashToken(rawVerifyToken),
      emailVerificationExpires: sevenDaysFromNow,
      unverifiedExpiresAt: sevenDaysFromNow
    });

    if (companyName && companyName.trim()) {
      const kioskToken = crypto.randomBytes(12).toString('hex');
      await Company.create({
        moderatorId: user._id,
        name: companyName.trim(),
        kioskToken
      });
    }

    let emailDelivered = false;
    let emailError = null;
    try {
      const result = await sendModeratorVerificationEmail({
        toEmail: user.email,
        name: user.name,
        verificationToken: rawVerifyToken
      });
      emailDelivered = result.delivered;
    } catch (mailErr) {
      emailError = mailErr.message;
    }

    return res.status(201).json({
      requiresEmailVerification: true,
      email: user.email,
      emailDelivered,
      message: emailError
        ? `Hesabınız oluşturuldu ancak doğrulama e-postası gönderilirken hata oluştu (${emailError}). Giriş ekranından tekrar gönderebilirsiniz.`
        : 'Kaydınız oluşturuldu! Giriş yapabilmek için lütfen e-posta adresinize gönderilen doğrulama bağlantısına tıklayın. (7 gün içinde doğrulanmayan hesaplar otomatik silinir.)'
    });
  } catch (err) {
    console.error('[Auth:Register]', err);
    return res.status(500).json({ message: 'Kayıt sırasında bir hata oluştu.' });
  }
});

// POST /api/auth/verify-email
router.post('/verify-email', async (req, res) => {
  try {
    const { token } = req.body;
    if (!token) {
      return res.status(400).json({ message: 'Doğrulama anahtarı eksik.' });
    }

    const tokenHash = hashToken(token);
    const user = await User.findOne({
      emailVerificationTokenHash: tokenHash,
      emailVerificationExpires: { $gt: new Date() }
    });

    if (!user) {
      return res.status(400).json({
        message: 'Doğrulama bağlantısı geçersiz veya süresi dolmuş.'
      });
    }

    user.isEmailVerified = true;
    user.emailVerificationTokenHash = null;
    user.emailVerificationExpires = null;
    user.unverifiedExpiresAt = null;
    await user.save();

    const authToken = signAuthToken({ id: user._id.toString(), role: 'MODERATOR' });
    setAuthCookie(res, authToken);

    return res.json({
      message: 'E-posta adresiniz başarıyla doğrulandı! Yönlendiriliyorsunuz...',
      token: authToken,
      role: 'MODERATOR',
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        subscription: user.subscription,
        dailyReportSettings: user.dailyReportSettings
      }
    });
  } catch (err) {
    console.error('[Auth:VerifyEmail]', err);
    return res.status(500).json({ message: 'E-posta doğrulanırken bir hata oluştu.' });
  }
});

// POST /api/auth/resend-verification
router.post('/resend-verification', async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ message: 'Lütfen e-posta adresinizi girin.' });
    }

    const user = await User.findOne({ email: email.toLowerCase().trim() });
    if (!user) {
      return res.json({
        message: 'Eğer bu e-posta ile doğrulanmamış bir kayıt varsa yeni bağlantı gönderildi.'
      });
    }

    if (user.isEmailVerified) {
      return res.status(400).json({ message: 'Bu e-posta adresi zaten doğrulanmış. Giriş yapabilirsiniz.' });
    }

    const rawVerifyToken = crypto.randomBytes(24).toString('hex');
    const sevenDaysFromNow = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    user.emailVerificationTokenHash = hashToken(rawVerifyToken);
    user.emailVerificationExpires = sevenDaysFromNow;
    await user.save();

    await sendModeratorVerificationEmail({
      toEmail: user.email,
      name: user.name,
      verificationToken: rawVerifyToken
    });

    return res.json({
      message: 'Yeni doğrulama bağlantısı e-posta adresinize gönderildi.'
    });
  } catch (err) {
    console.error('[Auth:ResendVerification]', err);
    return res.status(500).json({ message: err.message || 'Doğrulama e-postası gönderilemedi.' });
  }
});

// POST /api/auth/login — Unified Moderator & Employee login (with Passkey / Biometric Device Lock check)
router.post('/login', async (req, res) => {
  try {
    const { identifier, email, username, password, loginType, passkeyCredentialId } = req.body;
    const rawId = (identifier || email || username || '').trim();

    if (!rawId || !password) {
      return res.status(400).json({ message: 'Lütfen kullanıcı adı/e-posta ve şifrenizi girin.' });
    }

    const normalizedId = rawId.toLowerCase();

    // 1. Check Moderator login first
    if (loginType !== 'EMPLOYEE') {
      const moderator = await User.findOne({ email: normalizedId });
      if (moderator) {
        const isMatch = await bcrypt.compare(password, moderator.passwordHash);
        if (isMatch) {
          if (!moderator.isEmailVerified) {
            return res.status(403).json({
              code: 'EMAIL_NOT_VERIFIED',
              email: moderator.email,
              message: 'Giriş yapmadan önce e-posta adresinizi doğrulamanız gerekmektedir.'
            });
          }

          const token = signAuthToken({ id: moderator._id.toString(), role: 'MODERATOR' });
          setAuthCookie(res, token);
          return res.json({
            message: 'Giriş başarılı.',
            token,
            role: 'MODERATOR',
            user: {
              _id: moderator._id,
              name: moderator.name,
              email: moderator.email,
              subscription: moderator.subscription,
              dailyReportSettings: moderator.dailyReportSettings
            }
          });
        }
        if (loginType === 'MODERATOR') {
          return res.status(401).json({ message: GENERIC_AUTH_ERROR });
        }
      }
    }

    // 2. Check active Employee profiles
    const activeEmployees = await Employee.find({
      isActive: true,
      accountStatus: 'ACTIVE',
      $or: [
        { email: normalizedId },
        { username: rawId },
        { username: normalizedId }
      ]
    }).populate('companyId', 'name logoUrl location settings');

    if (!activeEmployees.length) {
      return res.status(401).json({ message: GENERIC_AUTH_ERROR });
    }

    let matchedEmployee = null;
    for (const emp of activeEmployees) {
      if (emp.passwordHash && (await bcrypt.compare(password, emp.passwordHash))) {
        matchedEmployee = emp;
        break;
      }
    }

    if (!matchedEmployee) {
      return res.status(401).json({ message: GENERIC_AUTH_ERROR });
    }

    // 3. Enforce Biometric Passkey (Parmak İzi / FaceID) at Account Entry if the employee has bound their phone!
    const boundCredentialId = matchedEmployee.passkey?.credentialId;
    if (boundCredentialId) {
      if (!passkeyCredentialId) {
        // Tell the frontend to pop up the phone's FaceID / Fingerprint verification prompt for this credentialId
        return res.status(200).json({
          requiresPasskey: true,
          credentialId: boundCredentialId,
          employeeName: `${matchedEmployee.firstName} ${matchedEmployee.lastName}`,
          message: 'Hesabınıza girişi tamamlamak için lütfen telefonunuzun Parmak İzi / FaceID doğrulamasını onaylayın.'
        });
      }

      if (String(passkeyCredentialId) !== String(boundCredentialId)) {
        return res.status(403).json({
          code: 'PASSKEY_MISMATCH',
          message:
            'Bu personel hesabı başka bir telefona (Parmak İzi / FaceID) kilitlidir. Başkasının telefonundan giriş yapılamaz!'
        });
      }
    }

    const token = signAuthToken({
      id: matchedEmployee._id.toString(),
      role: 'EMPLOYEE',
      companyId: matchedEmployee.companyId?._id?.toString() || matchedEmployee.companyId?.toString()
    });
    setAuthCookie(res, token);

    const empObj = matchedEmployee.toObject();
    delete empObj.passwordHash;
    delete empObj.inviteTokenHash;

    return res.json({
      message: 'Giriş başarılı.',
      token,
      role: 'EMPLOYEE',
      employee: empObj
    });
  } catch (err) {
    console.error('[Auth:Login]', err);
    return res.status(500).json({ message: 'Giriş yapılırken bir hata oluştu.' });
  }
});

// POST /api/auth/passkey/register — Employee registers their phone's FaceID / Fingerprint Passkey
router.post('/passkey/register', requireAuth, requireEmployee, async (req, res) => {
  try {
    const { credentialId, publicKey, deviceName } = req.body;
    if (!credentialId) {
      return res.status(400).json({ message: 'Biyometrik cihaz anahtarı (credentialId) alınamadı.' });
    }

    const employee = await Employee.findById(req.auth.id);
    if (!employee) {
      return res.status(404).json({ message: 'Personel bulunamadı.' });
    }

    employee.passkey = {
      credentialId: String(credentialId),
      publicKey: publicKey || '',
      deviceName: deviceName || 'Mobil Cihaz (Parmak İzi / FaceID)',
      registeredAt: new Date()
    };
    await employee.save();

    return res.json({
      message: 'Parmak İzi / FaceID cihaz kilidiniz başarıyla tanımlandı! Artık hesabınıza yalnızca bu cihazdan biyometrik doğrulama ile girilebilir.',
      passkey: employee.passkey
    });
  } catch (err) {
    console.error('[Auth:PasskeyRegister]', err);
    return res.status(500).json({ message: 'Parmak izi / FaceID kaydedilirken hata oluştu.' });
  }
});

// POST /api/auth/kvkk-approve — Employee approves KVKK consent
router.post('/kvkk-approve', requireAuth, requireEmployee, async (req, res) => {
  try {
    const employee = await Employee.findById(req.auth.id);
    if (!employee) {
      return res.status(404).json({ message: 'Personel bulunamadı.' });
    }
    employee.kvkkApprovedAt = new Date();
    await employee.save();
    return res.json({
      message: 'KVKK Aydınlatma Metni ve Açık Rıza onayınız kaydedildi.',
      kvkkApprovedAt: employee.kvkkApprovedAt
    });
  } catch (err) {
    console.error('[Auth:KvkkApprove]', err);
    return res.status(500).json({ message: 'KVKK onayı kaydedilirken hata oluştu.' });
  }
});

// PUT /api/auth/owner-settings — Owner updates account-wide settings (e.g. Daily All-Branches Report Email Time)
router.put('/owner-settings', requireAuth, requireOwnerOnly, async (req, res) => {
  try {
    const { name, dailyReportEnabled, dailyReportSendTime } = req.body;
    const user = await User.findById(req.auth.id);
    if (!user) {
      return res.status(404).json({ message: 'Yönetici hesabı bulunamadı.' });
    }

    if (name && name.trim()) {
      user.name = name.trim();
    }

    user.dailyReportSettings = {
      enabled: Boolean(dailyReportEnabled),
      sendTime: dailyReportSendTime || user.dailyReportSettings?.sendTime || '21:00',
      lastSentDateKey: user.dailyReportSettings?.lastSentDateKey || ''
    };

    await user.save();
    return res.json({
      message: 'Yönetici hesap ve günlük rapor ayarlarınız kaydedildi.',
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        subscription: user.subscription,
        dailyReportSettings: user.dailyReportSettings
      }
    });
  } catch (err) {
    console.error('[Auth:OwnerSettings]', err);
    return res.status(500).json({ message: 'Ayarlar güncellenirken hata oluştu.' });
  }
});

// POST /api/auth/forgot-password
router.post('/forgot-password', async (req, res) => {
  try {
    const { identifier, accountType } = req.body;
    const rawId = (identifier || '').trim();
    if (!rawId) {
      return res.status(400).json({ message: 'Lütfen e-posta adresinizi veya kullanıcı adınızı girin.' });
    }

    const normalizedId = rawId.toLowerCase();
    const rawResetToken = crypto.randomBytes(24).toString('hex');
    const tokenHash = hashToken(rawResetToken);
    const expiresInOneHour = new Date(Date.now() + 60 * 60 * 1000);

    if (accountType !== 'EMPLOYEE') {
      const moderator = await User.findOne({ email: normalizedId });
      if (moderator) {
        moderator.resetPasswordTokenHash = tokenHash;
        moderator.resetPasswordExpires = expiresInOneHour;
        await moderator.save();

        await sendPasswordResetEmail({
          toEmail: moderator.email,
          name: moderator.name,
          resetToken: rawResetToken,
          accountType: 'MODERATOR'
        });

        return res.json({
          message: 'Şifre sıfırlama bağlantısı e-posta adresinize gönderildi.'
        });
      }
    }

    const employee = await Employee.findOne({
      isActive: true,
      $or: [{ email: normalizedId }, { username: rawId }, { username: normalizedId }]
    });

    if (employee) {
      employee.inviteTokenHash = tokenHash;
      employee.inviteTokenExpires = expiresInOneHour;
      await employee.save();

      await sendPasswordResetEmail({
        toEmail: employee.email,
        name: `${employee.firstName} ${employee.lastName}`,
        resetToken: rawResetToken,
        accountType: 'EMPLOYEE'
      });
    }

    return res.json({
      message: 'Kayıtlı bir hesap bulunduysa şifre sıfırlama bağlantısı e-posta adresine gönderildi.'
    });
  } catch (err) {
    console.error('[Auth:ForgotPassword]', err);
    return res.status(500).json({ message: err.message || 'Şifre sıfırlama e-postası gönderilirken hata oluştu.' });
  }
});

// POST /api/auth/reset-password
router.post('/reset-password', async (req, res) => {
  try {
    const { token, password, accountType } = req.body;
    if (!token || !password) {
      return res.status(400).json({ message: 'Geçersiz bağlantı veya şifre.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ message: 'Yeni şifreniz en az 6 karakter olmalıdır.' });
    }

    const tokenHash = hashToken(token);

    if (accountType === 'MODERATOR') {
      const user = await User.findOne({
        resetPasswordTokenHash: tokenHash,
        resetPasswordExpires: { $gt: new Date() }
      });

      if (!user) {
        return res.status(400).json({ message: 'Şifre sıfırlama bağlantısı geçersiz veya süresi dolmuş.' });
      }

      user.passwordHash = await bcrypt.hash(password, 10);
      user.resetPasswordTokenHash = null;
      user.resetPasswordExpires = null;
      user.isEmailVerified = true;
      user.unverifiedExpiresAt = null;
      await user.save();

      return res.json({ message: 'Yönetici şifreniz başarıyla güncellendi. Giriş yapabilirsiniz.' });
    }

    const employee = await Employee.findOne({
      inviteTokenHash: tokenHash,
      inviteTokenExpires: { $gt: new Date() },
      isActive: true
    });

    if (!employee) {
      return res.status(400).json({ message: 'Şifre sıfırlama bağlantısı geçersiz veya süresi dolmuş.' });
    }

    employee.passwordHash = await bcrypt.hash(password, 10);
    employee.inviteTokenHash = null;
    employee.inviteTokenExpires = null;
    employee.accountStatus = 'ACTIVE';
    employee.mustChangePassword = false;
    await employee.save();

    return res.json({ message: 'Personel şifreniz başarıyla güncellendi. Giriş yapabilirsiniz.' });
  } catch (err) {
    console.error('[Auth:ResetPassword]', err);
    return res.status(500).json({ message: 'Şifre güncellenirken bir hata oluştu.' });
  }
});

// GET /api/auth/verify-invite?token=...
router.get('/verify-invite', async (req, res) => {
  try {
    const { token } = req.query;
    if (!token) {
      return res.status(400).json({ message: 'Geçersiz davet bağlantısı.' });
    }

    const tokenHash = hashToken(token);
    const employee = await Employee.findOne({
      inviteTokenHash: tokenHash,
      inviteTokenExpires: { $gt: new Date() },
      isActive: true
    }).populate('companyId', 'name logoUrl');

    if (!employee) {
      return res.status(400).json({
        expired: true,
        message:
          'Bu davet bağlantısının 24 saatlik süresi dolmuş veya daha önce kullanılmış. Lütfen yöneticinizden yeni bir aktivasyon bağlantısı göndermesini isteyin.'
      });
    }

    return res.json({
      valid: true,
      employee: {
        firstName: employee.firstName,
        lastName: employee.lastName,
        username: employee.username,
        email: employee.email,
        companyName: employee.companyId?.name || 'Şirketiniz'
      }
    });
  } catch (err) {
    console.error('[Auth:VerifyInvite]', err);
    return res.status(500).json({ message: 'Bağlantı doğrulanırken hata oluştu.' });
  }
});

// POST /api/auth/set-password (Employee sets their password + KVKK approval + optional Passkey registration)
router.post('/set-password', async (req, res) => {
  try {
    const { token, password, kvkkApproved, passkey } = req.body;
    if (!token || !password) {
      return res.status(400).json({ message: 'Bağlantı anahtarı ve yeni şifre zorunludur.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ message: 'Şifreniz en az 6 karakter olmalıdır.' });
    }

    const tokenHash = hashToken(token);
    const employee = await Employee.findOne({
      inviteTokenHash: tokenHash,
      inviteTokenExpires: { $gt: new Date() },
      isActive: true
    }).populate('companyId', 'name logoUrl location settings');

    if (!employee) {
      return res.status(400).json({
        message: 'Bu davet veya şifre sıfırlama bağlantısının süresi dolmuş ya da daha önce kullanılmış.'
      });
    }

    employee.passwordHash = await bcrypt.hash(password, 10);
    employee.inviteTokenHash = null;
    employee.inviteTokenExpires = null;
    employee.accountStatus = 'ACTIVE';
    employee.mustChangePassword = false;
    if (kvkkApproved) {
      employee.kvkkApprovedAt = new Date();
    }
    if (passkey && passkey.credentialId) {
      employee.passkey = {
        credentialId: String(passkey.credentialId),
        publicKey: passkey.publicKey || '',
        deviceName: passkey.deviceName || 'Mobil Cihaz (Parmak İzi / FaceID)',
        registeredAt: new Date()
      };
    }
    await employee.save();

    const authToken = signAuthToken({
      id: employee._id.toString(),
      role: 'EMPLOYEE',
      companyId: employee.companyId?._id?.toString() || employee.companyId?.toString()
    });
    setAuthCookie(res, authToken);

    const empObj = employee.toObject();
    delete empObj.passwordHash;
    delete empObj.inviteTokenHash;

    return res.json({
      message: 'Şifreniz başarıyla belirlendi ve hesabınız aktifleştirildi.',
      token: authToken,
      role: 'EMPLOYEE',
      employee: empObj
    });
  } catch (err) {
    console.error('[Auth:SetPassword]', err);
    return res.status(500).json({ message: 'Şifre belirlenirken bir hata oluştu.' });
  }
});

// GET /api/auth/me
router.get('/me', requireAuth, async (req, res) => {
  if (req.auth.role === 'MODERATOR') {
    return res.json({
      role: 'MODERATOR',
      user: req.auth.user,
      billingEnabled: process.env.BILLING_ENABLED === 'true'
    });
  }
  return res.json({
    role: 'EMPLOYEE',
    employee: req.auth.employee
  });
});

// POST /api/auth/logout
router.post('/logout', (req, res) => {
  res.clearCookie('qr_token');
  return res.json({ message: 'Çıkış yapıldı.' });
});

module.exports = router;
