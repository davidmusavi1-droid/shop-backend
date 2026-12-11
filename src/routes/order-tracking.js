const express = require('express');
const prisma = require('../lib/prisma');
const { createMockProvider, createTracking, uuid } = require('../lib/order-tracking');

const { referenceWhere } = require('../lib/order-reference');
const router = express.Router();
const { liveTrackingReady, createKavenegarProvider } = require('../lib/kavenegar');
const mockReady = () => process.env.NODE_ENV === 'test' &&
  process.env.MOTIF_TRACKING_PROVIDER === 'mock' &&
  process.env.MOTIF_TRACKING_OTP_SECRET?.length >= 32 &&
  /^09\d{9}$/.test(process.env.MOTIF_TRACKING_MOCK_PHONE || '');
const localCapture = () => mockReady() && process.env.MOTIF_ACCOUNT_PROVIDER === 'local-file' &&
  process.env.ADMIN_ORIGIN === 'https://127.0.0.1:4188';
const captureCode = ({token}) => require('node:fs').writeFileSync(
  require('node:path').resolve(__dirname, '../../.tabler-local/TRACKING-OTP.txt'), token, {mode:0o600},
);
router.get('/availability', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ available: localCapture() || liveTrackingReady() });
});
function handle(action) {
  return async (req, res) => {
    try { await action(req, res); }
    catch {
      res.status(503).json({ error: 'پیگیری سفارش فعلاً در دسترس نیست' });
    }
  };
}

router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  const secret = process.env.MOTIF_TRACKING_OTP_SECRET;
  const testPhone = process.env.MOTIF_TRACKING_MOCK_PHONE;
  const mock = mockReady();
  const provider = mock ? createMockProvider(localCapture() ? captureCode : undefined) : createKavenegarProvider();
  if (!provider) return res.sendStatus(404);
  res.locals.testPhone = mock ? testPhone : null;
  res.locals.tracking = createTracking({ prisma, provider, secret });
  next();
});

router.post('/challenge', handle(async (req, res) => {
  const { orderNumber, phone } = req.body || {};
  if (typeof orderNumber !== 'string' || !referenceWhere(orderNumber) ||
      typeof phone !== 'string' || !/^09\d{9}$/.test(phone)) {
    return res.status(400).json({ error: 'شماره سفارش یا موبایل نامعتبر است' });
  }
  const { randomUUID } = require('node:crypto');
  const reply = (!res.locals.testPhone || phone === res.locals.testPhone)
    ? await res.locals.tracking.issue(orderNumber.toLowerCase(), phone)
    : { challengeId: randomUUID() };
  res.status(202).json(reply);
}));

router.post('/verify', handle(async (req, res) => {
  const { challengeId, code } = req.body || {};
  if (typeof challengeId !== 'string' || !uuid.test(challengeId) || typeof code !== 'string' || !/^\d{6}$/.test(code)) {
    return res.status(400).json({ error: 'کد نامعتبر یا منقضی است' });
  }
  const result = await res.locals.tracking.verify(challengeId, code);
  if (!result) return res.status(400).json({ error: 'کد نامعتبر یا منقضی است' });
  if (require('../lib/commerce-v2').enabled() &&
      req.get('Origin') === (process.env.MOTIF_ACCOUNT_ORIGIN || 'https://motifdress.com')) {
    const order = await prisma.order.findFirst({
      where: { id: result.orderNumber, accountPhone: null, invoice: { isNot: null } },
      select: { id: true },
    });
    if (order) {
      require('../lib/checkout-owner').setTrackedInvoice(res, order.id, process.env.MOTIF_TRACKING_OTP_SECRET);
      result.invoiceAvailable = true;
    }
  }
  res.json(result);
}));

module.exports = router;
