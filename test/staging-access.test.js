const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const { createStagingAccess } = require('../src/lib/staging-access');

const origin = 'https://test.motifdress.com';
const env = {
  ADMIN_ORIGIN: origin,
  MOTIF_ACCOUNT_ORIGIN: origin,
  MOTIF_STAGING_ACCESS_PASSWORD: 'local-fixture-never-use-on-liara-42',
};
const auth = 'Basic ' + Buffer.from('motif-preview:' + env.MOTIF_STAGING_ACCESS_PASSWORD).toString('base64');

test('staging fails closed without separate credentials and leaves production unchanged', () => {
  assert.equal(createStagingAccess({ ADMIN_ORIGIN: 'https://motifdress.com' }), null);
  assert.throws(() => createStagingAccess({ ADMIN_ORIGIN: origin }));
  assert.throws(() => createStagingAccess({ ...env, MOTIF_STAGING_ACCESS_PASSWORD: '' }));
  assert.throws(() => createStagingAccess({ ...env, ADMIN_TOKEN: env.MOTIF_STAGING_ACCESS_PASSWORD }));
  assert.throws(() => createStagingAccess({ MOTIF_STAGING_PRIVATE: 'true' }));
  assert.equal(typeof createStagingAccess({ ...env, MOTIF_STAGING_PRIVATE: 'false' }), 'function');
});

test('private ingress protects all hosts and makes only the canonical Zibal GET callback public', async t => {
  const app = express();
  app.use(createStagingAccess(env));
  app.get('/api/payment/verify', (req, res) => res.sendStatus(503));
  app.use((req, res) => res.set('Cache-Control', 'public, max-age=3600')
    .set('X-Robots-Tag', 'index').send('fixture'));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await new Promise(resolve => server.once('listening', resolve));

  function request(host, path, method = 'GET', authorization) {
    return new Promise((resolve, reject) => {
      const headers = { host };
      if (authorization) headers.authorization = authorization;
      const req = http.request({
        host: '127.0.0.1', port: server.address().port, path, method, headers,
      }, res => { res.resume(); resolve(res); });
      req.on('error', reject);
      req.end();
    });
  }
  for (const host of ['test.motifdress.com', 'motif-test.liara.run']) {
    for (const path of ['/', '/tabler-preview/', '/api/products', '/robots.txt', '/health']) {
      const res = await request(host, path);
      assert.equal(res.statusCode, 401, host + path);
      assert.match(res.headers['www-authenticate'], /^Basic /);
      assert.equal(res.headers['x-robots-tag'], 'noindex, nofollow');
    }
    const asset = await request(host, '/fonts/example.woff2', 'GET', auth);
    assert.equal(asset.statusCode, 200);
    assert.equal(asset.headers['cache-control'], 'private, no-store');
    assert.equal(asset.headers['x-robots-tag'], 'noindex, nofollow');
    assert.equal((await request(host, '/', 'GET', 'Basic d3Jvbmc=')).statusCode, 401);
  }
  const path = '/api/payment/verify';
  const callback = await request('test.motifdress.com', path + '?trackId=123');
  assert.equal(callback.statusCode, 503);
  assert.equal(callback.headers['www-authenticate'], undefined);
  assert.equal(callback.headers['cache-control'], 'private, no-store');
  for (const [host, target, method] of [
    ['motif-test.liara.run', path, 'GET'],
    ['test.motifdress.com', path, 'POST'],
    ['test.motifdress.com', path, 'HEAD'],
    ['test.motifdress.com', path + '/', 'GET'],
    ['test.motifdress.com', '/api/payment/Verify', 'GET'],
  ]) assert.equal((await request(host, target, method)).statusCode, 401);
});
