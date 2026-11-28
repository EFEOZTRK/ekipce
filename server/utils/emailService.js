const { Resend } = require('resend');
const nodemailer = require('nodemailer');

function toHumanReadableUrl(url) {
  return String(url || '').replace(/xn--ekipe-1ra\.com/gi, 'ekipçe.com');
}

async function dispatchEmail({ toEmail, subject, html, logContext }) {
  const fromAddress = process.env.EMAIL_FROM || 'QR Personel Takip <onboarding@resend.dev>';

  if (process.env.RESEND_API_KEY) {
    const resend = new Resend(process.env.RESEND_API_KEY);
    const { data, error } = await resend.emails.send({
      from: fromAddress,
      to: [toEmail],
      subject,
      html
    });

    if (error) {
      console.error('[EmailService:Resend] Gönderim hatası:', error);
      throw new Error(`E-posta gönderilemedi (Resend): ${error.message}`);
    }
    return { provider: 'resend', id: data?.id, delivered: true };
  }

  if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: Number(process.env.SMTP_PORT) === 465,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS
      }
    });

    const info = await transporter.sendMail({
      from: fromAddress,
      to: toEmail,
      subject,
      html
    });
    return { provider: 'smtp', id: info.messageId, delivered: true };
  }

  console.log('\n============================================================');
  console.log(`[DEV MODE — E-POSTA LOG] (${logContext?.type || 'EMAIL'})`);
  console.log(`Alıcı : ${toEmail}`);
  console.log(`Konu  : ${subject}`);
  if (logContext?.actionUrl) {
    console.log(`Bağlantı: ${logContext.actionUrl}`);
  }
  console.log('============================================================\n');

  return { provider: 'dev-console', delivered: false };
}

/**
 * 1. Moderator Email Verification
 */
async function sendModeratorVerificationEmail({ toEmail, name, verificationToken }) {
  const clientUrl = (process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, '');
  const actionUrl = `${clientUrl}/verify-email?token=${encodeURIComponent(verificationToken)}`;
  const subject = 'ekipçe — E-posta Adresinizi Doğrulayın';

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #111827; color: #f9fafb; padding: 32px; border-radius: 12px; max-width: 540px; margin: 0 auto;">
      <div style="border-bottom: 1px solid #374151; padding-bottom: 16px; margin-bottom: 24px;">
        <span style="background-color: #5865F2; color: #ffffff; padding: 4px 10px; border-radius: 6px; font-size: 12px; font-weight: 600;">EKİPÇE</span>
        <h2 style="margin: 12px 0 0; color: #ffffff; font-size: 20px;">Yönetici Hesabınızı Doğrulayın</h2>
      </div>
      <p style="color: #d1d5db; font-size: 15px; line-height: 1.6;">
        Merhaba <strong>${name}</strong>, ekipçe yönetici kaydınız oluşturuldu. Panele giriş yapabilmek için lütfen e-posta adresinizi doğrulayın.
      </p>
      <div style="text-align: center; margin: 28px 0;">
        <a href="${actionUrl}" style="background-color: #5865F2; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 8px; font-weight: 600; font-size: 15px; display: inline-block;">
          E-posta Adresimi Doğrula
        </a>
      </div>
      <p style="color: #9ca3af; font-size: 12px; line-height: 1.5;">
        <strong>Not:</strong> Doğrulanmayan hesaplar güvenlik nedeniyle <strong>7 gün</strong> sonunda sistemden otomatik olarak silinir.<br/>
        Bağlantı: <a href="${actionUrl}" style="color: #818cf8; word-break: break-all;">${toHumanReadableUrl(actionUrl)}</a>
      </p>
    </div>
  `;

  return dispatchEmail({
    toEmail,
    subject,
    html,
    logContext: { type: 'MODERATOR_VERIFY', actionUrl }
  });
}

/**
 * 2. Self-Service Forgot / Reset Password Email
 */
async function sendPasswordResetEmail({ toEmail, name, resetToken, accountType }) {
  const clientUrl = (process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, '');
  const actionUrl = `${clientUrl}/reset-password?token=${encodeURIComponent(resetToken)}&type=${encodeURIComponent(accountType)}`;
  const subject = 'ekipçe — Şifre Sıfırlama Talebi';

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #111827; color: #f9fafb; padding: 32px; border-radius: 12px; max-width: 540px; margin: 0 auto;">
      <div style="border-bottom: 1px solid #374151; padding-bottom: 16px; margin-bottom: 24px;">
        <span style="background-color: #5865F2; color: #ffffff; padding: 4px 10px; border-radius: 6px; font-size: 12px; font-weight: 600;">EKİPÇE</span>
        <h2 style="margin: 12px 0 0; color: #ffffff; font-size: 20px;">Şifre Sıfırlama</h2>
      </div>
      <p style="color: #d1d5db; font-size: 15px; line-height: 1.6;">
        Merhaba <strong>${name}</strong>, hesabınız için bir şifre sıfırlama talebi aldık. Yeni şifrenizi belirlemek için aşağıdaki butona tıklayın:
      </p>
      <div style="text-align: center; margin: 28px 0;">
        <a href="${actionUrl}" style="background-color: #5865F2; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 8px; font-weight: 600; font-size: 15px; display: inline-block;">
          Yeni Şifremi Belirle
        </a>
      </div>
      <p style="color: #9ca3af; font-size: 12px; line-height: 1.5;">
        Bu bağlantı <strong>1 saat</strong> boyunca geçerlidir.<br/>
        Bağlantı: <a href="${actionUrl}" style="color: #818cf8; word-break: break-all;">${toHumanReadableUrl(actionUrl)}</a>
      </p>
    </div>
  `;

  return dispatchEmail({
    toEmail,
    subject,
    html,
    logContext: { type: `PASSWORD_RESET_${accountType}`, actionUrl }
  });
}

/**
 * 3. Option B Employee Invite / 24h Activation Link
 */
async function sendEmployeeInviteEmail({ toEmail, firstName, lastName, username, companyName, inviteToken, isReset = false }) {
  const clientUrl = (process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, '');
  const actionUrl = `${clientUrl}/set-password?token=${encodeURIComponent(inviteToken)}`;

  const subject = isReset
    ? `${companyName} — Şifre Sıfırlama Bağlantınız`
    : `${companyName} — Personel Hesabınızı Aktifleştirin`;

  const titleText = isReset
    ? 'Şifrenizi Yenileyin'
    : `${companyName} Ekibine Hoş Geldiniz!`;

  const bodyText = isReset
    ? `Merhaba <strong>${firstName} ${lastName}</strong>, <strong>${companyName}</strong> personel hesabınız için yönetici tarafından yeni bir şifre belirleme bağlantısı gönderildi.`
    : `Merhaba <strong>${firstName} ${lastName}</strong>, <strong>${companyName}</strong> tarafından ekipçe sistemine kaydınız oluşturuldu. Aşağıdaki bağlantıya tıklayarak kendi şifrenizi belirleyip telefonunuzun Parmak İzi / FaceID doğrulamasını eşleştirebilirsiniz.`;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #111827; color: #f9fafb; padding: 32px; border-radius: 12px; max-width: 540px; margin: 0 auto;">
      <div style="border-bottom: 1px solid #374151; padding-bottom: 16px; margin-bottom: 24px;">
        <span style="background-color: #5865F2; color: #ffffff; padding: 4px 10px; border-radius: 6px; font-size: 12px; font-weight: 600;">EKİPÇE</span>
        <h2 style="margin: 12px 0 0; color: #ffffff; font-size: 20px;">${titleText}</h2>
      </div>
      <p style="color: #d1d5db; font-size: 15px; line-height: 1.6;">${bodyText}</p>
      <div style="background-color: #1f2937; border: 1px solid #374151; border-radius: 8px; padding: 14px 16px; margin: 20px 0;">
        <div style="font-size: 13px; color: #9ca3af;">Kullanıcı Adınız: <strong style="color: #f9fafb;">${username}</strong></div>
        <div style="font-size: 13px; color: #9ca3af; margin-top: 4px;">E-posta: <strong style="color: #f9fafb;">${toEmail}</strong></div>
      </div>
      <div style="text-align: center; margin: 28px 0;">
        <a href="${actionUrl}" style="background-color: #5865F2; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 8px; font-weight: 600; font-size: 15px; display: inline-block;">
          Hesabımı Aktifleştir ve Şifremi Belirle
        </a>
      </div>
      <p style="color: #9ca3af; font-size: 12px; line-height: 1.5;">
        Bu bağlantı güvenliğiniz için <strong>24 saat</strong> boyunca geçerlidir.<br/>
        Bağlantı: <a href="${actionUrl}" style="color: #818cf8; word-break: break-all;">${toHumanReadableUrl(actionUrl)}</a>
      </p>
    </div>
  `;

  return dispatchEmail({
    toEmail,
    subject,
    html,
    logContext: { type: 'EMPLOYEE_INVITE', actionUrl }
  });
}

/**
 * 4. Company Announcement / Urgent Broadcast Email
 */
async function sendAnnouncementEmail({ toEmail, employeeName, companyName, title, content, priority }) {
  const clientUrl = (process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, '');
  const portalUrl = `${clientUrl}/m`;
  const isUrgent = priority === 'URGENT';
  const badgeColor = isUrgent ? '#ef4444' : '#5865F2';
  const badgeLabel = isUrgent ? 'ACİL / ÖNEMLİ DUYURU' : 'ŞİRKET DUYURUSU';
  const subject = `${isUrgent ? '[ACİL] ' : ''}${companyName} Duyuru: ${title}`;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #111827; color: #f9fafb; padding: 32px; border-radius: 12px; max-width: 540px; margin: 0 auto;">
      <div style="border-bottom: 1px solid #374151; padding-bottom: 16px; margin-bottom: 20px;">
        <span style="background-color: ${badgeColor}; color: #ffffff; padding: 4px 10px; border-radius: 6px; font-size: 11px; font-weight: 700;">${badgeLabel}</span>
        <h2 style="margin: 12px 0 0; color: #ffffff; font-size: 20px;">${title}</h2>
        <div style="font-size: 12px; color: #9ca3af; margin-top: 4px;">${companyName} Yönetimi</div>
      </div>
      <p style="color: #d1d5db; font-size: 14px; margin-bottom: 12px;">Merhaba <strong>${employeeName}</strong>,</p>
      <div style="background-color: #1f2937; border-left: 4px solid ${badgeColor}; border-radius: 8px; padding: 16px; margin: 16px 0; color: #f3f4f6; font-size: 15px; line-height: 1.6; white-space: pre-line;">${content}</div>
      <div style="text-align: center; margin: 24px 0 12px;">
        <a href="${portalUrl}" style="background-color: #5865F2; color: #ffffff; text-decoration: none; padding: 10px 22px; border-radius: 8px; font-weight: 600; font-size: 14px; display: inline-block;">
          Personel Portalında Görüntüle
        </a>
      </div>
    </div>
  `;

  return dispatchEmail({
    toEmail,
    subject,
    html,
    logContext: { type: 'COMPANY_ANNOUNCEMENT', actionUrl: portalUrl }
  });
}

/**
 * 5. Vacation Approval / Rejection Email Notification
 */
async function sendVacationDecisionEmail({ toEmail, employeeName, companyName, vacationType, startDate, endDate, status, moderatorNote }) {
  const clientUrl = (process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, '');
  const portalUrl = `${clientUrl}/m`;
  const isApproved = status === 'APPROVED';
  const isPreApproved = status === 'PRE_APPROVED';
  const badgeColor = isApproved ? '#10b981' : isPreApproved ? '#f59e0b' : '#ef4444';
  const statusText = isApproved
    ? 'ONAYLANDI'
    : isPreApproved
    ? 'ŞUBE MÜDÜRÜ ÖN ONAY VERDİ (ÜST YÖNETİCİ ONAYINDA)'
    : 'REDDEDİLDİ';

  const subject = `${companyName} — İzin Talebiniz ${isApproved ? 'Onaylandı' : isPreApproved ? 'Ön Onaylandı' : 'Reddedildi'}`;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #111827; color: #f9fafb; padding: 28px; border-radius: 12px; max-width: 540px; margin: 0 auto;">
      <span style="background-color: ${badgeColor}; color: #ffffff; padding: 4px 10px; border-radius: 6px; font-size: 11px; font-weight: 700;">İZİN TALEBİ: ${statusText}</span>
      <h2 style="margin: 12px 0 8px; color: #ffffff; font-size: 19px;">Merhaba ${employeeName},</h2>
      <p style="color: #d1d5db; font-size: 14px; line-height: 1.6;">
        <strong>${companyName}</strong> bünyesindeki <strong>${vacationType} İzin</strong> talebinizin (${new Date(startDate).toLocaleDateString('tr-TR')} – ${new Date(endDate).toLocaleDateString('tr-TR')}) durumu güncellendi: <strong>${statusText}</strong>.
      </p>
      ${moderatorNote ? `<div style="background-color: #1f2937; padding: 12px; border-radius: 8px; font-size: 13px; color: #e5e7eb; margin: 14px 0;"><strong>Yönetici Notu:</strong> ${moderatorNote}</div>` : ''}
      <div style="margin-top: 20px;">
        <a href="${portalUrl}" style="background-color: #5865F2; color: #ffffff; text-decoration: none; padding: 10px 20px; border-radius: 8px; font-weight: 600; font-size: 13px; display: inline-block;">Portalda Görüntüle</a>
      </div>
    </div>
  `;

  return dispatchEmail({
    toEmail,
    subject,
    html,
    logContext: { type: 'VACATION_DECISION', actionUrl: portalUrl }
  });
}

/**
 * 6. Shift Schedule Updated / Assigned Email Notification
 */
async function sendShiftUpdateEmail({ toEmail, employeeName, companyName, weekLabel }) {
  const clientUrl = (process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, '');
  const portalUrl = `${clientUrl}/m`;
  const subject = `${companyName} — Haftalık Vardiya Planınız Güncellendi (${weekLabel})`;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #111827; color: #f9fafb; padding: 28px; border-radius: 12px; max-width: 540px; margin: 0 auto;">
      <span style="background-color: #5865F2; color: #ffffff; padding: 4px 10px; border-radius: 6px; font-size: 11px; font-weight: 700;">VARDİYA BİLDİRİMİ</span>
      <h2 style="margin: 12px 0 8px; color: #ffffff; font-size: 19px;">Merhaba ${employeeName},</h2>
      <p style="color: #d1d5db; font-size: 14px; line-height: 1.6;">
        <strong>${companyName}</strong> için <strong>${weekLabel}</strong> haftalık çalışma ve vardiya saatleriniz güncellendi. Güncel vardiya takviminizi personel portalınızdan inceleyebilirsiniz.
      </p>
      <div style="margin-top: 20px;">
        <a href="${portalUrl}" style="background-color: #5865F2; color: #ffffff; text-decoration: none; padding: 10px 20px; border-radius: 8px; font-weight: 600; font-size: 13px; display: inline-block;">Vardiya Takvimimi Gör</a>
      </div>
    </div>
  `;

  return dispatchEmail({
    toEmail,
    subject,
    html,
    logContext: { type: 'SHIFT_UPDATE', actionUrl: portalUrl }
  });
}

/**
 * 7. Every 10-Minute Late Arrival Reminder Email to Employee
 */
async function sendLateReminderEmail({ toEmail, employeeName, companyName, shiftStartTime, lateMinutes }) {
  const clientUrl = (process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, '');
  const portalUrl = `${clientUrl}/m`;
  const subject = `[HATIRLATMA] ${companyName} — Mesai Girişiniz ${lateMinutes} Dakika Gecikti`;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #111827; color: #f9fafb; padding: 28px; border-radius: 12px; max-width: 540px; margin: 0 auto;">
      <span style="background-color: #ef4444; color: #ffffff; padding: 4px 10px; border-radius: 6px; font-size: 11px; font-weight: 700;">GEÇ KALMA UYARISI (${lateMinutes} DK)</span>
      <h2 style="margin: 12px 0 8px; color: #ffffff; font-size: 19px;">Merhaba ${employeeName},</h2>
      <p style="color: #d1d5db; font-size: 14px; line-height: 1.6;">
        Bugünkü vardiyanız saat <strong>${shiftStartTime}</strong> itibarıyla başlamıştır ancak henüz Kiosk QR giriş kaydınız görünmemektedir (<strong>${lateMinutes} dakika gecikme</strong>). İş yerine ulaştığınızda lütfen Kiosk QR kodunu okutarak giriş yapın.
      </p>
      <p style="color: #9ca3af; font-size: 12px;">Not: Geç kalınan süre kadar çıkış saatinde telafi çalışması yapılması gerekmektedir.</p>
    </div>
  `;

  return dispatchEmail({
    toEmail,
    subject,
    html,
    logContext: { type: 'LATE_REMINDER_10MIN', actionUrl: portalUrl }
  });
}

/**
 * 8. Daily All-Branches Attendance Summary Report Email to Business Owner
 */
async function sendDailyOwnerReportEmail({ toEmail, ownerName, dateLabel, branchesSummary }) {
  const subject = `ekipçe — Günlük Tüm Şubeler Personel Devam Raporu (${dateLabel})`;

  const branchCardsHtml = branchesSummary
    .map(
      (b) => `
      <div style="background-color: #1f2937; border: 1px solid #374151; border-radius: 10px; padding: 16px; margin-bottom: 14px;">
        <h3 style="margin: 0 0 10px; color: #ffffff; font-size: 16px;">${b.companyName}</h3>
        <div style="font-size: 13px; color: #d1d5db; line-height: 1.7;">
          <div>• Toplam Aktif Personel: <strong>${b.totalStaff}</strong></div>
          <div>• Bugün Giriş Yapan: <strong style="color: #34d399;">${b.presentCount}</strong> (Geç Kalan: <strong style="color: #f87171;">${b.lateCount}</strong>)</div>
          <div>• İzinli / Vardiya Tatili: <strong style="color: #818cf8;">${b.onLeaveCount}</strong></div>
          <div>• Gelmeyen (Devamsız): <strong style="color: #fbbf24;">${b.absentCount}</strong></div>
          <div>• Çıkış Kaydı Eksik (Unutulan): <strong style="color: #f59e0b;">${b.missingCheckOutCount}</strong></div>
        </div>
      </div>
    `
    )
    .join('');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #111827; color: #f9fafb; padding: 28px; border-radius: 12px; max-width: 580px; margin: 0 auto;">
      <span style="background-color: #5865F2; color: #ffffff; padding: 4px 10px; border-radius: 6px; font-size: 11px; font-weight: 700;">GÜNLÜK DEVAM RAPORU</span>
      <h2 style="margin: 12px 0 4px; color: #ffffff; font-size: 20px;">Merhaba ${ownerName},</h2>
      <p style="color: #9ca3af; font-size: 13px; margin-bottom: 20px;">${dateLabel} tarihli şubelerinizin günlük personel yoklama özeti aşağıdadır:</p>
      ${branchCardsHtml}
    </div>
  `;

  return dispatchEmail({
    toEmail,
    subject,
    html,
    logContext: { type: 'DAILY_OWNER_REPORT' }
  });
}

module.exports = {
  sendModeratorVerificationEmail,
  sendPasswordResetEmail,
  sendEmployeeInviteEmail,
  sendAnnouncementEmail,
  sendVacationDecisionEmail,
  sendShiftUpdateEmail,
  sendLateReminderEmail,
  sendDailyOwnerReportEmail
};
