const mongoose = require('mongoose');

const attendanceLogSchema = new mongoose.Schema({
  employeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
  type: { type: String, enum: ['CHECK_IN', 'CHECK_OUT'], required: true },
  timestamp: { type: Date, default: Date.now },
  // shiftDateKey ties overnight check-outs (up to 05:00 AM next day) to the shift's starting calendar day ("YYYY-MM-DD")
  shiftDateKey: { type: String, default: '' },
  status: { type: String, enum: ['ON_TIME', 'LATE', 'EARLY_LEAVE'], default: 'ON_TIME' },
  method: { type: String, enum: ['QR_KIOSK', 'ONLINE_PORTAL', 'MANUAL_MODERATOR'], default: 'QR_KIOSK' },

  // Minute-level tracking & Late Make-up requirement ("HH:mm")
  lateMinutes: { type: Number, default: 0 },
  earlyLeaveMinutes: { type: Number, default: 0 },
  overtimeMinutes: { type: Number, default: 0 },
  requiredCheckOutTime: { type: String, default: '' },

  // GPS Location Verification & Option B Warning Flag
  gps: {
    verified: { type: Boolean, default: true },
    flagged: { type: Boolean, default: false },
    flagReason: { type: String, default: '' }, // e.g. "Konum Kapalı / Alınamadı" or "Mesafe Dışı (185m)"
    distanceMeters: { type: Number, default: null },
    latitude: { type: Number, default: null },
    longitude: { type: Number, default: null }
  },

  note: { type: String, default: '' }
});

attendanceLogSchema.index({ companyId: 1, timestamp: -1 });
attendanceLogSchema.index({ employeeId: 1, timestamp: -1 });
attendanceLogSchema.index({ employeeId: 1, shiftDateKey: 1 });

module.exports = mongoose.model('AttendanceLog', attendanceLogSchema);
