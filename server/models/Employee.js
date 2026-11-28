const mongoose = require('mongoose');

const branchTransferSchema = new mongoose.Schema({
  toCompanyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
  toCompanyName: { type: String, default: '' },
  startDate: { type: Date, required: true },
  endDate: { type: Date, required: true },
  note: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now }
});

const employeeSchema = new mongoose.Schema({
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
  username: { type: String, required: true, trim: true },
  email: { type: String, required: true, lowercase: true, trim: true },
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
  role: { type: String, default: 'Personel' },
  employmentType: { type: String, enum: ['Tam Zamanlı', 'Yarı Zamanlı'], default: 'Tam Zamanlı' },
  workMode: { type: String, enum: ['Online', 'Ofis (Onsite)'], default: 'Ofis (Onsite)' },

  // Schedule Mode: 'FIXED' vs 'DYNAMIC'
  scheduleType: { type: String, enum: ['FIXED', 'DYNAMIC'], default: 'FIXED' },
  shiftStartTime: { type: String, default: '09:00' },
  shiftEndTime: { type: String, default: '18:00' },
  workDays: { type: [Number], default: [1, 2, 3, 4, 5] },
  customShiftStart: { type: String, default: '' },

  // Cross-Branch Temporary Assignments (Geçici Şube Görevlendirmeleri)
  branchTransfers: { type: [branchTransferSchema], default: [] },

  // Branch Manager Permission (Şube Müdürü Yetkisi)
  isBranchManager: { type: Boolean, default: false },

  // Vacation Tracking (İzin Yönetimi)
  annualLeaveTotal: { type: Number, default: 14 },
  annualLeaveUsed: { type: Number, default: 0 },

  // WebAuthn Biometric Passkey (Parmak İzi / FaceID Cihaz Kilidi) & KVKK
  passkey: {
    credentialId: { type: String, default: null },
    publicKey: { type: String, default: null },
    deviceName: { type: String, default: '' },
    registeredAt: { type: Date, default: null }
  },
  kvkkApprovedAt: { type: Date, default: null },

  // Option B: Invite / Set-Password Token Flow
  inviteTokenHash: { type: String, default: null },
  inviteTokenExpires: { type: Date, default: null },
  accountStatus: {
    type: String,
    enum: ['PENDING_INVITE', 'ACTIVE', 'ARCHIVED'],
    default: 'PENDING_INVITE'
  },
  mustChangePassword: { type: Boolean, default: true },
  lastCredentialEmailSentAt: { type: Date },

  // Archive / Offboarding
  isActive: { type: Boolean, default: true },
  archivedAt: { type: Date, default: null },
  archiveReason: { type: String, default: '' },

  createdAt: { type: Date, default: Date.now }
});

employeeSchema.index({ companyId: 1, email: 1 }, { unique: true });
employeeSchema.index({ companyId: 1, username: 1 }, { unique: true });
employeeSchema.index({ companyId: 1, isActive: 1 });
employeeSchema.index({ email: 1, isActive: 1 });
employeeSchema.index({ username: 1, isActive: 1 });
employeeSchema.index({ 'branchTransfers.toCompanyId': 1 });

module.exports = mongoose.model('Employee', employeeSchema);
