const express = require('express');
const prisma = require('../lib/prisma');
const requireAdmin = require('../middleware/requireAdmin');
const checkout = require('../lib/checkout');
const { liveTrackingReady } = require('../lib/kavenegar');
const { publicCheckout } = require('../lib/checkout-access');
const shipping = require('../lib/destination-shipping');
const shippingPolicy = require('../lib/shipping-policy');
const postpaid = require('../lib/postpaid-shipping');
const { randomUUID } = require('node:crypto');
const owner = require('../lib/checkout-owner');
const router = express.Router();

// Tracking remains available for existing orders when new checkout is paused.
router.use('/tracking', require('./order-tracking'));
router.get('/shipping-policy', handle(async (req,res)=>{
  res.set('Cache-Control','no-store');
  res.json(shippingPolicy.publicView(await shippingPolicy.read(prisma)));
}));
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (publicCheckout()) return next();
  if (process.env.MOTIF_CHECKOUT_PREVIEW !== 'true') return res.sendStatus(404);
  if (process.env.NODE_ENV !== 'test') return requireAdmin(req, res, next);
  next();
});

function handle(action) {
  return async (req, res) => {
    try {
      await action(req, res);
    } catch (error) {
      const status = error.statusCode || 500;
      if (status === 500) console.error('Checkout failed', error.code || 'UNKNOWN');
      res.status(status).json({ ...(error.conditionChanged ? {conditionChanged:true} : {}), error: status === 500 ? 'خطای موقت ثبت سفارش' : error.message });
    }
  };
}

router.use('/logistics', require('./logistics'));
router.use('/card-transfer', require('./card-transfer'));

router.get('/shipping', handle(async (req, res) => {
  if(postpaid.required()){
    const commerceV2 = require('../lib/commerce-v2').enabled();
    const policy = shippingPolicy.publicView(await shippingPolicy.read(prisma));
    return res.json({mode:'merchant-postal',commerceV2,shippingFee:policy.postalFee,ready:true,
      provinces:shipping.provinces,cities:commerceV2?require('../../public/iran-cities.json'):{},
      terms:commerceV2?'هزینه پست برای خرید کمتر از پنج میلیون تومان ۹۵٬۰۰۰ تومان است و از پنج میلیون تومان رایگان است.':postpaid.terms,
      public:publicCheckout(),trackingAvailable:liveTrackingReady(),policy});
  }
  if (shipping.required()) {
    let tariff;
    try { tariff = await shipping.active(prisma); } catch (e) { if (e.statusCode !== 503) throw e; }
    const cities = Object.fromEntries(shipping.provinces.map(p=>[p, tariff ? tariff.rules.filter(x=>x.province===p&&x.city!=='*').map(x=>x.city) : []]));
    return res.json({ mode: 'destination', shippingFee: null, ready: Boolean(tariff), provinces: shipping.provinces, cities,
      public: publicCheckout(), trackingAvailable: liveTrackingReady() });
  }
  const settings = await prisma.shippingSettings.findUnique({ where: { id: checkout.SHIPPING_ID } });
  res.json({ shippingFee: settings?.fee ?? null, public: publicCheckout(), trackingAvailable: liveTrackingReady() });
}));

// Recover only an order whose HttpOnly guest proof is already held by this browser.
// A UUID or a copied request key alone never grants access.
router.get('/orders/current', handle(async (req, res) => {
  if (!require('../lib/commerce-v2').enabled()) return res.sendStatus(404);
  if (req.get('Sec-Fetch-Site') === 'cross-site' ||
      req.get('Origin') && req.get('Origin') !== process.env.MOTIF_ACCOUNT_ORIGIN) return res.sendStatus(403);
  const ids = [...new Set((req.get('Cookie') || '').split(';').map(value =>
    /^__Host-motif_guest_([0-9a-f-]{36})=[a-f0-9]{64}$/.exec(value.trim())?.[1]
  ).filter(id => id && require('../lib/order-tracking').uuid.test(id)))].slice(-16);
  const preferred = typeof req.query.order === 'string' ? req.query.order : null;
  const candidates = ids;
  if (!candidates.length) return res.json(null);
  const orders = await prisma.order.findMany({
    where: {id:{in:candidates},accountPhone:null,status:'PENDING',checkout:{isNot:null}},
    orderBy:{createdAt:'desc'},take:16,
    select:{id:true,publicNumber:true,status:true,totalPrice:true,checkout:{select:{requestKey:true,expiresAt:true}},
      payment:{select:{id:true}},items:{select:{productId:true,variantId:true,quantity:true,unitPrice:true,
        product:{select:{title:true}}}}},
  });
  if (preferred) orders.sort((a,b)=>a.id===preferred ? -1 : b.id===preferred ? 1 : 0);
  for (const order of orders) {
    if (!order.payment && order.checkout.expiresAt <= new Date()) continue;
    if (!await owner.ownsGuestOrder(req,prisma,order.id)) continue;
    return res.json({number:order.id,publicNumber:order.publicNumber,key:order.checkout.requestKey,total:order.totalPrice,
      expiry:order.checkout.expiresAt,status:order.status,commerceV2:true,
      items:order.items.map(({product,...item})=>({...item,title:product.title}))});
  }
  res.json(null);
}));

router.put('/shipping', requireAdmin, handle(async (req, res) => {
  if(postpaid.required())throw checkout.fail(409,'پست پیشتاز رایگان است؛ تعرفه جداگانه ندارد');
  if (shipping.required()) throw checkout.fail(409,'تعرفه ثابت برای ارسال عمومی معتبر نیست؛ تعرفه مقصد را تنظیم کنید');
  const fee = req.body?.shippingFee;
  if (!Number.isInteger(fee) || fee < 0 || fee > checkout.MAX_AMOUNT) {
    throw checkout.fail(400, 'تعرفه ارسال نامعتبر است');
  }
  await prisma.shippingSettings.upsert({
    where: { id: checkout.SHIPPING_ID },
    create: { id: checkout.SHIPPING_ID, fee },
    update: { fee },
  });
  res.json({ shippingFee: fee });
}));

router.get('/shipping/tariff', requireAdmin, handle(async (req, res) => {
  const state = await prisma.shippingTariffState.findUnique({ where: { id: 'default' }, include: { activeTariff: true } });
  res.json({ tariff: state?.activeTariff || null, provinces: shipping.provinces, mode:postpaid.required()?'merchant-postal':'destination' });
}));
router.post('/shipping/tariff', requireAdmin, handle(async (req, res) => {
  if(postpaid.required())throw checkout.fail(409,'پست پیشتاز رایگان است؛ تعرفه جداگانه ندارد');
  res.json(await shipping.publish(prisma, req.body));
}));
router.post('/shipping/quote', handle(async (req, res) => {
  const input = checkout.checkoutInput(req.body, randomUUID());
  const lines = [];
  for (const item of input.items) {
    const v = await prisma.variant.findUnique({ where: { id: item.variantId }, include: { product: true } });
    if (!v?.product.isActive || v.stock < item.quantity) throw checkout.fail(409,'موجودی کالا قابل تأیید نیست');
    lines.push({ ...item, unitPrice: v.product.basePrice + v.priceDelta });
  }
  const q=await (postpaid.required()?postpaid:shipping).quote(prisma,input.customer,lines,input.shippingMethod);
  res.json({tariffId:q.tariffId,shippingFee:q.shippingFee,goodsTotal:q.goodsTotal,totalPrice:q.totalPrice,carrier:q.details.carrier,...(q.shippingChargeMode?{shippingChargeMode:q.shippingChargeMode,terms:q.terms,eta:q.eta,policyRevision:q.policyRevision,freeShipping:q.freeShipping,freeShippingThreshold:q.freeShippingThreshold,remainingForFreeShipping:q.remainingForFreeShipping}:{})});
}));

router.post('/orders', handle(async (req, res) => {
  const input = checkout.checkoutInput(req.body, req.get('Idempotency-Key'));
  const commerce = require('../lib/commerce-v2').enabled();
  if (commerce) owner.sameOrigin(req);
  if (commerce && req.get('X-Customer-CSRF')) {
    const session=await require('../lib/customer-account').requireCustomer(req,prisma);
    input.accountPhone=session.phone;
    input.requestHash=require('node:crypto').createHash('sha256').update(input.requestHash+':'+session.phone).digest('hex');
  }
  await checkout.releaseExpired(prisma);
  const order = await checkout.reserve(prisma, input);
  if (commerce && !input.accountPhone) owner.setGuestOrder(res, order.orderNumber, input.requestKey);
  res.status(201).json(order);
}));

module.exports = router;
