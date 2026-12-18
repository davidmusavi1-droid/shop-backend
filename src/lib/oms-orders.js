const { fail } = require('./checkout');
const { uuid } = require('./order-tracking');
const { evidence, hasPaymentEvidence } = require('./zibal-retry-policy');

const stages = ['PENDING', 'PAID', 'PROCESSING', 'READY', 'SHIPPED', 'DELIVERED', 'CANCELED'];
const activePaid = ['PAID', 'PROCESSING', 'SHIPPED', 'DELIVERED'];
const delivery = { fullName: true, phone: true, province: true, city: true, address: true,
  postalCode: true, expiresAt: true, shippingFee: true };
const attempt = { sequence: true, trackId: true, issuedAt: true, state: true,
  events: { where: { operation: { in: ['inquiry', 'inquiry_ERROR', 'SECOND_PAYMENT_EVIDENCE', 'verify', 'verify_ERROR'] } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { operation: true, response: true, createdAt: true } } };
const paymentFields = {
  torobPay: {select:{state:true,transactionId:true,checkedAt:true,reason:true,adjustment:true}},
  amount: true, isSuccessful: true, refId: true, createdAt: true,
  cardTransfer: { select: { reviewedAt: true, rejected: true, bankTrackingCode: true, receiptDigest: true } },
  zibalAttempt: { select: { state: true, trackId: true } },
  zibalAttempts: { orderBy: { sequence: 'asc' }, select: attempt },
};
const summary = {
  id: true, publicNumber: true, refundConfirmation: {select:{amount:true,confirmedAt:true}}, createdAt: true, status: true, totalPrice: true, readyAt: true,
  checkout: { select: { fullName: true, phone: true } },
  customer: { select: { fullName: true, phone: true } },
  payment: { select: paymentFields },
};
const detail = { ...summary, checkout: { select: delivery }, shipmentTrackingCode: true,
  invoice: {select: {orderId: true}},
  dispatchMethod: true, carrier: true, shippingSnapshot: { select: { fee: true, details: true } },
  items: { select: { id:true, variantId:true, quantity: true, unitPrice: true,
    product: { select: { id: true, title: true, productCode: true, images: true } },
    variant: { select: { id: true, sku: true, size: true, color: true, itemImages: true } } } },
  events: { orderBy: { id: 'asc' } },
};

function stage(row) {
  return row.status === 'PROCESSING' && row.readyAt ? 'READY' : row.status;
}

function latestInquiryOrAlert(events) {
  return events.find(e => !['verify', 'verify_ERROR'].includes(e.operation));
}

function paymentView(row) {
  const p = row.payment;
  const paidOrder = activePaid.includes(row.status);
  if (!p) return { state: paidOrder ? 'REVIEW' : 'NONE', method: null };
  if (p.torobPay) {
    const t=p.torobPay;
    const state=p.amount!==row.totalPrice ? 'REVIEW' :
      t.state==='PAID' && p.isSuccessful && paidOrder ? 'PAID' :
      t.state==='CLOSED' ? 'CLOSED_UNPAID' : t.state==='REFUNDED' ? 'REFUNDED' :
      ['PENDING','ISSUING'].includes(t.state) ? 'PENDING' : 'REVIEW';
    return {state,method:'TOROBPAY',amount:p.amount,successful:p.isSuccessful,torobPay:t};
  }
  const card = p.cardTransfer;
  const attempts = p.zibalAttempts;
  const online = Boolean(p.zibalAttempt || attempts.length);
  let review = p.amount !== row.totalPrice || paidOrder !== p.isSuccessful ||
    Boolean(card && online) || Boolean(!p.isSuccessful && p.refId);
  for (const a of attempts) {
    const last = latestInquiryOrAlert(a.events);
    if (a.events.some(e => e.operation === 'SECOND_PAYMENT_EVIDENCE' || !p.isSuccessful &&
        (hasPaymentEvidence(e.response) || e.operation === 'inquiry' && e.response?.result === 100 && e.response.amount !== p.amount * 10 || e.operation === 'verify' && [100, 201].includes(e.response?.result)))) review = true;
    if (!p.isSuccessful && a.state === 'PAID') review = true;
    if (row.status === 'CANCELED' && (a.state !== 'UNPAID' || !a.trackId || !a.issuedAt ||
        a.events[0]?.operation !== 'inquiry' ||
        evidence(last?.response, p.amount * 10, a.issuedAt, last?.createdAt) !== 'UNPAID')) review = true;
    const reply = last?.response;
    if (last?.operation === 'SECOND_PAYMENT_EVIDENCE' ||
        (last?.operation === 'inquiry' && reply?.result === 100 && reply.amount !== p.amount * 10) ||
        (!p.isSuccessful && (['UNKNOWN', 'REVIEW'].includes(a.state) ||
          last?.operation === 'inquiry_ERROR' || last?.operation === 'inquiry' &&
          !['UNPAID', 'OPEN'].includes(evidence(reply, p.amount * 10, a.issuedAt, last.createdAt))))) review = true;
  }
  // The legacy row can mirror an expired retry track while still marked OPEN.
  const legacy = p.zibalAttempt;
  if (row.status === 'CANCELED' && !card && (
      attempts.length === 0 && legacy?.state !== 'EXPIRED' ||
      legacy && legacy.state !== 'EXPIRED' &&
      !(legacy.state === 'OPEN' && legacy.trackId && attempts.some(a => a.trackId === legacy.trackId))
  )) review = true;
  if (!p.isSuccessful && ['PAID', 'REVIEW', 'VERIFYING'].includes(p.zibalAttempt?.state)) review = true;
  if (card && (card.reviewedAt ? p.isSuccessful === card.rejected : p.isSuccessful)) review = true;
  let state = 'PENDING';
  if (review) state = 'REVIEW';
  else if (p.isSuccessful && row.refundConfirmation) state = 'REFUNDED';
  else if (p.isSuccessful) state = 'PAID';
  else if (card) state = card.rejected ? 'REJECTED' : 'AWAITING_REVIEW';
  else if (row.status === 'CANCELED') state = 'CLOSED_UNPAID';
  return { state, method: card ? 'CARD_TRANSFER' : online ? 'ZIBAL' : null, amount: p.amount,
    successful: p.isSuccessful, reference: p.refId, createdAt: p.createdAt };
}

function orderView(row, full = false) {
  const payment = paymentView(row);
  const base = { id: row.id, publicNumber: row.publicNumber, stage: stage(row), createdAt: row.createdAt, totalPrice: row.totalPrice,
    customer: row.checkout?.fullName || row.customer.fullName, payment };
  if (!full) return base;
  const p = row.payment;
  const card = p?.cardTransfer;
  if (card) payment.card = { reviewedAt: card.reviewedAt, rejected: card.rejected,
    bankTrackingCode: card.bankTrackingCode, hasReceipt: Boolean(card.receiptDigest || !card.bankTrackingCode) };
  if (p) {
    payment.legacyAttempt = p.zibalAttempt;
    payment.attempts = p.zibalAttempts.map(({ events, ...a }) => ({ ...a, latestInquiryOrAlert: latestInquiryOrAlert(events) || null }));
  }
  const timestamp = status => row.events.find(e => e.kind === 'STATUS' && e.current === status)?.createdAt || null;
  return { ...base, invoiceAvailable: Boolean(row.invoice), recipient: row.checkout || row.customer, items: row.items, history: row.events,
    shipping: { checkoutFee: row.shippingSnapshot?.fee ?? row.checkout?.shippingFee ?? null,
      chargeMode: row.shippingSnapshot?.details?.shippingChargeMode ?? null, terms: row.shippingSnapshot?.details?.terms ?? '',
      checkoutMethod: row.shippingSnapshot?.details?.method ?? null, dispatchMethod: row.dispatchMethod,
      carrier: row.carrier, trackingCode: row.shipmentTrackingCode, readyAt: row.readyAt,
      shippedAt: timestamp('SHIPPED'), deliveredAt: timestamp('DELIVERED') } };
}

function validateId(id) {
  if (typeof id !== 'string' || !uuid.test(id)) throw fail(400, 'شناسه سفارش نامعتبر است');
}

async function list(db, query) {
  const { q, stage: filter, after, paid } = query;
  if (Object.keys(query).some(k => !['q','stage','after','paid'].includes(k)) ||
      (filter !== undefined && !stages.includes(filter)) ||
      (q !== undefined && (typeof q !== 'string' || q.length > 100)) ||
      (paid !== undefined && !['true','false'].includes(paid))) throw fail(400, 'فیلتر نامعتبر است');
  if (after !== undefined) validateId(after);
  const where = {};
  if (filter) where.status = filter === 'READY' ? 'PROCESSING' : filter;
  if (filter === 'READY') where.readyAt = { not: null };
  if (filter === 'PROCESSING') where.readyAt = null;
  if (paid === 'true') where.payment = { isSuccessful: true };
  if (paid === 'false') where.AND = [{ OR: [{ payment: null }, { payment: { isSuccessful: false } }] }];
  if (q?.trim()) {
    const match = { contains: q.trim(), mode: 'insensitive' };
    where.OR = [{ id: match }, { publicNumber: match }, { checkout: { fullName: match } }, { checkout: { phone: match } },
      { checkout: null, customer: { fullName: match } }, { checkout: null, customer: { phone: match } },
      { items: { some: { product: { productCode: match } } } }];
  }
  const rows = await db.order.findMany({ where, select: summary, take: 31,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...(after && { cursor: { id: after }, skip: 1 }) });
  return { orders: rows.slice(0, 30).map(row => orderView(row)), next: rows.length > 30 ? rows[29].id : null };
}

async function get(db, id) {
  validateId(id);
  const row = await db.order.findUnique({ where: { id }, select: detail });
  if (!row) throw fail(404, 'سفارش پیدا نشد');
  return orderView(row, true);
}

const previous = { PROCESSING: 'PAID', READY: 'PROCESSING', SHIPPED: 'READY', DELIVERED: 'SHIPPED' };
function command(input) {
  const target = input?.stage;
  if (typeof target !== 'string' || !Object.hasOwn(previous, target)) throw fail(400, 'مرحله نامعتبر است');
  const keys = target === 'SHIPPED' ? ['stage', 'method', 'carrier', 'trackingCode'] : ['stage'];
  if (Object.keys(input).some(k => !keys.includes(k))) throw fail(400, 'فیلد نامعتبر است');
  if (target !== 'SHIPPED') return { target };
  const { method, carrier, trackingCode } = input;
  const code = method === 'COORDINATED_COURIER' && !trackingCode?.trim() ? 'تحویل به پیک با هماهنگی' : trackingCode;
  if (!['POST_PISHTAZ', 'COORDINATED_COURIER'].includes(method) ||
      typeof carrier !== 'string' || !/^[\p{L}\p{N} .‌-]{1,80}$/u.test(carrier) || !carrier.trim() ||
      typeof code !== 'string' || !/^[\p{L}\d ‌-]{4,80}$/u.test(code) ||
      code.trim().length < 4) throw fail(400, 'اطلاعات مرسوله نامعتبر است');
  return { target, shipment: { dispatchMethod: method, carrier: carrier.trim(), shipmentTrackingCode: code.trim() } };
}

async function advance(db, id, input, legacyDispatch = false) {
  validateId(id);
  const { target, shipment } = legacyDispatch ? { target: 'SHIPPED' } : command(input);
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${id} FOR UPDATE`;
    const row = await tx.order.findUnique({ where: { id }, select: { ...summary, carrier: true,
      dispatchMethod: true, shipmentTrackingCode: true, shippingSnapshot: { select: { details: true } } } });
    if (!row) throw fail(404, 'سفارش پیدا نشد');
    if (paymentView(row).state !== 'PAID') throw fail(409, 'پرداخت نیازمند بررسی است');
    if (stage(row) === target) {
      if (shipment && Object.entries(shipment).some(([k,v]) => row[k] !== v)) throw fail(409, 'مشخصات مرسوله متفاوت است');
      return { stage: target };
    }
    if (stage(row) !== previous[target] && !(legacyDispatch && stage(row) === 'PROCESSING')) throw fail(409, 'ترتیب مراحل سفارش معتبر نیست');
    const agreed = row.shippingSnapshot?.details?.method;
    if (shipment && agreed && shipment.dispatchMethod !== agreed) throw fail(409, 'روش ارسال با سفارش متفاوت است');
    await tx.$queryRaw`SELECT set_config('motif.oms_actor', 'ADMIN', true)`;
    const data = target === 'READY' ? { readyAt: new Date() } : { status: target, ...shipment };
    await tx.order.update({ where: { id }, data, select: { id: true } });
    return { stage: target };
  });
}

module.exports = { list, get, advance };
