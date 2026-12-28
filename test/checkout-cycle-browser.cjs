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
  await start();
  browser=await chromium.launch({executablePath:process.env.CHROME_BIN || undefined,headless:true});
  async function session(){
    const ctx=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:1440,height:1000}});
    await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    return ctx;
  }
  const guest=await session(),other=await session(),admin=await session();
  const panel=await admin.newPage();panel.on('dialog',d=>d.accept());panel.setDefaultTimeout(10000);
  await panel.goto(origin+'/tabler-preview/');await panel.locator('#token').fill(process.env.ADMIN_TOKEN);await panel.locator('#loginForm button').click();
  await panel.locator('#desktopNav [data-view=settings]').click();
  const settings=panel.locator('#cardSettings');
  await settings.locator('[name=cardNumber]').fill('0000000000000000');await settings.locator('[name=accountHolder]').fill('MOTIF QA');
  await settings.locator('[name=enabled]').check();
  await Promise.all([panel.waitForResponse(r=>r.request().method()==='PUT'&&r.url().endsWith('/card-transfer/settings')),settings.locator('button').click()]);
  const csrf=(await(await admin.request.get(origin+'/api/admin/session')).json()).csrf;
  const adminHeaders={Origin:origin,'X-Admin-CSRF':csrf};
  const p=await fixture(),page=await guest.newPage();
  page.on('request',req=>assert(!new URL(req.url()).pathname.startsWith('/api/admin/'),'Guest checkout must not request admin APIs'));page.setDefaultTimeout(10000);
  await page.goto(origin+'/products/'+p.id);await page.getByRole('button',{name:'افزودن به سبد خرید',exact:true}).click();
  await page.locator('a[href="/cart"]').first().click();
  const form=page.locator('#guestCheckout');await form.waitFor();
  for(const [name,value] of Object.entries(recipient)){
    const field=form.locator('[name='+name+']');if(name==='province')await field.selectOption(value);else await field.fill(value);
  }
  assert(await form.locator('#freeShippingProgress').isVisible());
  assert.match(await form.locator('#freeShippingText').innerText(),/ارسال رایگان/);
  const method=form.getByLabel('روش ارسال',{exact:true});
  async function checkCourier(allowed){
    const option=method.locator('option[value=COORDINATED_COURIER]');
    await page.waitForFunction(expected=>{
      const courier=document.querySelector('#guestCheckout select[aria-label="روش ارسال"] option[value="COORDINATED_COURIER"]');
      return Boolean(courier) && courier.disabled===!expected;
    },allowed,{timeout:10000});
    assert.equal(await option.evaluate(el=>el.disabled),!allowed);
  }
  await checkCourier(false);
  for(const [province,city,allowed] of [['البرز','کرج',true],['تهران','تهران',true],['تهران','آبعلی',false],['قزوین','سگزآباد',false]]){
    await form.locator('[name=province]').selectOption(province);await form.locator('[name=city]').fill(city);
    await checkCourier(allowed);
    if(allowed){
      await method.selectOption('COORDINATED_COURIER');await page.locator('#quoteShipping').click();
      await page.locator('#postpaidAgreement input').check();await method.selectOption('POST_PISHTAZ');
      assert(await form.locator(':scope > button.primary').isDisabled());
    }
  }
  await page.locator('#quoteShipping').click();await page.locator('#postpaidAgreement input').check();
  await form.locator('[name=address]').fill('نشانی ساختگی شماره دو');assert(await form.locator(':scope > button.primary').isDisabled());
  await page.locator('#quoteShipping').click();await page.locator('#postpaidAgreement input').check();
  const checkoutResponse=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/checkout/orders'));
  await form.locator(':scope > button.primary').click();const placed=await(await checkoutResponse).json();
  assert.equal(placed.totalPrice,350000);assert.equal(placed.shippingFee,250000);
  assert(Math.abs(Date.parse(placed.expiresAt)-Date.now()-1800000)<15000);
  await page.locator('#cardChoice').waitFor();
  const saved=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('motif-card-order')));
  assert.match(saved.publicNumber,/^MTF[0-9]{8}$/);
  const displayNumber=saved.publicNumber;
  const id=saved.number, key={'Idempotency-Key':saved.key};
  await page.reload();await page.locator('#cardChoice').check();assert(!await page.locator('#zibalChoice').isVisible());
  assert.equal(await stock(p),0);
  assert(!(await(await other.request.get(origin+'/api/products')).json()).some(row=>row.id===p.id));
  const adminItem=(await(await admin.request.get(origin+'/api/products/admin/list')).json()).find(row=>row.id===p.id);
  assert.equal(adminItem.variants[0].stock,0);
  assert.equal((await reserve(other,await inputFor(p))).status(),409);
  const proof='/api/checkout/card-transfer/orders/'+id+'/receipt';
  assert.equal((await post(other,proof,{bankTrackingCode:'12345678'},key)).status(),404);
  assert.equal((await post(guest,proof,{},key)).status(),400);
  const file={name:'receipt.png',mimeType:'image/png',buffer:await require('sharp')({create:{width:22,height:20,channels:3,background:'#'+randomBytes(3).toString('hex')}}).png().toBuffer()};
  await page.locator('[name=receipt]').setInputFiles(file);
  const bankCode=String(Date.now());await page.locator('[name=bankTrackingCode]').fill(bankCode);
  await page.getByRole('button',{name:'ثبت مدرک پرداخت',exact:true}).click();
  await page.locator('#cardReceiptStatus a').waitFor();
  assert.match(await(await guest.request.get(origin+'/invoices/'+id)).text(),/در انتظار تأیید مدیر/);
  assert.match((await other.request.get(origin+'/invoices/'+id,{maxRedirects:0})).headers().location,/account/);
  assert.equal((await other.request.get(origin+proof)).status(),401);
  assert.match((await admin.request.get(origin+proof)).headers()['content-type'],/image\/jpeg/);
  await db.checkoutReservation.update({where:{orderId:id},data:{expiresAt:new Date(0)}});
  await checkout.releaseExpired(db);assert.equal(await stock(p),0);
  const api='/api/admin/oms/orders/'+id;
  assert.equal((await admin.request.patch(origin+api+'/stage',{headers:adminHeaders,data:{stage:'PROCESSING'}})).status(),409);
  await db.payment.update({where:{orderId:id},data:{createdAt:new Date(Date.now()-25*3600000)}});
  await panel.locator('#desktopNav [data-view=orders]').click();
  await panel.locator('.oms-order').filter({hasText:displayNumber}).getByText('بیش از ۲۴ ساعت؛ رسیدگی فوری',{exact:true}).waitFor();
  await panel.locator('.oms-order').filter({hasText:displayNumber}).getByRole('button').click();
  const ops=panel.locator('#omsWorkspace');await ops.getByRole('button',{name:'تأیید واریز واقعی'}).click();
  for(const name of ['آغاز آماده‌سازی','بسته‌بندی انجام شد؛ آماده ارسال','ثبت تحویل واقعی به پست / پیک','ثبت تحویل موفق']){
    const b=ops.getByRole('button',{name,exact:true});await b.waitFor();
    if(name.startsWith('ثبت تحویل واقعی')){await ops.getByLabel('نام سرویس ارسال').fill('پست');await ops.getByLabel('رهگیری یا توضیح ارسال').fill('12345678');}
    await b.click();
  }
  await ops.getByText(/مرحله: تحویل موفق/).waitFor();
  assert.equal((await post(admin,proof.replace('/receipt','/review'),{approved:true},adminHeaders)).status(),200);
  assert.equal(await stock(p),0);
  const invoice=await(await guest.request.get(origin+'/invoices/'+id)).text();assert.match(invoice,/پرداخت تأییدشده/);assert.match(invoice,/۳۵۰٬۰۰۰/);
  const detail=await(await admin.request.get(origin+api)).json();assert.equal(detail.stage,'DELIVERED');
  assert(detail.history.some(e=>e.actor==='ADMIN'));assert(detail.history.some(e=>e.trackingCode==='12345678'));
  Object.assign(process.env,{MOTIF_TRACKING_PROVIDER:'mock',MOTIF_TRACKING_MOCK_PHONE:recipient.phone,MOTIF_TRACKING_OTP_SECRET:randomUUID()});
  const trackingLib=require('../src/lib/order-tracking');
  let otp;const tracker=trackingLib.createTracking({prisma:db,secret:process.env.MOTIF_TRACKING_OTP_SECRET,
    provider:trackingLib.createMockProvider(({token})=>{otp=token;})});
  const challenge=await tracker.issue(id,recipient.phone);
  const proofData={...challenge,code:otp};
  const verified=await post(other,'/api/checkout/tracking/verify',proofData);
  assert.equal(verified.status(),200);const tracked=await verified.json();assert.equal(tracked.status,'DELIVERED');
  assert.equal(tracked.shipmentTrackingCode,'12345678');assert.equal(tracked.invoiceAvailable,true);
  assert.equal((await other.request.get(origin+'/invoices/'+id)).status(),200);
  assert.equal((await post(other,'/api/checkout/tracking/verify',proofData)).status(),400);
  console.log('PASS guest UI 100000+250000; disabled online, guest reload, protected receipt, independent review, invoice, Tabler fulfilment and history');

  const single=await fixture(), body=await inputFor(single), k1=randomUUID(),k2=randomUUID();
  const replacement=await fixture();
  for(const altered of [
    {...body,customer:{...recipient,address:'نشانی دیگر'}},
    {...body,items:[{variantId:replacement.variants[0].id,quantity:1}]},
    {...body,items:[{variantId:single.variants[0].id,quantity:2}]}
  ])assert.equal((await reserve(guest,altered)).status(),409);
  assert.equal(await stock(replacement),1);assert.equal(await stock(single),1);
  const responses=await Promise.all([reserve(guest,body,k1),reserve(other,body,k2)]);
  assert.deepEqual(responses.map(r=>r.status()).sort(),[201,409]);const win=responses[0].status()===201?0:1;
  const winner=await responses[win].json(),ctx=[guest,other][win];
  const replay=await(await reserve(ctx,body,[k1,k2][win])).json();assert.equal(replay.orderNumber,winner.orderNumber);assert.equal(await stock(single),0);
  await db.checkoutReservation.update({where:{orderId:winner.orderNumber},data:{expiresAt:new Date(0)}});
  await Promise.all([checkout.releaseExpired(db),checkout.releaseExpired(db)]);assert.equal(await stock(single),1);
  assert.match(await(await ctx.request.get(origin+'/invoices/'+winner.orderNumber)).text(),/مهلت رزرو پایان یافته/);
  const held=await(await reserve(guest,body)).json();const cancel=()=>admin.request.patch(origin+'/api/orders/'+held.orderNumber+'/status',{headers:adminHeaders,data:{status:'CANCELED'}});
  assert.equal((await cancel()).status(),200);assert.equal((await cancel()).status(),200);assert.equal(await stock(single),1);

  const multi=await fixture(4),qty=await inputFor(multi,2),rejectKey=randomUUID(),reject=await(await reserve(guest,qty,rejectKey)).json();
  const path='/api/checkout/card-transfer/orders/'+reject.orderNumber;
  const tracking=String(Date.now());for(let i=0;i<2;i++)assert.equal((await post(guest,path+'/receipt',{bankTrackingCode:tracking},{'Idempotency-Key':rejectKey})).status(),202);
  for(let i=0;i<2;i++)assert.equal((await post(admin,path+'/review',{approved:false},adminHeaders)).status(),200);
  assert.equal(await stock(multi),4);
  // An image by itself is sufficient. A captured receipt belongs only to its order.
  const imageKey=randomUUID(), imageOrder=await(await reserve(guest,qty,imageKey)).json();
  const imagePath='/api/checkout/card-transfer/orders/'+imageOrder.orderNumber;
  const imageOnly={...file,buffer:await require('sharp')({create:{width:18,height:20,channels:3,background:'#'+randomBytes(3).toString('hex')}}).png().toBuffer()};
  assert.equal((await guest.request.post(origin+imagePath+'/receipt',{
    headers:{Origin:origin,'Idempotency-Key':imageKey},multipart:{receipt:imageOnly}
  })).status(),202);
  assert.equal((await qa.inspect(db,imageOrder.orderNumber)).awaitingReceiptReview,true);
  assert.equal((await post(admin,imagePath+'/review',{approved:false},adminHeaders)).status(),200);
  assert.equal(await stock(multi),4);

  const contested=await fixture(), raceKey=randomUUID();
  const raceOrder=await(await reserve(guest,await inputFor(contested),raceKey)).json();
  const racePath='/api/checkout/card-transfer/orders/'+raceOrder.orderNumber;
  const raceTrack=String(require('node:crypto').randomInt(100000000000,999999999999));
  const retryFlow=require('../src/lib/online-payment-retry').createRetryPayment(db,{
    request:async()=>({result:100,trackId:raceTrack}),redirect:track=>String(track)
  });
  const [submitted,onlineStart]=await Promise.all([
    post(guest,racePath+'/receipt',{bankTrackingCode:String(Date.now())},{'Idempotency-Key':raceKey}),
    retryFlow.start(raceOrder.orderNumber,raceKey)
  ]);
  assert.equal(await db.payment.count({where:{orderId:raceOrder.orderNumber}}),1);
  assert.deepEqual([submitted.status(),onlineStart.status],submitted.status()===202?[202,'PENDING']:[409,'OPEN']);
  assert.equal(await stock(contested),0);
  for(const retry of [false,true]){
    const remaining=(await stock(multi))-2;
    const order=await(await reserve(guest,qty)).json();
    assert.equal(await stock(multi),remaining);
    for(let i=0;i<2;i++)assert.equal((await qa.simulate(db,order.orderNumber,retry)).status,'PAID');
    assert.equal(await stock(multi),remaining);
    assert.equal(await db.orderEvent.count({where:{orderId:order.orderNumber,kind:'SIMULATION'}}),1);
    assert.equal((await qa.inspect(db,order.orderNumber)).paid,true);
  }
  assert.equal(await stock(multi),0);
  // Three unresolved orders remain bounded even after the hourly quota expires.
  process.env.MOTIF_CHECKOUT_LIMITS='true';
  recipient.phone='09'+String(Date.now()).slice(-9);
  const limitProduct=await fixture(4),limitBody=await inputFor(limitProduct);
  const keys=[];
  for(let i=0;i<3;i++){
    const key=randomUUID();keys.push(key);
    const response=await reserve(guest,limitBody,key);
    assert.equal(response.status(),201);
    const created=await response.json();
    await db.order.update({where:{id:created.orderNumber},data:{createdAt:new Date(Date.now()-7200000)}});
  }
  assert.equal((await reserve(guest,limitBody)).status(),429);
  assert.equal((await reserve(guest,limitBody,keys[0])).status(),201);
  assert.equal(await stock(limitProduct),1);
  process.env.MOTIF_CHECKOUT_LIMITS='false';
  recipient.phone='09'+String(Date.now()+1).slice(-9);
  // A synthetic offline callback uses the normal customer UI, amount verification and settlement.
  const onlineItem=await fixture(), onlineKey=randomUUID(), onlineBody=await inputFor(onlineItem);
  const online=await(await reserve(other,onlineBody,onlineKey)).json();
  Object.assign(process.env,{MOTIF_CHECKOUT_PREVIEW:'true',MOTIF_ZIBAL_PROVIDER:'mock',MOTIF_ZIBAL_REQUESTS_DISABLED:'false'});
  const onlinePage=await other.newPage();await onlinePage.goto(origin+'/cart');
  await onlinePage.evaluate(o=>sessionStorage.setItem('motif-card-order',JSON.stringify(o)),{
    number:online.orderNumber,key:onlineKey,total:online.totalPrice,expiry:online.expiresAt,commerceV2:true});
  await onlinePage.reload();await onlinePage.locator('#zibalChoice').check();await onlinePage.locator('#onlinePayment').click();
  await onlinePage.waitForURL(url=>url.pathname==='/api/payment/verify');
  const callback=onlinePage.url();
  assert.equal((await other.request.get(callback)).status(),200);
  assert.equal((await qa.inspect(db,online.orderNumber)).paid,true);
  assert.equal(await stock(onlineItem),0);
  console.log('PASS offline browser gateway and repeated callback on same order');
  console.log('PASS independent final-unit race, expiry twice, unpaid cancellation, rejection and replay, staging simulation with both settlement engines');
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{
  if(browser)await browser.close();if(server)await new Promise(r=>server.close(r));await db.$disconnect();
});
