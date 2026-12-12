const test = require('node:test');
const assert = require('node:assert/strict');
const { configureLiveZibal } = require('../src/lib/zibal-live');
const { toRials } = require('../src/lib/zibal');

const env = {
  NODE_ENV: 'production', MOTIF_CHECKOUT_PREVIEW: 'true', MOTIF_ZIBAL_PROVIDER: 'live',
  ZIBAL_MERCHANT: 'fixture-only', ZIBAL_CALLBACK_URL: 'https://motifdress.com/api/payment/verify',
  MOTIF_ZIBAL_PILOT_ORDER_ID: '5a0ab7b2-7147-4e55-ba68-a7bf647a69ab',
  MOTIF_ZIBAL_PILOT_MAX_TOMANS: '25000',
};

test('live configuration requires explicit opt-in, real-mode credential and pilot limits', () => {
  assert.equal(configureLiveZibal({}), null);
  for (const [key, value] of Object.entries({
    NODE_ENV: 'test', MOTIF_CHECKOUT_PREVIEW: 'false', MOTIF_ZIBAL_PROVIDER: 'mock',
    ZIBAL_MERCHANT: 'zibal', ZIBAL_CALLBACK_URL: 'http://motifdress.com/api/payment/verify',
    MOTIF_ZIBAL_PILOT_ORDER_ID: 'any', MOTIF_ZIBAL_PILOT_MAX_TOMANS: 'Infinity',
  })) assert.equal(configureLiveZibal({ ...env, [key]: value }), null, key);
});

test('live transport sends JSON only to the fixed Zibal API and validates responses', async () => {
  const sent = [];
  const { gateway, maxTomans } = configureLiveZibal(env, async (url, options) => {
    sent.push([url, options]);
    return { ok: true, json: async () => ({ result: 100 }) };
  });
  assert.equal(maxTomans, 25000);
  await gateway.request(toRials(25000));
  await gateway.verify('123');
  await gateway.inquiry('123');
  assert.deepEqual(sent.map(([url]) => url), ['request', 'verify', 'inquiry'].map(path => 'https://gateway.zibal.ir/v1/' + path));
  assert.deepEqual(JSON.parse(sent[0][1].body), { merchant: 'fixture-only', amount: 250000, callbackUrl: env.ZIBAL_CALLBACK_URL });
  for (const [, options] of sent) {
    assert.equal(options.method, 'POST');
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal instanceof AbortSignal);
  }
  assert.equal(gateway.redirect('123'), 'https://gateway.zibal.ir/start/123');
  for (const response of [{ ok: false }, { ok: true, json: async () => ({ result: '100' }) }]) {
    const disabled = configureLiveZibal(env, async () => response);
    await assert.rejects(disabled.gateway.inquiry('123'), /Zibal/);
  }
});

test('staging callback is an exact opt-in limited to the configured pilot order', async () => {
  const origin = 'https://test.motifdress.com';
  const staging = {
    ...env, MOTIF_ZIBAL_MODE: 'staging', ADMIN_ORIGIN: origin,
    MOTIF_ACCOUNT_ORIGIN: origin, MOTIF_ZIBAL_PILOT_MAX_TOMANS: '5000',
    ZIBAL_CALLBACK_URL: origin + '/api/payment/verify',
  };
  let payload;
  const live = configureLiveZibal(staging, async (url, options) => {
    assert.equal(url, 'https://gateway.zibal.ir/v1/request');
    payload = JSON.parse(options.body);
    return { ok: true, json: async () => ({ result: 100 }) };
  });
  assert.equal(live.public, false);
  assert.equal(live.orderId, env.MOTIF_ZIBAL_PILOT_ORDER_ID);
  assert.equal(live.maxTomans, 5000);
  await live.gateway.request(toRials(5000));
  assert.equal(payload.amount, 50000);
  assert.equal(payload.callbackUrl, staging.ZIBAL_CALLBACK_URL);
  assert.equal(configureLiveZibal({
    ...staging, MOTIF_ZIBAL_MODE: undefined, ZIBAL_CALLBACK_URL: env.ZIBAL_CALLBACK_URL,
  }), null);

  for (const [key, value] of [
    ['MOTIF_ZIBAL_MODE', undefined],
    ['MOTIF_ZIBAL_MODE', 'public'],
    ['ADMIN_ORIGIN', 'https://motifdress.com'],
    ['MOTIF_ACCOUNT_ORIGIN', undefined],
    ['MOTIF_ZIBAL_PILOT_ORDER_ID', undefined],
  ]) {
    assert.equal(configureLiveZibal({
      ...staging, MOTIF_ZIBAL_RETRY_ENABLED: 'true', [key]: value,
    }), null, key);
  }
  for (const callback of [
    env.ZIBAL_CALLBACK_URL, 'http://test.motifdress.com/api/payment/verify',
    origin + ':443/api/payment/verify', origin + '/api/payment/verify/',
    origin + '/api/payment/verify?extra=1', origin + '/api/payment/verify#extra',
    origin + '.example.org/api/payment/verify',
    'https://test.motifdress.com@example.org/api/payment/verify',
    'https://other.motifdress.com/api/payment/verify',
  ]) assert.equal(configureLiveZibal({ ...staging, ZIBAL_CALLBACK_URL: callback }), null, callback);
});
