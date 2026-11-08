const mongoose = require('mongoose');

const shiftAssignmentSchema = new mongoose.Schema({
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
  employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
  dateKey: { type: String, required: true }, // "YYYY-MM-DD"
  isOffDay: { type: Boolean, default: false },
  startTime: { type: String, default: '09:00' }, // "HH:mm"
  endTime: { type: String, default: '18:00' },   // "HH:mm"
  label: { type: String, default: 'Vardiya' },   // e.g., "Sabah", "Standart", "Akşam", "OFF"
  updatedAt: { type: Date, default: Date.now }
});

shiftAssignmentSchema.index({ employeeId: 1, dateKey: 1 }, { unique: true });
shiftAssignmentSchema.index({ companyId: 1, dateKey: 1 });

module.exports = mongoose.model('ShiftAssignment', shiftAssignmentSchema);

