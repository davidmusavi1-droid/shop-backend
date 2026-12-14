// Runs against a disposable local PostgreSQL database only.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { PrismaClient } = require('@prisma/client');
const { chromium } = require('playwright');
const url = new URL(process.env.DATABASE_URL);
assert(['127.0.0.1', 'localhost'].includes(url.hostname) && ['/motif_test','/motif_tabler_approval_test'].includes(url.pathname), 'Use a dedicated loopback test database');
const prisma = new PrismaClient();
const base = 'http://127.0.0.1:' + (process.env.PORT || '4187');
const token = process.env.ADMIN_TOKEN;
assert(token);
const { loginAdmin } = require('../scripts/admin-http-client.cjs');
let adminHeaders;
const server = spawn(process.execPath, ['src/server.js'], { env: {...process.env, NODE_ENV: 'development', ADMIN_ORIGIN: base}, stdio: 'inherit' });
let browser;
async function api(path, method = 'GET', body, auth = true) {
  const response = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(auth ? adminHeaders : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: response.status, data: await response.json() };
}
const edit = p => ({ ...p, variants: p.variants.map(v => ({ ...v, expectedStock: v.stock })) });
async function main() {
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(base + '/health')).ok) break; } catch {}
    if (i === 59) throw new Error('Server failed to start');
    await delay(500);
  }
  assert.equal((await api('/api/products/admin/list', 'GET', null, false)).status, 401);
  adminHeaders = await loginAdmin(base, token);
  assert.equal((await api('/health','GET',null,false)).data.contentReady,true);
  assert.equal((await api('/api/site/admin', 'GET', null, false)).status, 401);
  let site=(await api('/api/site/admin')).data;
  const original=structuredClone(site.published),draft=structuredClone(site.draft);
  draft.text.aboutTitle='منتخب تازهٔ MOTIF';
  draft.theme={paper:'#f5f2ea',soft:'#e6e7df',ink:'#242a28',sub:'#505c57',accent:'#245653',warm:'#245653',highlight:'#d8c9ae'};
  draft.palettes=[{name:'پالت تست',colors:structuredClone(draft.theme)}];
  draft.socials=[{platform:'instagram',label:'اینستاگرام MOTIF',enabled:true,url:'https://www.instagram.com/motif.test/'}];
  assert.equal((await api('/api/site/admin/draft','POST',{version:site.version,content:draft},false)).status,401);
  const competing=await Promise.all([1,2].map(()=>api('/api/site/admin/draft','POST',{version:site.version,content:draft})));
  assert.deepEqual(competing.map(r=>r.status).sort(),[200,409]);
  assert.deepEqual((await api('/api/site','GET',null,false)).data,original);
  site=(await api('/api/site/admin')).data;
  const invalid=structuredClone(draft);invalid.socials[0].url='javascript:alert(1)';
  const sanitized=await api('/api/site/admin/draft','POST',{version:site.version,content:invalid});
  assert.equal(sanitized.status,200);
  assert.equal(sanitized.data.draft.socials[0].url,'');
  assert.equal(sanitized.data.draft.socials[0].enabled,false);
  assert.deepEqual((await api('/api/site','GET',null,false)).data,original);
  const photo={id:'photo-only',enabled:true,image:'https://images.example/banner.jpg',mobileImage:'',alt:'',title:'',subtitle:'',button:'',target:{kind:'newest',value:''},mobileX:50,mobileY:50,desktopX:50,desktopY:50};
  draft.slides=[photo,{...photo,id:'empty',image:'',enabled:false}];
  const saved=await api('/api/site/admin/draft','POST',{version:sanitized.data.version,content:draft});
  assert.equal(saved.status,200);assert.equal(saved.data.draft.slides.length,2);site=saved.data;
  site=(await api('/api/site/admin/publish','POST',{version:site.version})).data;
  const live=(await api('/api/site','GET',null,false)).data;
  assert.equal(live.text.aboutTitle,draft.text.aboutTitle);
  assert.deepEqual(live.theme,draft.theme);assert.deepEqual(live.palettes,draft.palettes);
  assert.equal(live.slides.length,1);assert.equal(live.slides[0].id,'photo-only');
  assert((await (await fetch(base+'/')).text()).includes('منتخب تازهٔ MOTIF'));
  assert((await (await fetch(base+'/contact')).text()).includes('اینستاگرام MOTIF'));
  assert.equal((await api('/api/site/admin/publish','POST',{version:site.version-1})).status,409);
  site=(await api('/api/site/admin/restore','POST',{version:site.version,revisionId:site.history[0].id})).data;
  const {theme:restoredTheme,palettes:restoredPalettes}=site.draft;
  assert.deepEqual(site.draft,require('../public/site-content').validate(original));
  assert.equal(restoredTheme.accent,'#99452f');assert.equal(restoredTheme.paper,'#f7f3eb');assert.deepEqual(restoredPalettes,[]);
  assert.deepEqual((await api('/api/site','GET',null,false)).data.theme,draft.theme);
  const unreadable={...structuredClone(draft),theme:{...draft.theme,ink:draft.theme.paper}};
  const badSave=await api('/api/site/admin/draft','POST',{version:site.version,content:unreadable});assert.equal(badSave.status,200);
  assert.equal((await api('/api/site/admin/publish','POST',{version:badSave.data.version})).status,200);
  assert.deepEqual((await api('/api/site','GET',null,false)).data.theme,unreadable.theme);
  assert((await (await fetch(base+'/')).text()).includes('--on-paper:#000000'));
  assert.equal((await api('/api/site','GET',null,false)).data.text.aboutTitle,draft.text.aboutTitle);
  const created = await api('/api/products', 'POST', { productCode: 'MOTIF-0900', title: 'Integration product', productType:'کاپشن', basePrice: 100, inventoryMode: 'MULTI', variants: [{ sku: 'integration-L', size: 'L', color: 'black', stock: 1 }] });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  let p = created.data;
  const originalId = p.variants[0].id;
  // Direct HTML is useful without JavaScript and has a stable canonical URL.
  const direct = await fetch(base + '/products/' + p.id + '?variant=' + p.variants[0].id);
  assert.equal(direct.status, 200);
  const html = await direct.text();
  assert(html.includes('<h1>Integration product</h1>'));
  assert(html.includes('href="https://motifdress.com/products/' + p.id + '"'));
  const collection = await (await fetch(base + '/collection')).text();
  assert(collection.includes('href="/products/' + p.id + '"'));
  assert((await (await fetch(base + '/sitemap.xml')).text()).includes('/products/' + p.id));

  // A real order changes stock after the administrator has loaded the form.
  const stale = edit(p);
  const orderInput = { customer: { fullName: 'Integration test', phone: '09000000000' }, items: [{ variantId: originalId, quantity: 1 }] };
  assert.equal((await api('/api/orders', 'POST', orderInput, false)).status, 401);
  const order = await api('/api/orders', 'POST', orderInput);
  assert.equal(order.status, 201);
  stale.title = 'Must roll back';
  assert.equal((await api('/api/products/' + p.id, 'PATCH', stale)).status, 409);
  p = await prisma.product.findUnique({ where: { id: p.id }, include: { variants: true } });
  assert.equal(p.title, 'Integration product');
  assert.equal(p.variants[0].stock, 0);
  const soldPage = await fetch(base + '/products/' + p.id);
  assert.equal(soldPage.status, 200);
  assert((await soldPage.text()).includes('ناموجود'));
  assert(!(await (await fetch(base + '/sitemap.xml')).text()).includes('/products/' + p.id));

  const soldProduct = await api('/api/products/' + p.id, 'GET', null, false);
  assert.equal(soldProduct.status, 200);
  assert.equal(soldProduct.data.variants[0].stock, 0);
  assert((await api('/api/products/admin/list')).data.some(x => x.id === p.id));
  // Browser uses actual API and database; no request mocking.
  browser = await chromium.launch({ headless: true, ...(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : {}) });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript(() => {
    Object.defineProperty(AbortSignal, 'timeout', { value: undefined, configurable: true });
  });
  const page = await context.newPage();
  const errors = []; page.on('pageerror', err => errors.push(err.message));
  // A failing settings refresh must not erase the already published SSR banner.
  await page.route('**/api/site',r=>r.fulfill({status:503,json:{error:'Temporary settings failure'}}));
  await page.route('https://images.example/banner.jpg',r=>r.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL1EAAAAASUVORK5CYII=','base64')}));
  const settingsFailure=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/site');
  await page.goto(base+'/');
  assert.equal((await settingsFailure).status(),503);
  await page.locator('#hero img').waitFor({state:'visible'});
  assert.equal(await page.locator('#hero img').getAttribute('src'),'https://images.example/banner.jpg');
  await page.waitForFunction(()=>document.querySelector('#hero img')?.naturalWidth>0);
  assert.equal(await page.locator('header .logo').evaluate(el=>getComputedStyle(el).color),'rgb(0, 0, 0)');
  assert.equal(await page.locator('.category-grid a').first().evaluate(el=>getComputedStyle(el).color),'rgb(0, 0, 0)');
  await page.unroute('**/api/site');

  await page.goto(base + '/products/' + p.id);
  const soldBuy = page.locator('#detail .buy button');
  await soldBuy.waitFor({state:'visible'});
  assert.equal(await soldBuy.textContent(), 'ناموجود');
  assert(await soldBuy.isDisabled());
  await page.goto(base + '/admin.html');
  assert.equal(await page.evaluate(() => typeof AbortSignal.timeout), 'undefined');
  await page.locator('#token').fill('wrong');
  await page.locator('#loginForm button').click();
  await page.locator('#message').filter({ hasText: 'نامعتبر' }).waitFor();
  assert(await page.locator('#workspace').isHidden());
  await page.locator('#token').fill(token);
  await page.locator('#loginForm button').click();
  await page.locator('#workspace').waitFor();
  const cookie = (await page.context().cookies()).find(c => c.name === 'motif-admin-dev');
  assert(cookie?.httpOnly && cookie.sameSite === 'Strict');
  assert(!(await page.evaluate(() => document.cookie)).includes(cookie.name));
  await page.reload();
  await page.locator('#workspace').waitFor();
  let touches = 0;
  page.on('request', request => {
    if (request.url().endsWith('/api/admin/session/activity')) touches++;
  });
  const other = await context.newPage();
  await other.goto(base + '/collection');
  await other.bringToFront();
  await page.bringToFront();
  await page.locator('#dashboard').waitFor();
  await other.close();
  assert.equal(touches, 0, 'Returning to the tab alone must not register activity');
  const activity = page.waitForResponse(response => response.url().endsWith('/api/admin/session/activity'));
  await page.locator('#mobileNav').getByRole('button',{name:'محصولات',exact:true}).click();assert.equal((await activity).status(), 200);await page.locator('#filter').selectOption('sold');
  await page.locator('#list .product-card').filter({hasText:'MOTIF-0900'}).getByRole('button', { name: 'ویرایش', exact: true }).click();
  await page.locator('#productFields [data-key=title]').fill('Edited in browser');
  await page.locator('#measureSection summary').click();await page.locator('#addVariant').click();
  const second = page.locator('#variants fieldset').nth(1);
  for (const [key, value] of Object.entries({ size: 'XL', color: 'black', sku: 'integration-XL' })) await second.locator('[data-key=' + key + ']').fill(value);
  await page.locator('[data-key=customerNeeds] input[value="پاییزه"]').check();
  await page.locator('#variants fieldset').first().locator('[data-key=waistWidthCm]').evaluate(n=>{n.value='42';n.dispatchEvent(new Event('input',{bubbles:true}));});
  assert.equal(await page.locator('[data-key=styles]').count(),0);
  await page.locator('#save').click();
  await page.getByText('محصول ذخیره شد.', { exact: true }).first().waitFor();
  p = await prisma.product.findUnique({ where: { id: p.id }, include: { variants: true } });
  assert.equal(p.title, 'Edited in browser'); assert.equal(p.variants.length, 2);
  assert.deepEqual(p.customerNeeds, ['پاییزه']);
  assert.equal(p.variants.find(v=>v.id===originalId).waistWidthCm,42);
  assert(p.variants.some(v => v.id === originalId && v.stock === 0));
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Mobile horizontal overflow');
  assert.deepEqual(errors, []);
  // Single item creation needs no label size and cannot lose its inventory row.
  await page.locator('#mobileNav').getByRole('button',{name:'ثبت محصول',exact:true}).click();
  await page.locator('#productFields [data-key=title]').fill('Single unknown size');
  await page.locator('[data-key=mainCategories] input[value="کاپشن"]').check();
  await page.locator('#productFields [data-key=productType]').selectOption('کاپشن');
  await page.locator('#productFields [data-key=productCode]').fill('motif-0904');
  await page.locator('#steps li').nth(2).getByRole('button').click();await page.locator('#productFields [data-key=basePrice]').fill('350000');await page.locator('#steps li').nth(1).getByRole('button').click();
  assert(await page.locator('#addVariant').isHidden());
  await page.getByRole('button',{name:'حذف این سایز جدید',exact:true}).click();
  assert.equal(await page.locator('#variants fieldset').count(),1);
  await page.locator('#variants [data-key=color]').fill('black');
  assert.equal(await page.locator('#variants [data-key=sku]').inputValue(),'MOTIF-0904');
  await page.locator('#save').click();
  await page.getByText('محصول ذخیره شد.',{exact:true}).first().waitFor();
  const single=await prisma.product.findUnique({where:{productCode:'MOTIF-0904'},include:{variants:true}});
  assert(single);assert.equal(single.variants.length,1);assert.equal(single.variants[0].size,'نامشخص');
  assert.equal(single.variants[0].stock,1);
  const duplicate=await api('/api/products','POST',{title:'Duplicate',productType:'کاپشن',productCode:'motif-0904',basePrice:1,inventoryMode:'SINGLE',variants:[{sku:'different-sku',size:null,color:'red',stock:1}]});
  assert.equal(duplicate.status,409);assert.match(duplicate.data.error,/کد یکتای محصول/);
  await page.locator('#measureSection summary').click();await page.locator('#variants [data-key=lengthCm]').fill('69');
  await page.locator('#save').click();
  await page.waitForFunction(()=>document.querySelector('#save').disabled===false);
  const savedSingle=await prisma.product.findUnique({where:{id:single.id},include:{variants:true}});
  assert.equal(savedSingle.productCode,'MOTIF-0904');assert.equal(savedSingle.variants[0].lengthCm,69);
  await page.locator('#mobileNav [data-view=settings]').click();await page.locator('#logout').click(); await page.locator('#workspace').waitFor({state:'hidden'});
  const replay = await fetch(base + '/api/admin/session', { headers: { Cookie: cookie.name + '=' + cookie.value } });
  assert.equal(replay.status, 401);
  assert.equal((await page.context().cookies()).some(c => c.name === cookie.name), false);

  // Desktop expiry uses an actual browser cookie and an isolated PostgreSQL session.
  await page.setViewportSize({width:1280,height:900});
  await page.locator('#token').fill(token);
  await page.locator('#loginForm button').click();
  await page.locator('#dashboard').waitFor();
  await page.locator('#newProduct').click();
  await page.locator('#productFields [data-key=title]').fill('Unsaved session draft');
  const desktopCookie = (await page.context().cookies()).find(c => c.name === cookie.name);
  const hash = require('node:crypto').createHmac('sha256',token).update('session:'+desktopCookie.value).digest('base64url');
  await prisma.adminSession.update({where:{tokenHash:hash},data:{expiresAt:new Date(Date.now()-1000)}});
  // Exercise the same callback used when a browser resumes the visible tab.
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.locator('#message').filter({hasText:'نشست مدیریت شما به پایان رسیده است. لطفاً دوباره وارد شوید.'}).waitFor();
  await page.locator('#workspace').waitFor({state:'hidden'});
  await page.locator('#token').fill(token);
  await page.locator('#loginForm button').click();
  await page.locator('#editor').waitFor();
  assert.equal(await page.locator('#productFields [data-key=title]').inputValue(),'Unsaved session draft');

  // Two concurrent edits cannot both save a stale snapshot.
  p = (await api('/api/products/admin/list')).data.find(x => x.id === p.id);
  const results = await Promise.all(['A', 'B'].map(title => api('/api/products/' + p.id, 'PATCH', { ...edit(p), title })));
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  assert.equal((await prisma.orderItem.findFirst({ where: { orderId: order.data.id } })).variantId, originalId);
  console.log('PASS: PostgreSQL product editing, stock conflicts, mobile admin, content auth, draft/public isolation, concurrent content editors, publish, stale writes, restore-to-draft and SSR content');
}
main().catch(err => { console.error(err); process.exitCode = 1; }).finally(async () => {
  if (browser) await browser.close();
  await prisma.$disconnect(); server.kill('SIGTERM');
});

