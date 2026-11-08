const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Employee = require('../models/Employee');
const Company = require('../models/Company');

const JWT_SECRET = process.env.JWT_SECRET || 'qr_personel_super_secret_jwt_key_2026';

function extractToken(req) {
  if (req.cookies && req.cookies.qr_token) {
    return req.cookies.qr_token;
  }
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7);
  }
  return null;
}

async function requireAuth(req, res, next) {
  try {
    const token = extractToken(req);
    if (!token) {
      return res.status(401).json({ message: 'Oturum bulunamadı. Lütfen giriş yapın.' });
    }

    const decoded = jwt.verify(token, JWT_SECRET);

    if (decoded.role === 'MODERATOR') {
      const user = await User.findById(decoded.id).select('-passwordHash -emailVerificationTokenHash -resetPasswordTokenHash');
      if (!user) {
        return res.status(401).json({ message: 'Geçersiz oturum.' });
      }
      req.auth = {
        id: user._id.toString(),
        role: 'MODERATOR',
        user
      };
      return next();
    }

    if (decoded.role === 'EMPLOYEE') {
      const employee = await Employee.findById(decoded.id)
        .select('-passwordHash -inviteTokenHash')
        .populate('companyId', 'name logoUrl settings');

      // Crucial: If employee was archived/deactivated, immediately reject active session
      if (!employee || !employee.isActive || employee.accountStatus !== 'ACTIVE') {
        res.clearCookie('qr_token');
        return res.status(401).json({ message: 'Kullanıcı adı veya şifre hatalı.' });
      }

      req.auth = {
        id: employee._id.toString(),
        role: 'EMPLOYEE',
        companyId: employee.companyId?._id?.toString() || employee.companyId?.toString(),
        employee
      };
      return next();
    }

    return res.status(401).json({ message: 'Geçersiz yetki rolü.' });
  } catch (err) {
    return res.status(401).json({ message: 'Oturum süresi doldu veya geçersiz. Lütfen tekrar giriş yapın.' });
  }
}

function requireModerator(req, res, next) {
  if (!req.auth || req.auth.role !== 'MODERATOR') {
    return res.status(403).json({ message: 'Bu işlem için yönetici (moderatör) yetkisi gereklidir.' });
  }
  next();
}

function requireEmployee(req, res, next) {
  if (!req.auth || req.auth.role !== 'EMPLOYEE') {
    return res.status(403).json({ message: 'Bu işlem yalnızca aktif personeller içindir.' });
  }
  next();
}

/**
 * Switch-ready subscription guard:
 * When BILLING_ENABLED !== 'true', passes through immediately (Free Launch Mode).
 * When BILLING_ENABLED === 'true', checks active subscription or grandfathered grace period.
 */
function requireActiveSubscription(req, res, next) {
  const billingEnabled = process.env.BILLING_ENABLED === 'true';
  if (!billingEnabled) {
    return next();
  }

  const user = req.auth?.user;
  if (!user) {
    return res.status(401).json({ message: 'Oturum doğrulanamadı.' });
  }

  const sub = user.subscription || {};
  const now = new Date();

  if (sub.grandfatheredUntil && new Date(sub.grandfatheredUntil) > now) {
    return next();
  }

  if (sub.status === 'ACTIVE' && (!sub.currentPeriodEnd || new Date(sub.currentPeriodEnd) > now)) {
    return next();
  }

  return res.status(402).json({
    code: 'SUBSCRIPTION_REQUIRED',
    message: 'Devam etmek için abonelik paketinizi aktifleştirmeniz gerekmektedir.'
  });
}

async function verifyCompanyOwnership(moderatorId, companyId) {
  if (!companyId) return null;
  const company = await Company.findOne({ _id: companyId, moderatorId });
  return company;
}

module.exports = {
  JWT_SECRET,
  requireAuth,
  requireModerator,
  requireEmployee,
  requireActiveSubscription,
  verifyCompanyOwnership
};
