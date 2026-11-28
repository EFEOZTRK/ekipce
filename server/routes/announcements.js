const express = require('express');
const Announcement = require('../models/Announcement');
const Employee = require('../models/Employee');
const { requireAuth, requireModerator, requireEmployee, verifyCompanyOwnership } = require('../middleware/auth');
const { sendAnnouncementEmail } = require('../utils/emailService');
const { recordAuditLog } = require('../utils/auditLogger');

const router = express.Router();

// GET /api/announcements?companyId=... — Moderator lists announcements for the company
router.get('/', requireAuth, requireModerator, async (req, res) => {
  try {
    const { companyId } = req.query;
    const company = await verifyCompanyOwnership(req.auth, companyId);
    if (!company) {
      return res.status(404).json({ message: 'Şirket bulunamadı.' });
    }

    const announcements = await Announcement.find({ companyId: company._id })
      .sort({ createdAt: -1 })
      .limit(40)
      .populate('recipientIds', 'firstName lastName role')
      .populate('readBy', 'firstName lastName');

    return res.json({ announcements });
  } catch (err) {
    console.error('[Announcements:List]', err);
    return res.status(500).json({ message: 'Duyurular alınırken hata oluştu.' });
  }
});

// POST /api/announcements — Moderator creates announcement & emails selected employees
router.post('/', requireAuth, requireModerator, async (req, res) => {
  try {
    const { companyId, title, content, priority, sendToAll, recipientIds, sendEmail } = req.body;
    if (!companyId || !title?.trim() || !content?.trim()) {
      return res.status(400).json({ message: 'Duyuru başlığı ve mesaj içeriği zorunludur.' });
    }

    const company = await verifyCompanyOwnership(req.auth, companyId);
    if (!company) {
      return res.status(404).json({ message: 'Şirket bulunamadı.' });
    }

    const filter = { companyId: company._id, isActive: true };
    if (!sendToAll) {
      if (!Array.isArray(recipientIds) || !recipientIds.length) {
        return res.status(400).json({ message: 'Lütfen duyurunun gönderileceği en az bir personel seçin.' });
      }
      filter._id = { $in: recipientIds };
    }

    const targetEmployees = await Employee.find(filter).select('firstName lastName email');
    if (!targetEmployees.length) {
      return res.status(400).json({ message: 'Seçilen kriterlere uygun aktif personel bulunamadı.' });
    }

    const finalRecipientIds = targetEmployees.map((e) => e._id);

    let emailSentCount = 0;
    if (sendEmail !== false) {
      const results = await Promise.allSettled(
        targetEmployees.map((emp) =>
          sendAnnouncementEmail({
            toEmail: emp.email,
            employeeName: `${emp.firstName} ${emp.lastName}`,
            companyName: company.name,
            title: title.trim(),
            content: content.trim(),
            priority: priority === 'URGENT' ? 'URGENT' : 'NORMAL'
          })
        )
      );
      emailSentCount = results.filter((r) => r.status === 'fulfilled').length;
    }

    const announcement = await Announcement.create({
      companyId: company._id,
      title: title.trim(),
      content: content.trim(),
      priority: priority === 'URGENT' ? 'URGENT' : 'NORMAL',
      sendToAll: Boolean(sendToAll),
      recipientIds: finalRecipientIds,
      readBy: [],
      sendEmail: sendEmail !== false,
      emailSentCount
    });

    await recordAuditLog({
      company,
      reqAuth: req.auth,
      actionType: 'ANNOUNCEMENT_CREATED',
      targetName: title.trim(),
      summary: `"${title.trim()}" başlıklı duyuru ${targetEmployees.length} personele yayınlandı.`
    });

    const populated = await Announcement.findById(announcement._id)
      .populate('recipientIds', 'firstName lastName role')
      .populate('readBy', 'firstName lastName');

    return res.status(201).json({
      message:
        sendEmail !== false
          ? `Duyuru yayınlandı ve ${targetEmployees.length} personele bildirim gönderildi.`
          : `Duyuru ${targetEmployees.length} personelin portalına gönderildi.`,
      announcement: populated
    });
  } catch (err) {
    console.error('[Announcements:Create]', err);
    return res.status(500).json({ message: 'Duyuru oluşturulurken hata oluştu.' });
  }
});

// DELETE /api/announcements/:id — Moderator deletes an announcement
router.delete('/:id', requireAuth, requireModerator, async (req, res) => {
  try {
    const ann = await Announcement.findById(req.params.id);
    if (!ann) {
      return res.status(404).json({ message: 'Duyuru bulunamadı.' });
    }

    const company = await verifyCompanyOwnership(req.auth, ann.companyId);
    if (!company) {
      return res.status(403).json({ message: 'Yetkisiz işlem.' });
    }

    await recordAuditLog({
      company,
      reqAuth: req.auth,
      actionType: 'ANNOUNCEMENT_DELETED',
      targetName: ann.title,
      summary: `"${ann.title}" başlıklı duyuru silindi.`
    });

    await ann.deleteOne();
    return res.json({ message: 'Duyuru silindi.' });
  } catch (err) {
    console.error('[Announcements:Delete]', err);
    return res.status(500).json({ message: 'Duyuru silinirken hata oluştu.' });
  }
});

// GET /api/announcements/my — Employee fetches announcements targeted to them
router.get('/my', requireAuth, requireEmployee, async (req, res) => {
  try {
    const empId = req.auth.id;
    const companyId = req.auth.companyId;

    const list = await Announcement.find({
      companyId,
      $or: [{ sendToAll: true }, { recipientIds: empId }]
    })
      .sort({ createdAt: -1 })
      .limit(25);

    const serialized = list.map((a) => {
      const isRead = (a.readBy || []).some((id) => id.toString() === empId.toString());
      return {
        _id: a._id,
        title: a.title,
        content: a.content,
        priority: a.priority,
        createdAt: a.createdAt,
        isRead
      };
    });

    return res.json({
      announcements: serialized,
      unreadCount: serialized.filter((a) => !a.isRead).length
    });
  } catch (err) {
    console.error('[Announcements:My]', err);
    return res.status(500).json({ message: 'Duyurular alınırken hata oluştu.' });
  }
});

// PATCH /api/announcements/:id/read — Employee marks an announcement as read
router.patch('/:id/read', requireAuth, requireEmployee, async (req, res) => {
  try {
    const empId = req.auth.id;
    await Announcement.findByIdAndUpdate(req.params.id, {
      $addToSet: { readBy: empId }
    });
    return res.json({ message: 'Duyuru okundu olarak işaretlendi.' });
  } catch (err) {
    console.error('[Announcements:Read]', err);
    return res.status(500).json({ message: 'İşlem sırasında hata oluştu.' });
  }
});

module.exports = router;
