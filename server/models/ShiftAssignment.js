const mongoose = require('mongoose');

const shiftAssignmentSchema = new mongoose.Schema({
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
  employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
  dateKey: { type: String, required: true }, // "YYYY-MM-DD"
  isOffDay: { type: Boolean, default: false },
  startTime: { type: String, default: '09:00' },
  endTime: { type: String, default: '18:00' },
  label: { type: String, default: 'Vardiya' },

  // Branch Manager -> Owner Approval Workflow
  approvalStatus: {
    type: String,
    enum: ['APPROVED', 'PENDING_APPROVAL', 'REJECTED'],
    default: 'APPROVED'
  },
  submittedByName: { type: String, default: '' },
  submittedByRole: {
    type: String,
    enum: ['MODERATOR', 'BRANCH_MANAGER'],
    default: 'MODERATOR'
  },
  updatedAt: { type: Date, default: Date.now }
});

shiftAssignmentSchema.index({ employeeId: 1, dateKey: 1 }, { unique: true });
shiftAssignmentSchema.index({ companyId: 1, dateKey: 1 });
shiftAssignmentSchema.index({ companyId: 1, approvalStatus: 1 });

module.exports = mongoose.model('ShiftAssignment', shiftAssignmentSchema);
