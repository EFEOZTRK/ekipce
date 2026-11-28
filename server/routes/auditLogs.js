const express = require('express');
const AuditLog = require('../models/AuditLog');
const { requireAuth, requireOwnerOnly } = require('../middleware/auth');

const router = express.Router();

// GET /api/audit-logs?companyId=...&actionType=...&actorRole=...&limit=100
router.get('/', requireAuth, requireOwnerOnly, async (req, res) => {
  try {
    const { companyId, actionType, actorRole, search, limit } = req.query;
    const filter = { moderatorId: req.auth.id };

    if (companyId && companyId !== 'ALL') {
      filter.companyId = companyId;
    }
    if (actionType && actionType !== 'ALL') {
      filter.actionType = actionType;
    }
    if (actorRole && actorRole !== 'ALL') {
      filter.actorRole = actorRole;
    }
    if (search && search.trim()) {
      const regex = new RegExp(search.trim(), 'i');
      filter.$or = [{ summary: regex }, { targetName: regex }, { actorName: regex }, { companyName: regex }];
    }

    const maxRows = Math.min(300, Math.max(20, Number(limit || 120)));
    const logs = await AuditLog.find(filter).sort({ createdAt: -1 }).limit(maxRows);

    return res.json({ logs });
  } catch (err) {
    console.error('[AuditLogs:List]', err);
    return res.status(500).json({ message: 'İşlem kayıtları alınırken hata oluştu.' });
  }
});

module.exports = router;
