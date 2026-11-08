const mongoose = require('mongoose');

const employeeSchema = new mongoose.Schema({
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
  username: { type: String, required: true, trim: true },
  email: { type: String, required: true, lowercase: true, trim: true },
  // Nullable initially until the employee sets their password via the Option B invite link
  passwordHash: { type: String, default: null },
  firstName: { type: String, required: true, trim: true },
  lastName: { type: String, required: true, trim: true },
  tcNo: { type: String, default: '' },
  phone: { type: String, default: '' },
  bloodGroup: { type: String, default: '' },
  birthDate: { type: Date },
  gender: { type: String, enum: ['Erkek', 'Kadın', 'Diğer'], default: 'Diğer' },

  // Finance, Contract & Shift Hours (Özlük, Finans & Vardiya)
  iban: { type: String, default: '' },
  startDate: { type: Date, default: Date.now },
  role: { type: String, default: 'Personel' }, // e.g., "Mühendis", "Bilişim Uzmanı"
  employmentType: { type: String, enum: ['Tam Zamanlı', 'Yarı Zamanlı'], default: 'Tam Zamanlı' },
  workMode: { type: String, enum: ['Online', 'Ofis (Onsite)'], default: 'Ofis (Onsite)' },

  // Schedule Mode: 'FIXED' (Recurring weekly days/hours) vs 'DYNAMIC' (Weekly/Monthly assigned shifts)
  scheduleType: { type: String, enum: ['FIXED', 'DYNAMIC'], default: 'FIXED' },
  shiftStartTime: { type: String, default: '09:00' }, // Per-employee contract start time (HH:mm)
  shiftEndTime: { type: String, default: '18:00' },   // Per-employee contract end time (HH:mm)
  workDays: { type: [Number], default: [1, 2, 3, 4, 5] }, // 1=Mon ... 6=Sat, 0=Sun
  customShiftStart: { type: String, default: '' },   // Legacy alias kept for compatibility

  // Vacation Tracking (İzin Yönetimi)
  annualLeaveTotal: { type: Number, default: 14 },
  annualLeaveUsed: { type: Number, default: 0 },

  // Option B: Invite / Set-Password Token Flow (Zero-Password Exposure)
  inviteTokenHash: { type: String, default: null },
  inviteTokenExpires: { type: Date, default: null },
  accountStatus: {
    type: String,
    enum: ['PENDING_INVITE', 'ACTIVE', 'ARCHIVED'],
    default: 'PENDING_INVITE'
  },
  mustChangePassword: { type: Boolean, default: true },
  lastCredentialEmailSentAt: { type: Date },

  // Archive / Offboarding (Eski Personel Arşivi)
  isActive: { type: Boolean, default: true },
  archivedAt: { type: Date, default: null },
  archiveReason: { type: String, default: '' },

  createdAt: { type: Date, default: Date.now }
});

// Compound indexes scoped to companyId so the same person (email / username / TC No)
// can be archived in Company A and hired in Company B without global uniqueness collisions.
employeeSchema.index({ companyId: 1, email: 1 }, { unique: true });
employeeSchema.index({ companyId: 1, username: 1 }, { unique: true });
employeeSchema.index({ companyId: 1, isActive: 1 });
employeeSchema.index({ email: 1, isActive: 1 });
employeeSchema.index({ username: 1, isActive: 1 });

module.exports = mongoose.model('Employee', employeeSchema);
