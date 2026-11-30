const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const express = require('express');
const db = require('../src/lib/prisma');
const admin = require('../src/middleware/requireAdmin');

module.exports = async function testOms(orderId, variantId, snapshot) {
  assert.equal(process.env.DATABASE_URL, 'postgresql://motif_retry:retry_fixture_only@127.0.0.1:5432/motif_retry');
  process.env.ADMIN_TOKEN = randomUUID();
  process.env.ADMIN_ORIGIN = 'http://127.0.0.1';
  const app = express();
  app.use(express.json());
  app.use('/session', require('../src/routes/admin-session')(admin.sessions));
  app.use('/orders', admin, require('../src/routes/oms-orders'));
  const server = await new Promise(resolve => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  const headers = { Origin: process.env.ADMIN_ORIGIN, 'Content-Type': 'application/json' };
  const item = '/orders/' + orderId;
  const patch = body => fetch(base + item + '/stage', { method: 'PATCH', headers, body: JSON.stringify(body) });
  const get = async path => {
    const response = await fetch(base + path, { headers });
    assert.equal(response.status, 200);
    return response.json();
  };
  try {
    assert.equal((await fetch(base + item)).status, 401);
    const login = await fetch(base + '/session/login', { method: 'POST', headers, body: JSON.stringify({ password: process.env.ADMIN_TOKEN }) });
    assert.equal(login.status, 200);
    headers.Cookie = login.headers.get('set-cookie').split(';')[0];
    assert.equal((await patch({ stage: 'PROCESSING' })).status, 403);
    headers['X-Admin-CSRF'] = (await login.json()).csrf;
    assert.equal((await patch({ stage: 'PROCESSING' })).status, 409);
    const { totalPrice } = await get(item);
    const payment = await db.payment.create({ data: { orderId, amount: totalPrice + 1, isSuccessful: true,
      cardTransfer: { create: { reviewedAt: new Date(), bankTrackingCode: String(Date.now()) } } } });
    await db.order.update({ where: { id: orderId }, data: { status: 'PAID' } });
    assert.equal((await get(item)).payment.state, 'REVIEW');
    assert.equal((await patch({ stage: 'PROCESSING' })).status, 409);
    await db.payment.update({ where: { id: payment.id }, data: { amount: totalPrice } });
    assert.equal((await patch({ stage: 'CANCELED' })).status, 400);
    assert.equal((await patch({ stage: 'READY' })).status, 409);
    assert.equal((await patch({ stage: 'PROCESSING' })).status, 200);
    const pair = await Promise.all([patch({ stage: 'READY' }), patch({ stage: 'READY' })]);
    assert.deepEqual(pair.map(r => r.status), [200, 200]);
    const list = await get('/orders?stage=READY&paid=true&q=' + orderId.slice(-8));
    assert.equal(list.orders[0].id, orderId);
    const ship = { stage: 'SHIPPED', method: 'POST_PISHTAZ', trackingCode: '123456', carrier: 'Fixture Post' };
    assert.equal((await patch({ ...ship, method: 'COORDINATED_COURIER' })).status, 409);
    const competing = await Promise.all([patch(ship), patch({ ...ship, trackingCode: '654321' })]);
    assert.deepEqual(competing.map(r => r.status).sort(), [200, 409]);
    const shipped = await get(item);
    assert.equal((await patch({ ...ship, trackingCode: shipped.shipping.trackingCode })).status, 200);
    assert.equal((await patch({ stage: 'DELIVERED' })).status, 200);
    const row = await get(item);
    assert.deepEqual(row.history.map(e => e.current), ['PENDING','PAID','PROCESSING','READY','SHIPPED','DELIVERED']);
    assert.ok(row.history.slice(2).every(e => e.actor === 'ADMIN'));
    assert.equal(row.payment.state, 'PAID');
    assert.equal(row.payment.method, 'CARD_TRANSFER');
    assert.equal(row.items[0].variant.id, variantId);
    assert.ok(row.shipping.shippedAt && row.shipping.deliveredAt);
    assert.equal(row.shipping.checkoutFee, snapshot.fee);
    assert.equal((await db.variant.findUniqueOrThrow({ where: { id: variantId } })).stock, 0);
    assert.deepEqual(await db.orderShippingSnapshot.findUniqueOrThrow({ where: { orderId } }), snapshot);
    const customer = await db.order.findUniqueOrThrow({ where: { id: orderId }, select: { customerId: true } });
    const online = await db.order.create({ data: { ...customer, totalPrice,
      payment: { create: { amount: totalPrice, zibalAttempt: { create: { state: 'OPEN', trackId: '7000123456' } },
        zibalAttempts: { create: { sequence: 1, state: 'UNKNOWN', events: { create: { operation: 'inquiry_ERROR', response: {} } } } } } } } });
    const uncertain = await get('/orders/' + online.id);
    assert.equal(uncertain.payment.state, 'REVIEW');
    assert.equal(uncertain.payment.method, 'ZIBAL');
    assert.equal(uncertain.payment.attempts.length, 1);
    assert.equal(uncertain.payment.legacyAttempt.trackId, '7000123456');
    assert.equal((await get('/orders?stage=PENDING&paid=false&q=' + online.id)).orders[0].id, online.id);
    const issuedAt = new Date(Date.now() - 3600000);
    const unpaid = status => ({ operation: 'inquiry', response: { result: 100, status,
      amount: totalPrice * 10, paidAt: null, verifiedAt: null } });
    const expired = await db.order.create({ data: { ...customer, totalPrice, status: 'CANCELED',
      zibalRetryGate: { create: { blocked: true } },
      payment: { create: { amount: totalPrice, zibalAttempt: { create: { state: 'OPEN', trackId: '7000223456' } },
        zibalAttempts: { create: [11, -1].map((status, i) => ({
          sequence: i + 1, trackId: String(7000223456 + i), issuedAt, state: 'UNPAID',
          events: { create: unpaid(status) },
        })) } } } }, include: { payment: { include: { zibalAttempts: true } } } });
    const readState = async () => (await get('/orders/' + expired.id)).payment.state;
    assert.equal(await readState(), 'CLOSED_UNPAID');
    assert.equal((await get('/orders?q=' + expired.id)).orders[0].payment.state, 'CLOSED_UNPAID');
    const attemptId = expired.payment.zibalAttempts[0].id;
    await db.zibalPaymentAttempt.update({ where: { id: attemptId }, data: { state: 'OPEN' } });
    assert.equal(await readState(), 'REVIEW');
    await db.zibalPaymentAttempt.update({ where: { id: attemptId }, data: { state: 'UNPAID' } });
    await db.zibalAttemptEvent.create({ data: { attemptId, operation: 'verify', response: { result: 201 }, createdAt: issuedAt } });
    assert.equal(await readState(), 'REVIEW');
    console.log('PASS OMS closed unpaid, unresolved attempt, historical verify evidence and paid projection');
    console.log('PASS OMS HTTP auth, CSRF, payment mismatch, guarded transitions, concurrent dispatch, audit and frozen stock/fee');
  } finally {
    await new Promise(resolve => server.close(resolve));
    await db.$disconnect();
  }
};
