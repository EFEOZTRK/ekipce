const mongoose = require('mongoose');

const companySchema = new mongoose.Schema({
  moderatorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  name: { type: String, required: true, trim: true },
  logoUrl: { type: String, default: '' },
  kioskToken: { type: String, required: true, unique: true }, // Unique slug/token for public kiosk URL
  settings: {
    shiftStartTime: { type: String, default: '09:00' }, // HH:mm format
    shiftEndTime: { type: String, default: '18:00' },   // HH:mm format
    lateThresholdMinutes: { type: Number, default: 15 },
    qrRotationSeconds: { type: Number, default: 30 },
    scanCooldownSeconds: { type: Number, default: 60 },
    allowOnlineRemoteCheckIn: { type: Boolean, default: true },
    workDays: { type: [Number], default: [1, 2, 3, 4, 5] } // 1=Mon ... 6=Sat, 0=Sun
  },
  createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('Company', companySchema);
