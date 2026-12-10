'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const https=require('node:https');
const {randomUUID,randomBytes}=require('node:crypto');
const express=require('express');
const {chromium}=require('playwright');
const target=new URL(process.env.DATABASE_URL);
assert.equal(target.hostname,'127.0.0.1');
assert(['motif_test','motif_tabler_approval_test'].includes(target.pathname.slice(1)));
Object.assign(process.env,{NODE_ENV:'test',MOTIF_COMMERCE_V2:'true',MOTIF_POSTPAID_SHIPPING:'true',MOTIF_CHECKOUT_PUBLIC:'true',
  MOTIF_CHECKOUT_PREVIEW:'false',MOTIF_ZIBAL_REQUESTS_DISABLED:'true',MOTIF_TRACKING_SMS_ENABLED:'false',MOTIF_ACCOUNT_SMS_ENABLED:'false',
  MOTIF_CUSTOMER_SMS_ENABLED:'false',ADMIN_TOKEN:randomUUID(),MOTIF_ACCOUNT_SECRET:randomUUID()});
delete process.env.MOTIF_ZIBAL_PROVIDER;
const db=require('../src/lib/prisma'),checkout=require('../src/lib/checkout');
const qa=require('../scripts/staging-checkout.cjs');
const recipient={fullName:'MOTIF QA',phone:'09'+String(Date.now()).slice(-9),province:'قزوین',city:'سگزآباد',postalCode:'1234567890',address:'نشانی ساختگی آزمون'};
const stagePassword=randomBytes(24).toString('hex');
let server,browser,origin;
async function fixture(stock=1) {
  return db.product.create({data:{title:'MOTIF-QA-'+randomUUID(),productCode:'QA-'+randomUUID(),isActive:true,basePrice:100000,
    images:[],customerNeeds:[],styles:[],variants:{create:{size:'L',color:'سبز',sku:randomUUID(),stock,itemImages:[]}}},include:{variants:true}});
}
async function start(){
  const app=express(),tls=require('selfsigned').generate([{name:'commonName',value:'localhost'}],{keySize:2048,algorithm:'sha256'});
  server=https.createServer({key:tls.private,cert:tls.cert},app);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  origin='https://127.0.0.1:'+server.address().port;
  process.env.ADMIN_ORIGIN=origin;process.env.MOTIF_ACCOUNT_ORIGIN=origin;
  const admin=require('../src/middleware/requireAdmin');
  app.use(require('../src/lib/staging-access').createStagingAccess({...process.env,MOTIF_STAGING_PRIVATE:'true',ADMIN_ORIGIN:'https://test.motifdress.com',MOTIF_ACCOUNT_ORIGIN:'https://test.motifdress.com',MOTIF_STAGING_ACCESS_PASSWORD:stagePassword}));
  app.use(express.json());app.use('/tabler-preview',require('../src/lib/tabler-preview').router());
  app.use('/api/admin/session',require('../src/routes/admin-session')(admin.sessions));
  app.use('/api/account',require('../src/routes/customer-account')(db));
  app.use('/api/admin/oms/orders',admin,require('../src/routes/oms-orders'));
  for(const name of ['products','orders','checkout','payment'])app.use('/api/'+name,require('../src/routes/'+name));
  app.use('/api/site',require('../src/routes/site-content'));
  app.get('/invoices/:id',require('../src/routes/invoice')(db));
  app.use(require('../src/routes/storefront'));app.use(express.static(path.resolve(__dirname,'../public')));
  app.use((err,req,res,next)=>res.status(err.statusCode||500).json({error:err.message}));
}
const stock=async p=>(await db.variant.findUniqueOrThrow({where:{id:p.variants[0].id}})).stock;
async function inputFor(p,qty=1){
  const items=[{variantId:p.variants[0].id,quantity:qty}];
  const q=await require('../src/lib/postpaid-shipping').quote(db,recipient,[{...items[0],unitPrice:p.basePrice}]);
  return {customer:recipient,items,shippingAcceptance:{tariffId:q.tariffId,shippingFee:q.shippingFee,totalPrice:q.totalPrice,
    shippingChargeMode:q.shippingChargeMode,policyRevision:q.policyRevision,termsAccepted:true}};
}
const post=(ctx,url,data,headers={})=>ctx.request.post(origin+url,{headers:{Origin:origin,...headers},data});
const reserve=(ctx,body,key=randomUUID())=>post(ctx,'/api/checkout/orders',body,{'Idempotency-Key':key});
async function main(){
 await start();browser=await chromium.launch({executablePath:process.env.CHROME_BIN||undefined,headless:true});
 const guest=await browser.newContext({ignoreHTTPSErrors:true,httpCredentials:{username:'motif-preview',password:stagePassword,send:'always'}}),stranger=await browser.newContext({ignoreHTTPSErrors:true,httpCredentials:{username:'motif-preview',password:stagePassword,send:'always'}});
 const p=await fixture();
 await db.cardTransferSettings.upsert({where:{id:'default'},create:{id:'default',cardNumber:'0000000000000000',accountHolder:'MOTIF QA',enabled:true},update:{enabled:true}});
 const key=randomUUID(),placed=await reserve(guest,await inputFor(p),key);assert.equal(placed.status(),201);
 const order=await placed.json(),id=order.orderNumber;
 const proof=await post(guest,'/api/checkout/card-transfer/orders/'+id+'/receipt',{bankTrackingCode:String(Date.now())},{'Idempotency-Key':key});assert.equal(proof.status(),202);
 const page=await guest.newPage();const calls=[];page.on('request',r=>calls.push(new URL(r.url()).pathname));
 await page.goto(origin+'/cart');
 await page.evaluate(({p,id,key,order})=>{localStorage.setItem('motif-cart',JSON.stringify([{productId:p.id,variantId:p.variants[0].id,quantity:1}]));sessionStorage.setItem('motif-card-order',JSON.stringify({number:id,key,total:order.totalPrice,expiry:order.expiresAt,commerceV2:true}));},{p,id,key,order});
 await page.reload();
 await page.waitForFunction(id=>document.getElementById('checkoutMessage').textContent.includes(id),id,{timeout:5000});
 assert.match(await page.locator('#onlinePaymentStatus').innerText(),/در انتظار بررسی مدیر/);
 assert.equal(await page.locator('#guestCheckout').isVisible(),false);
 assert.equal(await page.locator('#cardReceipt').isVisible(),false);
 console.log('PASS saved order wins over stale unavailable cart after receipt');
 await page.evaluate(()=>sessionStorage.clear());await page.reload();
 await page.waitForFunction(id=>document.getElementById('checkoutMessage').textContent.includes(id),id,{timeout:5000});
 const another=await guest.newPage();await another.goto(origin+'/cart');
 await another.waitForFunction(id=>document.getElementById('checkoutMessage').textContent.includes(id),id,{timeout:5000});
 const outsider=await stranger.request.get(origin+'/api/checkout/orders/current');assert.equal(outsider.status(),200);assert.equal(await outsider.json(),null);
 const raw=await browser.newContext({ignoreHTTPSErrors:true});const blocked=await raw.request.get(origin+'/api/checkout/orders/current');assert.equal(blocked.status(),401);assert.match(blocked.headers()['www-authenticate'],/^Basic /);await raw.close();
 const foreign=await guest.request.get(origin+'/api/checkout/orders/current',{headers:{Origin:'https://unrelated.invalid'}});assert.equal(foreign.status(),403);
 const forged=await stranger.request.get(origin+'/api/checkout/orders/current',{headers:{Cookie:'__Host-motif_guest_'+id+'='+'0'.repeat(64)}});assert.equal(await forged.json(),null);
 const stolen=await post(stranger,'/api/checkout/card-transfer/orders/'+id+'/options',{}, {'Idempotency-Key':key});assert.equal(stolen.status(),404);
 assert(!calls.some(p=>p.startsWith('/api/admin/')||p==='/api/payment/pilot-order'));
 assert.equal(await stock(p),0);assert.equal(await db.orderItem.count({where:{productId:p.id}}),1);
 console.log('PASS cookie-authenticated recovery without tab storage, new tab, no admin dependency, no duplicate order');
 console.log('PASS private HTTP Basic gate retained and cross-origin/forged-cookie recovery denied');
 console.log('PASS anonymous recovery and key-only cross-session access denied; held stock unchanged');
 await another.setViewportSize({width:390,height:844});
 assert(await another.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 console.log('PASS recovered order mobile layout');
 const next=await fixture();await another.evaluate(p=>localStorage.setItem('motif-cart',JSON.stringify([{productId:p.id,variantId:p.variants[0].id,quantity:1}])),next);await another.reload();await another.waitForFunction(title=>document.getElementById('cartItems').textContent.includes(title),next.title,{timeout:5000});assert.equal(await another.locator('#guestCheckout').isVisible(),true);
 console.log('PASS unrelated new basket is preserved alongside pending order');
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{if(browser)await browser.close();if(server)await new Promise(r=>server.close(r));await db.$disconnect();});
