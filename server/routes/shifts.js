const express = require('express');
const ShiftAssignment = require('../models/ShiftAssignment');
const Employee = require('../models/Employee');
const { requireAuth, requireModerator, verifyCompanyOwnership } = require('../middleware/auth');

const router = express.Router();

// GET /api/shifts?companyId=...&employeeId=...&startDate=YYYY-MM-DD&endDate=YYYY-MM-DD
router.get('/', requireAuth, requireModerator, async (req, res) => {
  try {
    const { companyId, employeeId, startDate, endDate } = req.query;
    const company = await verifyCompanyOwnership(req.auth.id, companyId);
    if (!company) {
      return res.status(404).json({ message: 'Şirket bulunamadı.' });
    }

    const filter = { companyId: company._id };
    if (employeeId) filter.employeeId = employeeId;
    if (startDate && endDate) {
      filter.dateKey = { $gte: String(startDate), $lte: String(endDate) };
    }

    const shifts = await ShiftAssignment.find(filter).sort({ dateKey: 1 });
    return res.json({ shifts });
  } catch (err) {
    console.error('[Shifts:List]', err);
    return res.status(500).json({ message: 'Vardiya planı alınırken hata oluştu.' });
  }
});

// POST /api/shifts/bulk — Assign or update multiple shift days for an employee
router.post('/bulk', requireAuth, requireModerator, async (req, res) => {
  try {
    const { companyId, employeeId, entries } = req.body;
    // entries: [{ dateKey: 'YYYY-MM-DD', isOffDay: false, startTime: '09:00', endTime: '17:00', label: 'Sabah' }]
    const company = await verifyCompanyOwnership(req.auth.id, companyId);
    if (!company) {
      return res.status(404).json({ message: 'Şirket bulunamadı.' });
    }

    const employee = await Employee.findOne({ _id: employeeId, companyId: company._id });
    if (!employee) {
      return res.status(404).json({ message: 'Personel bulunamadı.' });
    }

    if (!Array.isArray(entries) || !entries.length) {
      return res.status(400).json({ message: 'Güncellenecek vardiya günleri bulunamadı.' });
    }

    const ops = entries.map((item) => ({
      updateOne: {
        filter: { employeeId: employee._id, dateKey: item.dateKey },
        update: {
          $set: {
            companyId: company._id,
            employeeId: employee._id,
            dateKey: item.dateKey,
            isOffDay: Boolean(item.isOffDay),
            startTime: item.startTime || '09:00',
            endTime: item.endTime || '18:00',
            label: item.label || (item.isOffDay ? 'İzin / OFF' : 'Vardiya'),
            updatedAt: new Date()
          }
        },
        upsert: true
      }
    }));

    await ShiftAssignment.bulkWrite(ops);

    // Ensure the employee's scheduleType is persisted as DYNAMIC in MongoDB
    if (employee.scheduleType !== 'DYNAMIC') {
      employee.scheduleType = 'DYNAMIC';
      await employee.save();
    }

    const dateKeys = entries.map((e) => e.dateKey);
    const updatedShifts = await ShiftAssignment.find({
      employeeId: employee._id,
      dateKey: { $in: dateKeys }
    });

    return res.json({
      message: 'Vardiya çizelgesi kaydedildi.',
      shifts: updatedShifts
    });
  } catch (err) {
    console.error('[Shifts:Bulk]', err);
    return res.status(500).json({ message: 'Vardiya kaydedilirken hata oluştu.' });
  }
});

// POST /api/shifts/copy-week — Copy previous 7 days of shifts into target week start (YYYY-MM-DD)
router.post('/copy-week', requireAuth, requireModerator, async (req, res) => {
  try {
    const { companyId, employeeId, targetMondayKey } = req.body;
    const company = await verifyCompanyOwnership(req.auth.id, companyId);
    if (!company) {
      return res.status(404).json({ message: 'Şirket bulunamadı.' });
    }

    const employee = await Employee.findOne({ _id: employeeId, companyId: company._id });
    if (!employee) {
      return res.status(404).json({ message: 'Personel bulunamadı.' });
    }

    const targetStart = new Date(`${targetMondayKey}T00:00:00`);
    const prevWeekKeys = [];
    const targetWeekKeys = [];

    for (let i = 0; i < 7; i++) {
      const prevD = new Date(targetStart);
      prevD.setDate(prevD.getDate() - 7 + i);
      prevWeekKeys.push(prevD.toISOString().slice(0, 10));

      const targD = new Date(targetStart);
      targD.setDate(targD.getDate() + i);
      targetWeekKeys.push(targD.toISOString().slice(0, 10));
    }

    const prevShifts = await ShiftAssignment.find({
      employeeId: employee._id,
      dateKey: { $in: prevWeekKeys }
    });

    if (!prevShifts.length) {
      return res.status(400).json({
        message: 'Geçen haftaya ait kopyalanacak vardiya kaydı bulunamadı.'
      });
    }

    const prevMap = new Map(prevShifts.map((s) => [s.dateKey, s]));
    const ops = [];

    for (let i = 0; i < 7; i++) {
      const source = prevMap.get(prevWeekKeys[i]);
      if (source) {
        ops.push({
          updateOne: {
            filter: { employeeId: employee._id, dateKey: targetWeekKeys[i] },
            update: {
              $set: {
                companyId: company._id,
                employeeId: employee._id,
                dateKey: targetWeekKeys[i],
                isOffDay: source.isOffDay,
                startTime: source.startTime,
                endTime: source.endTime,
                label: source.label,
                updatedAt: new Date()
              }
            },
            upsert: true
          }
        });
      }
    }

    if (ops.length) {
      await ShiftAssignment.bulkWrite(ops);
    }

    if (employee.scheduleType !== 'DYNAMIC') {
      employee.scheduleType = 'DYNAMIC';
      await employee.save();
    }

    const newWeekShifts = await ShiftAssignment.find({
      employeeId: employee._id,
      dateKey: { $in: targetWeekKeys }
    });

    return res.json({
      message: 'Geçen haftanın vardiyaları bu haftaya kopyalandı.',
      shifts: newWeekShifts
    });
  } catch (err) {
    console.error('[Shifts:CopyWeek]', err);
    return res.status(500).json({ message: 'Geçen hafta kopyalanırken hata oluştu.' });
  }
});

module.exports = router;

