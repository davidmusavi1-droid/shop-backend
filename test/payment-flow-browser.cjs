// Network-free browser regression: every shop and gateway request is intercepted.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const origin = 'https://motif.test';
const number = '11111111-2222-4333-8444-555555555555';
const key = '11111111-2222-4333-8444-666666666666';
const gateway = 'https://gateway.zibal.ir/start/123456789';
const product = { id: 'p1', title: 'بادگیر واقعی', brand: 'MOTIF', isActive: true,
  basePrice: 2150000, images: [], productType: 'بادگیر', variants: [
    { id: 'v1', size: 'XL', color: 'سبز', stock: 1, priceDelta: 0, itemGrade: 'B' },
  ] };

(async () => {
  const browser = await chromium.launch({ headless: true,
    ...(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : {}) });
  try {
    for (const mode of ['fresh', 'unavailable', 'unknown', 'recover', 'recover-expired', 'expired']) {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await context.newPage();
      const errors = [], requests = []; let orders = 0, orderKey = key;
      page.on('pageerror', e => errors.push(e.message));
      const recovered = ['recover', 'recover-expired', 'expired'].includes(mode);
      await page.route('**/*', async route => {
        const request = route.request(), url = new URL(request.url());
        if (request.url() === gateway) return route.fulfill({ contentType: 'text/html', body: '<h1>Official gateway fixture</h1>' });
        assert.equal(url.origin, origin, 'Unexpected external request');
        const reply = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
        if (url.pathname === '/api/admin/session') return reply({ csrf: 'fixture-csrf' });
        if (url.pathname === '/api/products') return reply([product]);
        if (url.pathname === '/api/products/p1') return reply(recovered ? { ...product, variants: [{ ...product.variants[0], stock: 0 }] } : product);
        if (url.pathname === '/api/payment/pilot-order') return recovered ? reply({
          number, key, total: 2150000, expiry: new Date(Date.now() + (mode.includes('expired') ? -60000 : 600000)).toISOString(),
          status: 'PENDING', paid: false, hasPayment: mode !== 'expired', items: [{ productId: 'p1', variantId: 'v1', title: product.title, quantity: 1, unitPrice: 2150000 }],
        }) : reply({}, 404);
        if (url.pathname === '/api/checkout/shipping') return reply({ mode: 'merchant-postal', shippingFee: 0, ready: true, provinces: ['تهران'], cities: {}, public: false, trackingAvailable: false });
        if (url.pathname === '/api/checkout/shipping/quote') {
          assert.equal(request.headers()['x-admin-csrf'], 'fixture-csrf');
          return reply({ tariffId: 'free', shippingFee: 0, goodsTotal: 2150000, totalPrice: 2150000,
            shippingChargeMode: 'MERCHANT_PAYS', policyRevision: 'free', terms: 'ارسال رایگان' });
        }
        if (url.pathname === '/api/checkout/orders') {
          orders++; assert.equal(orders, 1);
          const body = request.postDataJSON();
          assert.deepEqual(body.items, [{ variantId: 'v1', quantity: 1 }]);
          assert.equal(body.shippingAcceptance.termsAccepted, true);
          assert.equal(body.conditionAcceptance.accepted,true);
          assert.equal(body.conditionAcceptance.items[0].grade,'B');
          assert.equal(body.conditionAcceptance.items[0].variantId,'v1');
          orderKey = request.headers()['idempotency-key'];
          assert.match(orderKey, /^[a-f0-9-]{36}$/);
          return reply({ orderNumber: number, status: 'PENDING', totalPrice: 2150000, shippingFee: 0, expiresAt: new Date(Date.now() + 600000).toISOString() }, 201);
        }
        if (url.pathname === '/api/payment/availability') return reply({ live: mode !== 'unavailable' });
        if (url.pathname === '/api/payment/request/' + number) {
          requests.push(request);
          assert.equal(request.headers()['idempotency-key'], orderKey);
          assert.equal(request.headers()['x-admin-csrf'], 'fixture-csrf');
          assert.equal(request.postData(), null, 'Browser must not submit an authoritative amount');
          return reply(mode === 'unknown' ? { status: 'PENDING', code: 'PAYMENT_REVIEW' } : { status: 'OPEN', url: gateway });
        }
        if (url.pathname.startsWith('/api/')) return reply({}, 404);
        if (/\.(js|css)$/.test(url.pathname)) return route.fulfill({ contentType: url.pathname.endsWith('.js') ? 'application/javascript' : 'text/css',
          body: fs.readFileSync(path.join(__dirname, '../public', path.basename(url.pathname)), 'utf8') });
        return route.fulfill({ contentType: 'text/html', body: fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8') });
      });
      await page.goto(origin + '/products/p1');
      if (recovered) {
        await page.getByRole('link', { name: 'ادامه خرید و پرداخت سفارش رزروشده', exact: true }).click();
      } else {
        await page.getByRole('button', { name: 'افزودن به سبد خرید', exact: true }).click();
        await page.locator('a[href="/cart"]').click();
        await page.locator('#guestCheckout').waitFor({ state: 'visible' });
        for (const [name, value] of Object.entries({ fullName: 'Synthetic owner', phone: '09000000000', city: 'تهران', postalCode: '0000000000', address: 'Synthetic fixture address' })) {
          await page.locator('#guestCheckout [name="' + name + '"]').fill(value);
        }
        await page.locator('#guestCheckout [name="province"]').selectOption('تهران');
        await page.locator('#guestCheckout [name="city"]').fill('تهران');
        await page.locator('[aria-label="روش ارسال"]').selectOption('POST_PISHTAZ');
        await page.locator('#quoteShipping').click();
        await page.locator('#postpaidAgreement input').check();
        const pay = page.locator('#guestCheckout > button.primary');
        const condition = page.locator('#conditionReviews input');
        assert.equal(await condition.isChecked(),false);
        assert.equal(await pay.isEnabled(),false);
        await condition.check();
        assert.equal(await pay.isEnabled(),true);
        await condition.uncheck();
        assert.equal(await pay.isEnabled(),false);
        await condition.check();
        await pay.click();
      }
      if (mode === 'expired' || mode === 'unavailable') {
        await page.getByText(mode === 'expired' ? /مهلت پرداخت پایان یافته/ : /روش پرداخت فعالی برای این سفارش/).waitFor();
        assert.equal(await page.locator('#paymentChoice').isVisible(), false);
        assert.equal(requests.length, 0);
      } else {
        await page.locator('#paymentChoice').waitFor({ state: 'visible', timeout: 5000 }).catch(async error => {
          throw Error(mode+': '+JSON.stringify({ orders, errors, status: await page.locator('#onlinePaymentStatus').innerText(), checkout: await page.locator('#checkoutMessage').innerText() })+' '+error.message);
        });
        assert.equal(await page.locator('#onlinePayment').isDisabled(), true);
        assert.match(await page.locator('#paymentOrderSummary').innerText(), /۲٬۱۵۰٬۰۰۰/);
        await page.getByRole('radio', { name: 'پرداخت آنلاین زیبال', exact: true }).check();
        await page.getByRole('button', { name: 'پرداخت و انتقال به درگاه', exact: true }).click();
        if (mode === 'unknown') {
          await page.getByText(/نتیجه پرداخت هنوز مشخص نیست/).waitFor();
          assert.equal(await page.locator('#onlinePayment').isDisabled(), true);
          assert.equal(await page.locator('#zibalChoice').isDisabled(), true);
        } else {
          await page.waitForURL(gateway);
          await page.getByRole('heading', { name: 'Official gateway fixture' }).waitFor();
        }
        assert.equal(requests.length, 1);
      }
      assert.equal(orders, recovered ? 0 : 1);
      assert.deepEqual(errors, []);
      await context.close();
      console.log('PASS site checkout payment:', mode);
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
