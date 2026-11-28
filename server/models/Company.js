const mongoose = require('mongoose');

const companySchema = new mongoose.Schema({
  moderatorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  name: { type: String, required: true, trim: true },
  logoUrl: { type: String, default: '' },
  kioskToken: { type: String, required: true, unique: true },

  // Branch GPS Coordinates & Adjustable Verification Radius
  location: {
    enabled: { type: Boolean, default: false },
    latitude: { type: Number, default: null },
    longitude: { type: Number, default: null },
    radiusMeters: { type: Number, default: 50 },
    addressLabel: { type: String, default: '' }
  },

  settings: {
    shiftStartTime: { type: String, default: '09:00' },
    shiftEndTime: { type: String, default: '18:00' },
    lateThresholdMinutes: { type: Number, default: 15 },
    qrRotationSeconds: { type: Number, default: 30 },
    scanCooldownSeconds: { type: Number, default: 60 },
    allowOnlineRemoteCheckIn: { type: Boolean, default: true },
    workDays: { type: [Number], default: [1, 2, 3, 4, 5] },

    // Phase 2 Puantaj & Overtime Rules
    breakMinutes: { type: Number, default: 60 }, // Daily break deducted from net work hours
    clampEarlyCheckIn: { type: Boolean, default: true }, // e.g. 08:45 check-in clamps to 09:00 shift start
    overtimeThresholdMinutes: { type: Number, default: 60 }, // Overtime only counts when >= 60 mins past shift end
    enforceLateMakeup: { type: Boolean, default: true }, // Show required check-out time (+lateMinutes)
    officialHolidays: { type: [String], default: [] } // Array of "YYYY-MM-DD" official holiday keys
  },
  createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('Company', companySchema);
