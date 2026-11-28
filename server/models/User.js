const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true },

  // Moderator Email Verification & 7-Day Auto-Delete (MongoDB TTL)
  isEmailVerified: { type: Boolean, default: false },
  emailVerificationTokenHash: { type: String, default: null },
  emailVerificationExpires: { type: Date, default: null },
  unverifiedExpiresAt: {
    type: Date,
    default: () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
  },

  // Self-Service Password Reset
  resetPasswordTokenHash: { type: String, default: null },
  resetPasswordExpires: { type: Date, default: null },

  // Owner Account-Wide Daily Attendance Report Email Settings (All Branches)
  dailyReportSettings: {
    enabled: { type: Boolean, default: false },
    sendTime: { type: String, default: '21:00' }, // HH:mm
    lastSentDateKey: { type: String, default: '' } // YYYY-MM-DD
  },

  // Switch-Ready Subscription & PayTR State (Free Launch by default)
  subscription: {
    plan: {
      type: String,
      enum: ['FREE_BETA', 'TRIAL', 'STANDARD', 'PRO'],
      default: 'FREE_BETA'
    },
    status: {
      type: String,
      enum: ['FREE_ACTIVE', 'ACTIVE', 'PAST_DUE', 'CANCELED', 'EXPIRED'],
      default: 'FREE_ACTIVE'
    },
    currentPeriodStart: { type: Date, default: Date.now },
    currentPeriodEnd: { type: Date, default: null },
    grandfatheredUntil: { type: Date, default: null },
    paytrLastMerchantOid: { type: String, default: null }
  },

  createdAt: { type: Date, default: Date.now }
});

userSchema.index({ unverifiedExpiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('User', userSchema);
