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
      const user = await User.findById(decoded.id).select(
        '-passwordHash -emailVerificationTokenHash -resetPasswordTokenHash'
      );
      if (!user) {
        return res.status(401).json({ message: 'Geçersiz oturum.' });
      }
      req.auth = {
        id: user._id.toString(),
        role: 'MODERATOR',
        isOwner: true,
        isBranchManager: false,
        actorName: user.name,
        user
      };
      return next();
    }

    if (decoded.role === 'EMPLOYEE') {
      const employee = await Employee.findById(decoded.id)
        .select('-passwordHash -inviteTokenHash')
        .populate('companyId', 'name logoUrl location settings moderatorId');

      if (!employee || !employee.isActive || employee.accountStatus !== 'ACTIVE') {
        res.clearCookie('qr_token');
        return res.status(401).json({ message: 'Kullanıcı adı veya şifre hatalı.' });
      }

      req.auth = {
        id: employee._id.toString(),
        role: 'EMPLOYEE',
        isOwner: false,
        isBranchManager: Boolean(employee.isBranchManager),
        actorName: `${employee.firstName} ${employee.lastName}`,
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

/**
 * Strictly requires the Business Owner (MODERATOR).
 */
function requireOwnerOnly(req, res, next) {
  if (!req.auth || req.auth.role !== 'MODERATOR') {
    return res.status(403).json({
      message: 'Bu işlem yalnızca İşletme Sahibi (Ana Yönetici) tarafından yapılabilir.'
    });
  }
  next();
}

/**
 * Allows either the Business Owner (MODERATOR) OR an Employee promoted to Şube Müdürü (isBranchManager: true).
 */
function requireModerator(req, res, next) {
  if (!req.auth) {
    return res.status(401).json({ message: 'Oturum doğrulanamadı.' });
  }
  if (req.auth.role === 'MODERATOR' || (req.auth.role === 'EMPLOYEE' && req.auth.isBranchManager)) {
    return next();
  }
  return res.status(403).json({ message: 'Bu işlem için yönetici veya şube müdürü yetkisi gereklidir.' });
}

function requireEmployee(req, res, next) {
  if (!req.auth || req.auth.role !== 'EMPLOYEE') {
    return res.status(403).json({ message: 'Bu işlem yalnızca aktif personeller içindir.' });
  }
  next();
}

function requireActiveSubscription(req, res, next) {
  const billingEnabled = process.env.BILLING_ENABLED === 'true';
  if (!billingEnabled) {
    return next();
  }

  const user = req.auth?.user;
  if (!user) {
    return next();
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

/**
 * Verifies access to a company/branch:
 * - If MODERATOR (Owner): must own the company (`moderatorId === req.auth.id`).
 * - If BRANCH_MANAGER (Şube Müdürü): can ONLY access their own assigned company (`_id === req.auth.companyId`).
 */
async function verifyCompanyOwnership(moderatorIdOrAuth, companyId) {
  if (!companyId) return null;

  // Support passing either `req.auth` object or raw `moderatorId` string
  if (typeof moderatorIdOrAuth === 'object' && moderatorIdOrAuth !== null) {
    const auth = moderatorIdOrAuth;
    if (auth.role === 'MODERATOR') {
      return Company.findOne({ _id: companyId, moderatorId: auth.id });
    }
    if (auth.role === 'EMPLOYEE' && auth.isBranchManager) {
      if (String(auth.companyId) !== String(companyId)) return null;
      return Company.findById(companyId);
    }
    return null;
  }

  // Fallback when raw string ID is passed: check if it's a Moderator ID or a Branch Manager Employee ID
  const companyByMod = await Company.findOne({ _id: companyId, moderatorId: moderatorIdOrAuth });
  if (companyByMod) return companyByMod;

  const bmEmp = await Employee.findOne({
    _id: moderatorIdOrAuth,
    companyId,
    isActive: true,
    isBranchManager: true
  });
  if (bmEmp) {
    return Company.findById(companyId);
  }
  return null;
}

module.exports = {
  JWT_SECRET,
  requireAuth,
  requireModerator,
  requireOwnerOnly,
  requireEmployee,
  requireActiveSubscription,
  verifyCompanyOwnership
};
