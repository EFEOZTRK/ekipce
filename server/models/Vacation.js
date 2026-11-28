const mongoose = require('mongoose');

const vacationSchema = new mongoose.Schema({
  employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
  type: {
    type: String,
    enum: ['Ücretli', 'Ücretsiz', 'Mazeret', 'Raporlu'],
    required: true
  },
  durationType: { type: String, enum: ['Tam Gün', 'Saatlik'], required: true },
  startDate: { type: Date, required: true },
  endDate: { type: Date, required: true },
  daysCount: { type: Number, default: 1 },
  hoursCount: { type: Number, default: 0 },
  description: { type: String, default: '' },

  // Two-step approval workflow:
  // PENDING -> PRE_APPROVED (by Şube Müdürü) -> APPROVED / REJECTED (by İşletme Sahibi)
  status: {
    type: String,
    enum: ['PENDING', 'PRE_APPROVED', 'APPROVED', 'REJECTED'],
    default: 'APPROVED'
  },
  createdBy: {
    type: String,
    enum: ['MODERATOR', 'BRANCH_MANAGER', 'EMPLOYEE'],
    default: 'MODERATOR'
  },
  preApprovedBy: { type: String, default: '' },
  preApprovedAt: { type: Date, default: null },
  moderatorNote: { type: String, default: '' },
  decidedAt: { type: Date, default: null },

  createdAt: { type: Date, default: Date.now }
});

vacationSchema.index({ companyId: 1, status: 1, startDate: 1, endDate: 1 });
vacationSchema.index({ employeeId: 1, startDate: -1 });

module.exports = mongoose.model('Vacation', vacationSchema);
