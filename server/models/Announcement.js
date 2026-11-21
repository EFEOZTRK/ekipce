const mongoose = require('mongoose');

const announcementSchema = new mongoose.Schema({
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
  title: { type: String, required: true, trim: true },
  content: { type: String, required: true, trim: true },
  priority: { type: String, enum: ['NORMAL', 'URGENT'], default: 'NORMAL' },
  sendToAll: { type: Boolean, default: true },
  recipientIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Employee' }],
  readBy: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Employee' }],
  sendEmail: { type: Boolean, default: true },
  emailSentCount: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now }
});

announcementSchema.index({ companyId: 1, createdAt: -1 });
announcementSchema.index({ recipientIds: 1, createdAt: -1 });

module.exports = mongoose.model('Announcement', announcementSchema);
