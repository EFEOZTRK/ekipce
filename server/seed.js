require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');

const User = require('./models/User');
const Company = require('./models/Company');
const Employee = require('./models/Employee');
const AttendanceLog = require('./models/AttendanceLog');
const Vacation = require('./models/Vacation');

async function seedDemoData() {
  try {
    const mongoUri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/qr_personel_takip';
    await mongoose.connect(mongoUri, { dbName: 'qr_personel_takip' });
    console.log('✅ MongoDB bağlantısı kuruldu.');

    const demoEmail = 'demo@qrpersonel.com';
    let moderator = await User.findOne({ email: demoEmail });

    if (!moderator) {
      const passwordHash = await bcrypt.hash('123456', 10);
      moderator = await User.create({
        name: 'Demo Yönetici',
        email: demoEmail,
        passwordHash,
        isEmailVerified: true,
        unverifiedExpiresAt: null
      });
      console.log('👤 Demo Yönetici oluşturuldu: demo@qrpersonel.com / 123456');
    } else {
      console.log('ℹ️ Demo Yönetici zaten mevcut: demo@qrpersonel.com / 123456');
    }

    let company = await Company.findOne({ moderatorId: moderator._id });
    if (!company) {
      company = await Company.create({
        moderatorId: moderator._id,
        name: 'Nova Teknoloji A.Ş.',
        kioskToken: crypto.randomBytes(12).toString('hex'),
        settings: {
          shiftStartTime: '09:00',
          shiftEndTime: '18:00',
          lateThresholdMinutes: 15,
          qrRotationSeconds: 30,
          scanCooldownSeconds: 60,
          allowOnlineRemoteCheckIn: true,
          workDays: [1, 2, 3, 4, 5]
        }
      });
      console.log(`🏢 Demo Şirket oluşturuldu: ${company.name} (Kiosk: /kiosk/${company.kioskToken})`);

      const empPassHash = await bcrypt.hash('123456', 10);

      // 1. Active On-Time Employee
      const emp1 = await Employee.create({
        companyId: company._id,
        username: 'emre.kaya',
        email: 'emre.kaya@novateknoloji.com',
        passwordHash: empPassHash,
        firstName: 'Emre',
        lastName: 'Kaya',
        role: 'Kıdemli Yazılım Mühendisi',
        employmentType: 'Tam Zamanlı',
        workMode: 'Ofis (Onsite)',
        accountStatus: 'ACTIVE',
        mustChangePassword: false,
        isActive: true
      });

      // 2. Expired 24h Invite Employee (to test the red "Davet Süresi Doldu" badge & resend button)
      await Employee.create({
        companyId: company._id,
        username: 'zeynep.demir',
        email: 'zeynep.demir@novateknoloji.com',
        passwordHash: null,
        firstName: 'Zeynep',
        lastName: 'Demir',
        role: 'Ürün Yöneticisi',
        employmentType: 'Tam Zamanlı',
        workMode: 'Online',
        accountStatus: 'PENDING_INVITE',
        inviteTokenHash: crypto.randomBytes(16).toString('hex'),
        inviteTokenExpires: new Date(Date.now() - 2 * 60 * 60 * 1000), // Expired 2 hours ago
        isActive: true
      });

      // 3. Archived Employee (to test Eski Personeller / Arşiv & generic login rejection)
      await Employee.create({
        companyId: company._id,
        username: 'burak.celik',
        email: 'burak.celik@novateknoloji.com',
        passwordHash: empPassHash,
        firstName: 'Burak',
        lastName: 'Çelik',
        role: 'Sistem Uzmanı',
        employmentType: 'Tam Zamanlı',
        workMode: 'Ofis (Onsite)',
        accountStatus: 'ARCHIVED',
        isActive: false,
        archivedAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
        archiveReason: 'Kendi isteğiyle ayrıldı (Başka şirkete geçti)'
      });

      // Today check-in log for emp1
      const todayIn = new Date();
      todayIn.setHours(8, 55, 0, 0);
      await AttendanceLog.create({
        employeeId: emp1._id,
        companyId: company._id,
        type: 'CHECK_IN',
        timestamp: todayIn,
        status: 'ON_TIME',
        method: 'QR_KIOSK'
      });

      console.log('👥 Demo personeller (Aktif, Davet Süresi Dolmuş ve Arşivlenmiş) eklendi.');
    }

    await mongoose.disconnect();
    console.log('🎉 Seed işlemi tamamlandı!');
  } catch (err) {
    console.error('❌ Seed hatası:', err);
    process.exit(1);
  }
}

seedDemoData();

