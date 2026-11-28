const AuditLog = require('../models/AuditLog');

/**
 * Records an action performed by a MODERATOR (Owner) or BRANCH_MANAGER (Şube Müdürü).
 */
async function recordAuditLog({ company, reqAuth, actionType, targetName = '', summary, details = {} }) {
  try {
    if (!company || !reqAuth) return;
    const actorRole = reqAuth.role === 'MODERATOR' ? 'MODERATOR' : 'BRANCH_MANAGER';
    const actorName =
      reqAuth.actorName ||
      reqAuth.user?.name ||
      (reqAuth.employee ? `${reqAuth.employee.firstName} ${reqAuth.employee.lastName}` : 'Yönetici');

    await AuditLog.create({
      moderatorId: company.moderatorId,
      companyId: company._id,
      companyName: company.name || '',
      actorId: reqAuth.id,
      actorName,
      actorRole,
      actionType,
      targetName,
      summary,
      details
    });
  } catch (err) {
    console.error('[AuditLogger]', err.message);
  }
}

module.exports = { recordAuditLog };
