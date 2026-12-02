'use strict';
const fs=require('node:fs'),path=require('node:path'),{randomBytes}=require('node:crypto');
const root=path.resolve(__dirname,'..');process.chdir(root);
const assert=require('node:assert/strict');
const {chromium}=require(path.join(root,'node_modules/playwright'));
const cfg=JSON.parse(fs.readFileSync('.tabler-local/settings.json','utf8'));
process.env.DATABASE_URL=`postgresql://motif_smart_test:${cfg.db}@127.0.0.1:59473/motif_smart_test`;
process.env.NODE_ENV='test';process.env.ADMIN_ORIGIN='https://127.0.0.1:4188';process.env.MOTIF_COMMERCE_V2='true';process.env.MOTIF_ZIBAL_PROVIDER='mock';process.env.MOTIF_ACCOUNT_PROVIDER='local-file';
require(path.join(root,'scripts/tabler-local-server.cjs')).guard();
const {PrismaClient}=require(path.join(root,'node_modules/@prisma/client'));const db=new PrismaClient();
const auth=require(path.join(root,'src/lib/customer-account'));
const origin='https://127.0.0.1:4188',dir='test-results/design-review';fs.mkdirSync(dir,{recursive:true});
let browser;
(async()=>{
 browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',headless:true});
 const admin=await browser.newContext({ignoreHTTPSErrors:true}),customer=await browser.newContext({ignoreHTTPSErrors:true});
 const login=await admin.request.post(origin+'/api/admin/session/login',{headers:{Origin:origin},data:{password:cfg.admin}});if(login.status()!==200)throw Error('Local admin login failed');
 const order=await db.order.findFirst({where:{invoice:{isNot:null},accountPhone:{not:null}},orderBy:{createdAt:'desc'},include:{checkout:true}});
 const token=randomBytes(32).toString('hex');await db.customerSession.create({data:{tokenHash:auth.digest(cfg.db+cfg.admin,'session:'+token),phone:order.accountPhone,expiresAt:new Date(Date.now()+3600000)}});
 await customer.addCookies([{name:auth.COOKIE,value:token,domain:'127.0.0.1',path:'/',secure:true,httpOnly:true,sameSite:'Lax'}]);
 const errors=[],measurements=[];const a=await admin.newPage(),c=await customer.newPage();
 for(const p of [a,c]){p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());}
 async function capture(p,name){await p.screenshot({path:dir+'/'+name+'.png',fullPage:true,animations:'disabled'});const overflow=await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth);assert.equal(overflow,false,name+' overflows');measurements.push({name,overflow,title:await p.title()});}
 for(const width of [1440,768,390]){
  await a.setViewportSize({width,height:900});await a.goto(origin+'/tabler-preview/');await a.locator('#workspace').waitFor({state:'visible'});
  await a.evaluate(()=>window.MotifAdminNavigate('orders'));await a.locator('#omsWorkspace .oms-order').first().waitFor();await capture(a,'orders-'+width);
  if(width===1440){await a.locator('[data-appearance]').click();assert.equal(await a.locator('html').getAttribute('data-bs-theme'),'light');await capture(a,'orders-light');await a.locator('[data-appearance]').click();}
  await a.locator('#omsWorkspace .oms-order button').first().click();await a.getByText('تاریخچه سفارش',{exact:true}).waitFor();await capture(a,'order-detail-'+width);
  await a.evaluate(()=>window.MotifAdminNavigate('shipping'));await a.getByText('سیاست و زمان تقریبی ارسال',{exact:true}).waitFor();await capture(a,'shipping-'+width);
  assert.equal(await a.getByText('بسته‌بندی اندازه‌گیری‌شده برای ترکیب سفارش',{exact:true}).isVisible(),false);
  if(width<992)assert.equal(await a.locator('#mobileNav .nav-button:visible').count(),5);
  await a.evaluate(()=>window.MotifAdminNavigate('appearance'));await a.getByText('سه کاور اصلی صفحه',{exact:true}).waitFor();await a.getByText('سه کاور اصلی صفحه',{exact:true}).click();await capture(a,'appearance-'+width);
  assert.equal(await a.locator('#sitePanel img:not([src]):visible').count(),0);
  await a.evaluate(()=>window.MotifAdminNavigate('dossiers'));await a.frameLocator('#dossierWorkspace').locator('#main').waitFor();assert.equal(await a.frameLocator('#dossierWorkspace').locator('.sidebar').isVisible(),false);await capture(a,'dossiers-'+width);
  await c.setViewportSize({width,height:900});await c.goto(origin+'/account');await c.locator('.account-order').first().waitFor();assert.equal(await c.locator('#accountLogin').isVisible(),false);assert.equal(await c.locator('#accountLogout').isVisible(),true);await capture(c,'account-'+width);
  await c.goto(origin+'/invoices/'+order.id);await c.locator('#printInvoice').waitFor();await capture(c,'invoice-'+width);
  await c.goto(origin+'/');await c.locator('.category-cover').first().waitFor();await capture(c,'home-'+width);
 }
 const available=await db.product.upsert({where:{productCode:'MOTIF-DESIGN-REVIEW'},update:{},create:{productCode:'MOTIF-DESIGN-REVIEW',title:'بادگیر نمونه بررسی طراحی',basePrice:1200000,images:[],isActive:true,productType:'بادگیر',mainCategories:['بادگیر'],customerNeeds:[],styles:[],variants:{create:{size:'L',color:'مشکی',sku:'MOTIF-DESIGN-REVIEW-L',stock:99,itemImages:[]}}},include:{variants:true}});
 await c.evaluate(p=>localStorage.setItem('motif-cart',JSON.stringify([{productId:p.id,variantId:p.variants.find(v=>v.stock>0).id,quantity:1}])),available);
 await c.setViewportSize({width:390,height:900});await c.goto(origin+'/cart');await c.locator('#guestCheckout').waitFor({state:'visible'});
 await capture(c,'cart-empty-fields');
 for(const [name,value]of Object.entries({fullName:'گیرنده آزمایشی',phone:'09111111111',city:'کرج',postalCode:'1234567890',address:'نشانی نمونه، پلاک ۱'})){if(name==='city')await c.locator('#guestCheckout [name=province]').selectOption('البرز');await c.locator('#guestCheckout [name='+name+']').fill(value);}
 await c.locator('#quoteShipping').click();await c.locator('#postpaidAgreement').waitFor({state:'visible'});await capture(c,'cart-quoted');
 await c.locator('#postpaidAgreement input').check();await c.locator('#guestCheckout > button.primary').click();await c.locator('#paymentChoice').waitFor({state:'visible'});await capture(c,'payment-choice');
 await c.locator('[data-card-choice] input').check();assert.equal(await c.locator('#onlinePayment').isVisible(),false);await capture(c,'payment-card');
 await c.locator('#zibalChoice').check();assert.equal(await c.locator('#cardReceipt').isVisible(),false);assert.equal(await c.locator('#onlinePayment').isVisible(),true);
 fs.writeFileSync(dir+'/audit.json',JSON.stringify({errors,measurements},null,2));console.log(JSON.stringify({errors,measurements},null,2));
 assert.deepEqual(errors,[]);console.log('PASS responsive design: mobile/tablet/desktop, independent shell, readable statuses, optional legacy controls, account session UI and payment selection');
 await browser.close();await db.$disconnect();
})().catch(async e=>{console.error(e);await browser?.close();await db.$disconnect();process.exitCode=1;});
