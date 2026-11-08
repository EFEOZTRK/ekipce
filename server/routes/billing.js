const express = require('express');
const crypto = require('crypto');
const User = require('../models/User');
const { requireAuth, requireModerator } = require('../middleware/auth');

const router = express.Router();

// GET /api/billing/status — Returns current subscription state & whether BILLING_ENABLED switch is active
router.get('/status', requireAuth, requireModerator, async (req, res) => {
  const billingEnabled = process.env.BILLING_ENABLED === 'true';
  const sub = req.auth.user?.subscription || {
    plan: 'FREE_BETA',
    status: 'FREE_ACTIVE'
  };

  return res.json({
    billingEnabled,
    subscription: sub,
    plans: [
      {
        id: 'FREE_BETA',
        name: 'Ücretsiz Erken Erişim',
        priceMonthlyTRY: 0,
        description: 'Lansman dönemine özel tüm şirket ve personel yönetimi özellikleri ücretsiz.'
      },
      {
        id: 'STANDARD',
        name: 'Standart İşletme Paketi',
        priceMonthlyTRY: 490,
        description: 'Çoklu şirket, sınırsız QR Kiosk, izin ve aylık puantaj yönetimi.'
      }
    ]
  });
});

// POST /api/billing/paytr/create-session — Skeleton for PayTR iFrame integration when BILLING_ENABLED is switched on
router.post('/paytr/create-session', requireAuth, requireModerator, async (req, res) => {
  const billingEnabled = process.env.BILLING_ENABLED === 'true';
  if (!billingEnabled) {
    return res.json({
      billingEnabled: false,
      message: 'Uygulama şu anda Ücretsiz Erken Erişim modundadır; ödeme gerekmemektedir.'
    });
  }

  const merchantOid = `QRPT_${req.auth.id}_${crypto.randomBytes(4).toString('hex')}`;
  await User.findByIdAndUpdate(req.auth.id, {
    'subscription.paytrLastMerchantOid': merchantOid
  });

  // When PayTR credentials (PAYTR_MERCHANT_ID, PAYTR_MERCHANT_KEY, PAYTR_MERCHANT_SALT) are added,
  // request the iFrame token from https://www.paytr.com/odeme/api/get-token here.
  return res.json({
    billingEnabled: true,
    merchantOid,
    paytrConfigured: Boolean(process.env.PAYTR_MERCHANT_ID),
    message: 'PayTR ödeme oturumu hazırlandı.'
  });
});

// POST /api/billing/paytr/callback — PayTR Webhook Notification Skeleton
router.post('/paytr/callback', express.urlencoded({ extended: true }), async (req, res) => {
  try {
    const { merchant_oid, status } = req.body;
    if (!merchant_oid) {
      return res.status(400).send('PAYTR notification failed: missing merchant_oid');
    }

    if (status === 'success') {
      const nextMonth = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
      await User.findOneAndUpdate(
        { 'subscription.paytrLastMerchantOid': merchant_oid },
        {
          'subscription.plan': 'STANDARD',
          'subscription.status': 'ACTIVE',
          'subscription.currentPeriodStart': new Date(),
          'subscription.currentPeriodEnd': nextMonth
        }
      );
    }

    return res.send('OK');
  } catch (err) {
    console.error('[Billing:PayTRCallback]', err);
    return res.status(500).send('ERR');
  }
});

module.exports = router;

