const { Resend } = require('resend');
const nodemailer = require('nodemailer');

/**
 * Formats visible URLs inside email bodies so users see "https://www.ekipçe.com/..."
 * instead of ugly Punycode "https://www.xn--ekipe-1ra.com/...".
 */
function toHumanReadableUrl(url) {
  return String(url || '').replace(/xn--ekipe-1ra\.com/gi, 'ekipçe.com');
}

async function dispatchEmail({ toEmail, subject, html, logContext }) {
  const fromAddress = process.env.EMAIL_FROM || 'QR Personel Takip <onboarding@resend.dev>';

  // 1. Primary: Resend SDK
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

  // 2. Fallback: Nodemailer SMTP if configured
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

  // 3. Development Console Log when no API key is configured yet
  console.log('\n============================================================');
  console.log(`[DEV MODE — RESEND_API_KEY TANIMLI DEĞİL] (${logContext})`);
  console.log(`Alıcı : ${toEmail}`);
  console.log(`Konu  : ${subject}`);
  if (logContext?.actionUrl) {
    console.log(`Bağlantı: ${logContext.actionUrl}`);
  }
  console.log('============================================================\n');

  return { provider: 'dev-console', delivered: false };
}

/**
 * 1. Moderator Email Verification (7-day expiry before MongoDB TTL auto-deletes unverified account)
 */
async function sendModeratorVerificationEmail({ toEmail, name, verificationToken }) {
  const clientUrl = (process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, '');
  const actionUrl = `${clientUrl}/verify-email?token=${encodeURIComponent(verificationToken)}`;
  const subject = 'QR Personel Takip — E-posta Adresinizi Doğrulayın';

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #111827; color: #f9fafb; padding: 32px; border-radius: 12px; max-width: 540px; margin: 0 auto;">
      <div style="border-bottom: 1px solid #374151; padding-bottom: 16px; margin-bottom: 24px;">
        <span style="background-color: #5865F2; color: #ffffff; padding: 4px 10px; border-radius: 6px; font-size: 12px; font-weight: 600;">QR PERSONEL TAKİP</span>
        <h2 style="margin: 12px 0 0; color: #ffffff; font-size: 20px;">Yönetici Hesabınızı Doğrulayın</h2>
      </div>
      <p style="color: #d1d5db; font-size: 15px; line-height: 1.6;">
        Merhaba <strong>${name}</strong>, QR Personel Takip yönetici kaydınız oluşturuldu. Panele giriş yapabilmek için lütfen e-posta adresinizi doğrulayın.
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
 * 2. Self-Service Forgot / Reset Password Email (For both Moderator & Employee)
 */
async function sendPasswordResetEmail({ toEmail, name, resetToken, accountType }) {
  const clientUrl = (process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, '');
  const actionUrl = `${clientUrl}/reset-password?token=${encodeURIComponent(resetToken)}&type=${encodeURIComponent(accountType)}`;
  const subject = 'QR Personel Takip — Şifre Sıfırlama Talebi';

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #111827; color: #f9fafb; padding: 32px; border-radius: 12px; max-width: 540px; margin: 0 auto;">
      <div style="border-bottom: 1px solid #374151; padding-bottom: 16px; margin-bottom: 24px;">
        <span style="background-color: #5865F2; color: #ffffff; padding: 4px 10px; border-radius: 6px; font-size: 12px; font-weight: 600;">QR PERSONEL TAKİP</span>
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
        Bu bağlantı <strong>1 saat</strong> boyunca geçerlidir. Eğer bu talebi siz yapmadıysanız bu e-postayı dikkate almayabilirsiniz.<br/>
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
 * 3. Option B Employee Invite / 24h Activation Link (Zero-Password Exposure)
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
    : `Merhaba <strong>${firstName} ${lastName}</strong>, <strong>${companyName}</strong> tarafından QR Personel Takip sistemine kaydınız oluşturuldu. Güvenliğiniz için şifreniz sistem tarafından oluşturulmamıştır; aşağıdaki bağlantıya tıklayarak kendi şifrenizi belirleyip hesabınızı aktifleştirebilirsiniz.`;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #111827; color: #f9fafb; padding: 32px; border-radius: 12px; max-width: 540px; margin: 0 auto;">
      <div style="border-bottom: 1px solid #374151; padding-bottom: 16px; margin-bottom: 24px;">
        <span style="background-color: #5865F2; color: #ffffff; padding: 4px 10px; border-radius: 6px; font-size: 12px; font-weight: 600;">QR PERSONEL TAKİP</span>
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
        Bu bağlantı güvenliğiniz için <strong>24 saat</strong> boyunca geçerlidir ve yalnızca bir kez kullanılabilir.<br/>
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
 * 4. Company Announcement / Urgent Broadcast Email to Selected Employees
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

module.exports = {
  sendModeratorVerificationEmail,
  sendPasswordResetEmail,
  sendEmployeeInviteEmail,
  sendAnnouncementEmail
};
