const test = require('node:test');
const assert = require('node:assert/strict');
const { pilotCheckout } = require('../src/lib/pilot-checkout');

test('pilot recovery HTTP route requires admin and ignores caller-supplied order IDs', async () => {
  const express = require('express'), fs = require('node:fs'), path = require('node:path');
  const vm = require('node:vm'), { createRequire } = require('node:module');
  let reads = 0;
  const db = { checkoutReservation: { findUnique: async ({ where }) => {
    reads++; assert.deepEqual(where, { orderId: 'configured-order' });
    return { orderId: where.orderId, requestKey: 'private-key', expiresAt: new Date(),
      order: { totalPrice: 2150000, status: 'PENDING', payment: null, items: [] } };
  } } };
  const filename = path.join(__dirname, '../src/routes/payment.js');
  const originalRequire = createRequire(filename);
  const context = { module: { exports: {} }, process: { env: { NODE_ENV: 'test' } }, require(name) {
    if (name === '../lib/prisma') return db;
    if (name === '../middleware/requireAdmin') return (req, res, next) => req.get('X-Fixture-Admin') === 'yes' ? next() : res.sendStatus(401);
    if (name === '../lib/zibal-live') return { configureLiveZibal: () => ({ orderId: 'configured-order', maxTomans: 2150000, gateway: {} }) };
    return originalRequire(name);
  } };
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), context, { filename });
  const app = express(); app.use('/api/payment', context.module.exports);
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const url = 'http://127.0.0.1:' + server.address().port + '/api/payment/pilot-order?orderId=foreign-order';
  try {
    assert.equal((await fetch(url)).status, 401); assert.equal(reads, 0);
    const response = await fetch(url, { headers: { 'X-Fixture-Admin': 'yes' } });
    assert.equal(response.status, 200); assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.equal((await response.json()).number, 'configured-order'); assert.equal(reads, 1);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('pilot recovery reads only the configured order and excludes recipient and bank data', async () => {
  const row = { orderId: 'allowed', requestKey: 'key', expiresAt: new Date(), phone: 'private', address: 'private',
    order: { status: 'PENDING', totalPrice: 2150000, payment: { isSuccessful: false },
      items: [{ productId: 'p', variantId: 'v', quantity: 1, unitPrice: 2150000, product: { title: 'Real item' } }] } };
  const db = { checkoutReservation: { findUnique: async query => {
    assert.deepEqual(query.where, { orderId: 'allowed' }); return row;
  } } };
  const recovered = await pilotCheckout(db, { orderId: 'allowed', maxTomans: 2150000 });
  assert.equal(recovered.number, 'allowed');
  assert.equal(recovered.total, 2150000);
  assert.equal(recovered.paid, false);
  assert.equal(recovered.hasPayment, true);
  assert.equal(recovered.items[0].quantity, 1);
  assert.equal(JSON.stringify(recovered).includes('private'), false);
  assert.equal(await pilotCheckout(db, { orderId: 'allowed', maxTomans: 10000 }), null);
});

test('public, disabled and unconfigured modes never expose pilot recovery keys', async () => {
  const db = { checkoutReservation: { findUnique: () => { throw Error('Must not read orders'); } } };
  for (const live of [null, {}, { public: true, orderId: 'allowed' }]) {
    assert.equal(await pilotCheckout(db, live), null);
  }
});

test('missing pilot reservation does not manufacture a new order', async () => {
  assert.equal(await pilotCheckout({ checkoutReservation: { findUnique: async () => null } },
    { orderId: 'allowed', maxTomans: 2150000 }), null);
});
