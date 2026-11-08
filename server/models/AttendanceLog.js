const mongoose = require('mongoose');

const attendanceLogSchema = new mongoose.Schema({
  employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
  type: { type: String, enum: ['CHECK_IN', 'CHECK_OUT'], required: true },
  timestamp: { type: Date, default: Date.now },
  status: { type: String, enum: ['ON_TIME', 'LATE', 'EARLY_LEAVE'], default: 'ON_TIME' },
  method: { type: String, enum: ['QR_KIOSK', 'ONLINE_PORTAL', 'MANUAL_MODERATOR'], default: 'QR_KIOSK' },
  note: { type: String, default: '' }
});

attendanceLogSchema.index({ companyId: 1, timestamp: -1 });
attendanceLogSchema.index({ employeeId: 1, timestamp: -1 });

module.exports = mongoose.model('AttendanceLog', attendanceLogSchema);

