const test = require('node:test');
const assert = require('node:assert/strict');
const { createOnlinePayment } = require('../src/lib/online-payment');

function fixture({ state = 'OPEN', expired = true, amount = 100000,
  after = { result: 100, status: 1, amount: 100000 }, lostVerify = false } = {}) {
  const calls = [];
  const payment = { id: 'payment', orderId: 'order', amount: 10000, isSuccessful: false };
  const attempt = { paymentId: payment.id, trackId: '123', state,
    trackIssuedAt: new Date(expired ? 0 : 1800000), payment };
  let orderStatus = 'PENDING', stockReleases = 0, settlements = 0, inquiries = 0;
  const db = {
    zibalAttempt: {
      findUnique: async () => ({ ...attempt }),
      updateMany: async ({ where, data }) => {
        if (attempt.state !== where.state) return { count: 0 };
        Object.assign(attempt, data); return { count: 1 };
      },
      update: async ({ data }) => Object.assign(attempt, data),
    },
    order: { updateMany: async ({ where, data }) => {
      if (orderStatus !== where.status) return { count: 0 };
      orderStatus = data.status; return { count: 1 };
    } },
    payment: { update: async ({ data }) => { settlements++; Object.assign(payment, data); } },
    orderItem: { findMany: async () => [{ variantId: 'variant', quantity: 1 }] },
    variant: { update: async () => { stockReleases++; } },
    $transaction: async action => action(db),
  };
  const gateway = {
    request: async () => { throw Error('Payment requests are forbidden'); },
    inquiry: async () => {
      calls.push('inquiry');
      const response = inquiries++ ? after : { result: 100, status: 2, amount };
      if (response instanceof Error) throw response;
      return response;
    },
    verify: async () => {
      calls.push('verify');
      assert.equal(payment.isSuccessful, false);
      if (lostVerify) throw Error('lost response');
      return { result: 201 };
    },
  };
  const api = createOnlinePayment(db, gateway, () => new Date(1800000));
  return { api, calls, attempt, payment,
    check: () => ({ orderStatus, stockReleases, settlements }) };
}

for (const state of ['OPEN', 'REVIEW']) {
  for (const lostVerify of [false, true]) {
    test(`legacy ${state}: delayed status 2 reconciles even with lost verify=${lostVerify}`, async () => {
      const f = fixture({ state, lostVerify });
      await Promise.all([f.api.verify('123'), f.api.verify('123')]);
      assert.deepEqual(f.calls, ['inquiry', 'verify', 'inquiry']);
      assert.equal((await f.api.verify('123')).status, 'PAID');
      assert.deepEqual(f.check(), { orderStatus: 'PAID', stockReleases: 0, settlements: 1 });
    });
  }
}

test('legacy status 2 requires exact numeric rial amount before verification', async () => {
  for (const amount of [undefined, '100000', 100001]) {
    const f = fixture({ amount: amount === undefined ? null : amount });
    assert.equal((await f.api.verify('123')).status, 'PENDING');
    assert.deepEqual(f.calls, ['inquiry']);
    assert.equal(f.attempt.state, 'REVIEW');
    assert.deepEqual(f.check(), { orderStatus: 'PENDING', stockReleases: 0, settlements: 0 });
  }
});

test('unresolved status 2 never settles or releases inventory on later callbacks', async () => {
  for (const after of [new Error('timeout'), null, { result: 203 },
    { result: 100, status: 2, amount: 100000 },
    { result: 100, status: -1, amount: 100000 },
    { result: 100, status: 1, amount: '100000' },
    { result: 100, status: 1, amount: 100001 }]) {
    const f = fixture({ after });
    assert.equal((await f.api.verify('123')).status, 'PENDING');
    assert.equal(f.attempt.state, 'REVIEW');
    assert.equal((await f.api.verify('123')).status, 'PENDING');
    assert.deepEqual(f.check(), { orderStatus: 'PENDING', stockReleases: 0, settlements: 0 });
  }
});
