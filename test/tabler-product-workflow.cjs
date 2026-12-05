'use strict';
// Browser acceptance of the operator's complete two-photo workflow on an isolated database.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const https = require('node:https');
const os = require('node:os');
const path = require('node:path');
const {randomInt, randomUUID} = require('node:crypto');
const express = require('express');
const {chromium} = require('playwright');
const sharp = require('sharp');

const target = new URL(process.env.DATABASE_URL);
assert.equal(target.hostname, '127.0.0.1');
assert(['motif_test', 'motif_tabler_approval_test'].includes(target.pathname.slice(1)));
process.env.NODE_ENV = 'test';
process.env.ADMIN_TOKEN = randomUUID();
process.env.MOTIF_COMMERCE_V2 = 'true';
const db = require('../src/lib/prisma');
const approval = require('../src/lib/product-approval');
const root = path.resolve(__dirname, '..');
const photos = fs.mkdtempSync(path.join(os.tmpdir(), 'motif-approval-photos-'));
let server, browser;

async function start() {
  const app = express();
  const certificate = require('selfsigned').generate([{name:'commonName', value:'localhost'}], {keySize:2048, algorithm:'sha256'});
  server = https.createServer({key:certificate.private, cert:certificate.cert}, app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'https://127.0.0.1:' + server.address().port;
  process.env.ADMIN_ORIGIN = origin;
  const admin = require('../src/middleware/requireAdmin');
  const panel = require('../src/routes/smart-panel');
  const storage = require('../scripts/tabler-local-server.cjs').storage(photos, origin);
  app.use(express.json({limit:'256kb'}));
  app.use('/tabler-preview', require('../src/lib/tabler-preview').router());
  app.use('/api/admin/session', require('../src/routes/admin-session')(admin.sessions));
  app.use('/api/products', require('../src/routes/products'));
  app.use('/api/uploads', require('../src/routes/uploads').createRouter({provider:storage}));
  app.use('/api/admin/smart-panel', admin, panel.createRouter(db, {store:true, storage}));
  app.get(['/smart-panel','/smart-panel/','/smart-panel/index.html'], (req,res) => res.redirect('/tabler-preview/#dossiers'));
  app.use('/smart-panel', panel.assets(true));
  app.use('/local-images', express.static(photos));
  app.use('/api/site', require('../src/routes/site-content'));
  app.use(require('../src/routes/storefront'));
  app.use(express.static(path.join(root, 'public')));
  app.use((err, req, res, next) => res.status(err.statusCode || 500).json({error:err.message}));
  return origin;
}

async function main() {
  const origin = await start();
  browser = await chromium.launch({headless:true, executablePath:process.env.CHROME_BIN || undefined});
  const context = await browser.newContext({ignoreHTTPSErrors:true, viewport:{width:1440,height:1000}});
  await context.route('**/*', route => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [], frames = [], uploads = [], decisions = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', dialog => dialog.accept());
  page.on('request', req => {
    if (req.resourceType() === 'document' && req.frame() !== page.mainFrame()) frames.push(new URL(req.url()).pathname);
  });
  page.on('response', r => {
    const pathname = new URL(r.url()).pathname;
    if (pathname === '/api/uploads/images') uploads.push(r.status());
    if (r.request().method() === 'POST' && pathname.endsWith('/approve')) decisions.push([pathname,r.status()]);
  });
  const productField = key => page.locator('#productFields [data-key="' + key + '"]').first();
  const variantField = key => page.locator('#editor [data-key="' + key + '"]').first();
  const goToStep = n => page.locator('#steps li').nth(n-1).getByRole('button').click();
  const clickFor = async (button, method, pathname) => {
    const [response] = await Promise.all([
      page.waitForResponse(r => r.request().method() === method && new URL(r.url()).pathname === pathname),
      page.locator(button).click()
    ]);
    const result = await response.json();
    assert(response.ok(), JSON.stringify(result));
    return result;
  };

  await page.goto(origin + '/tabler-preview/');
  await page.locator('#token').fill(process.env.ADMIN_TOKEN);
  await page.locator('#loginForm button').click();
  await page.locator('#dashboard').waitFor();
  await page.locator('#desktopNav [data-view=create]').click();
  const code = 'MOTIF-' + randomInt(10000000, 99999999);
  await productField('mainCategories').locator('input[value="کاپشن"]').check();
  await productField('productType').selectOption('کاپشن');
  await productField('productCode').fill(code);
  await productField('title').fill('کاپشن آزمایشی ' + code);
  await productField('brand').fill('MOTIF');
  await productField('fabrics').locator('input[value="شمعی"]').check();
  await goToStep(2);
  await variantField('color').fill('سبز');
  await variantField('chestWidthCm').fill('59');
  await variantField('lengthCm').fill('69');
  await variantField('sleeveFromNeckCm').fill('73');
  await goToStep(3);
  await productField('basePrice').fill('2350000');
  await productField('qualityGrade').selectOption('A');
  await goToStep(4);
  const files = await Promise.all(['red','blue'].map(async color => ({
    name:color + '.png', mimeType:'image/png',
    buffer:await sharp({create:{width:24,height:32,channels:3,background:color}}).png().toBuffer()
  })));
  await page.locator('.image-editor:has([data-key=images]) input[type=file]').first().setInputFiles(files);
  await page.waitForFunction(() => document.querySelector('#productFields [data-key=images]').value.trim().split('\n').filter(Boolean).length === 2);
  assert.deepEqual(uploads, [201,201]);
  await goToStep(5);
  assert.equal(await page.locator('#review .issue').count(), 0);
  const draft = await clickFor('#save','POST','/api/products');
  await page.locator('#saveSuccess').waitFor();
  const productPath = '/api/products/' + draft.id;
  assert.equal(draft.isActive, false);
  assert.equal(new Set(draft.images).size, 2);
  for (const url of draft.images) assert.equal(new URL(url).origin, origin);
  console.log('01-02 Two uploaded images (201 each), draft saved from Tabler');

  await page.locator('#publish').click();
  await page.getByText('ابتدا نسخهٔ ذخیره‌شده را تأیید نهایی کنید.', {exact:true}).waitFor();
  assert.equal(await page.locator('#publishDialog').isVisible(), false);
  assert.deepEqual(decisions, []);
  const decision = await clickFor('#approveDossier','POST',productPath + '/approve');
  assert.equal(decision.approved, true);
  assert.deepEqual(decisions, [[productPath + '/approve',200]]);
  await page.locator('#approvalState').getByText('تأییدشده و آماده انتشار', {exact:true}).waitFor();
  assert.equal(await page.locator('#c22Dialog').isVisible(), false);
  assert.deepEqual(frames, []);
  const persisted = await db.product.findUnique({where:{id:draft.id},include:{variants:true}});
  assert.equal(await approval.approved(db,persisted), true);
  assert.equal(persisted.isActive, false);
  assert.deepEqual(persisted.images,draft.images);
  assert.equal(persisted.basePrice,2350000);
  const [v] = persisted.variants;
  assert.equal(v.id,draft.variants[0].id);
  assert.deepEqual([v.chestWidthCm,v.lengthCm,v.sleeveFromNeckCm,v.stock],[59,69,73,1]);
  console.log('03-05 Publication blocked before approval; direct POST approved current draft in DB, no iframe');

  await page.locator('#publish').click();
  const published = await clickFor('#confirmPublish','PATCH',productPath);
  assert.equal(published.isActive, true);
  assert.deepEqual(published.images, draft.images);
  const store = await context.newPage();
  const imageStatus = new Map();
  store.on('response', r => { if (draft.images.includes(r.url())) imageStatus.set(r.url(),[r.status(),r.headers()['content-type']]); });
  const storefront = await store.goto(origin + '/products/' + draft.id);
  assert.equal(storefront.status(), 200);
  for (const [index,url] of draft.images.entries()) {
    await store.locator('#detail .thumbs button').nth(index).click();
    const image = store.locator('#detail .main-photo img[src="' + url + '"]');
    await image.waitFor({state:'visible'});
    await image.evaluate(img => img.decode());
    assert.equal(await image.evaluate(img => img.naturalWidth),24);
    const [status,type] = imageStatus.get(url);
    assert.equal(status,200);
    assert.match(type,/^image\//);
  }
  await store.close();
  console.log('06-07 Separate publication succeeded, storefront returned 200 and decoded both product images');

  for (const view of ['products','dossiers']) {
    await page.locator('#desktopNav [data-view=' + view + ']').click();
    await page.locator('#search').fill(code);
    const item = page.locator('#list tr').filter({hasText:code});
    await item.getByText('منتشرشده', {exact:true}).waitFor();
  }
  await page.locator('#list tr').filter({hasText:code}).getByRole('button').first().click();
  await productField('basePrice').fill('2400000');
  const revised = await clickFor('#save','PATCH',productPath);
  assert.equal(revised.approved,false);
  assert.equal(revised.basePrice,2400000);
  assert.equal(revised.isActive,true);
  assert.equal(await approval.approved(db,revised),false);
  await page.locator('#publish').click();
  await page.getByText('ابتدا نسخهٔ ذخیره‌شده را تأیید نهایی کنید.', {exact:true}).waitFor();
  assert.equal(await page.locator('#publishDialog').isVisible(), false);
  console.log('08-09 Product and dossier lists agreed; changed price invalidated approval and blocked republication');

  assert.deepEqual(frames, []);
  await page.locator('#openC22').click();
  const research = page.frameLocator('#c22Frame');
  await research.locator('#section-analysis').waitFor({state:'attached'});
  assert.equal(await research.locator('#section-research').count(),1);
  assert.equal(await research.locator('#nav,#smart-login,#section-review,[data-act=approve]').count(),0);
  assert.deepEqual(frames,['/tabler-preview/dossier-content']);
  await page.locator('#closeC22').click();
  await productField('basePrice').fill('2400001');
  await clickFor('#save','PATCH',productPath);
  await page.locator('#message').filter({hasText:'محصول ذخیره شد.'}).waitFor();
  await page.locator('#desktopNav [data-view=orders]').click();
  assert.equal(await page.locator('#message').textContent(),'');
  assert.equal(await page.locator('#saveSuccess').isVisible(),false);
  assert.deepEqual(errors,[]);
  console.log('10 Optional research opened only on explicit click, zero uncaught browser errors');
}

main().catch(e => { console.error(e);process.exitCode=1; }).finally(async () => {
  if (browser) await browser.close();
  if (server) await new Promise(resolve => server.close(resolve));
  await db.$disconnect();
  for (const name of fs.readdirSync(photos)) fs.unlinkSync(path.join(photos,name));
  fs.rmdirSync(photos);
});
