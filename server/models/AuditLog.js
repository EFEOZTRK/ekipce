const mongoose = require('mongoose');

const auditLogSchema = new mongoose.Schema({
  moderatorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
  companyName: { type: String, default: '' },
  actorId: { type: String, required: true },
  actorName: { type: String, required: true },
  actorRole: {
    type: String,
    enum: ['MODERATOR', 'BRANCH_MANAGER'],
    required: true
  },
  actionType: {
    type: String,
    required: true
    // e.g. 'EMPLOYEE_CREATE', 'EMPLOYEE_UPDATE', 'EMPLOYEE_ARCHIVE', 'EMPLOYEE_RESTORE',
    // 'SHIFT_UPDATE', 'SHIFT_APPROVE', 'SHIFT_REJECT', 'ATTENDANCE_MANUAL',
    // 'VACATION_CREATE', 'VACATION_PRE_APPROVE', 'VACATION_APPROVE', 'VACATION_REJECT',
    // 'BRANCH_TRANSFER', 'ANNOUNCEMENT_CREATE', 'COMPANY_SETTINGS'
  },
  targetName: { type: String, default: '' },
  summary: { type: String, required: true },
  details: { type: mongoose.Schema.Types.Mixed, default: {} },
  createdAt: { type: Date, default: Date.now }
});

auditLogSchema.index({ moderatorId: 1, createdAt: -1 });
auditLogSchema.index({ companyId: 1, createdAt: -1 });

module.exports = mongoose.model('AuditLog', auditLogSchema);
