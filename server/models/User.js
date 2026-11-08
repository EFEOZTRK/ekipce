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
    default: () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) // Auto-deletes after 7 days unless cleared
  },

  // Self-Service Password Reset
  resetPasswordTokenHash: { type: String, default: null },
  resetPasswordExpires: { type: Date, default: null },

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

// Native MongoDB TTL index: if unverifiedExpiresAt is not null and reaches its timestamp,
// MongoDB automatically deletes the unverified moderator account after 7 days.
userSchema.index({ unverifiedExpiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('User', userSchema);
